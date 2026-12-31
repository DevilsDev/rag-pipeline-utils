'use strict';

const { EventEmitter } = require('events');
const {
  splitSentences,
  prepareDocument,
  prepareAnswer,
  NUMERIC_MISMATCH_FACTOR,
} = require('../evaluate/scoring');
const { mapSentenceToSources, buildIDFWeights } = require('./source-mapper');
const { detectHallucinations } = require('./hallucination-detector');
const { checkAbstention } = require('../grounding/abstention');
const { isFraming } = require('../grounding/framing');
const { checkPlacement, leadUps } = require('../grounding/borrowed-number');

/**
 * Default configuration for the CitationTracker.
 * @type {object}
 */
const DEFAULT_CONFIG = {
  similarityThreshold: 0.5,
  maxCitationsPerSentence: 3,
  useIDFWeighting: true,
  conditionCheck: true,
};

/**
 * Tracks citations between an LLM-generated answer and retrieved source documents.
 * Emits a 'tracked' event when citation analysis completes.
 *
 * @extends EventEmitter
 */
class CitationTracker extends EventEmitter {
  /**
   * @param {object} [options] - Override default configuration
   * @param {number} [options.similarityThreshold=0.5] - Minimum similarity for a citation match
   * @param {number} [options.maxCitationsPerSentence=3] - Max citations per sentence
   * @param {boolean} [options.useIDFWeighting=true] - Whether to apply IDF weighting
   * @param {boolean} [options.conditionCheck=true] - false: a sentence that
   *   leaves out a restricting condition of its source is no longer marked
   *   down (the 3.9 condition check), for scores comparable with a baseline
   *   saved on 3.8 or earlier
   * @param {boolean} [options.allowAbstention=false] - true: a sentence that
   *   says the sources don't hold the answer ("The documents don't say how
   *   this applies to part-time staff") makes no claim, so it is classified
   *   `abstention` and left out of groundednessScore and hallucinationRate,
   *   as with checkAnswer's allowAbstention. An answer that only abstains
   *   then has groundednessScore 1
   * @param {boolean} [options.allowFraming=false] - true: a sentence that
   *   frames or refers rather than makes a claim (a lead-in such as "A few
   *   related points:", a bare "Yes, with some conditions.", or "I'd
   *   suggest checking with your manager or HR.") is classified `framing`
   *   and left out of groundednessScore and hallucinationRate, as with
   *   checkAnswer's allowFraming. A sentence with a number never counts
   *   as framing
   */
  constructor(options = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...options };
  }

  /**
   * Normalize a document object to ensure it has a usable text content string.
   * Looks for .content, .text, or .chunk fields. If .chunk is a function, calls it and joins the result.
   * @param {object} doc
   * @returns {object} Normalized doc with .content field
   * @private
   */
  _normalizeDoc(doc) {
    if (doc.content && typeof doc.content === 'string') return doc;

    let content = '';
    if (typeof doc.text === 'string') {
      content = doc.text;
    } else if (typeof doc.chunk === 'function') {
      const chunks = doc.chunk();
      content = Array.isArray(chunks) ? chunks.join(' ') : String(chunks);
    } else if (typeof doc.chunk === 'string') {
      content = doc.chunk;
    }

    return { ...doc, content };
  }

  /**
   * Track citations for an answer against retrieved documents.
   *
   * @param {string} answer - The LLM-generated answer text
   * @param {Array<object>} retrievedDocs - Array of source documents (each should have .content, .text, or .chunk)
   * @returns {{
   *   citations: Array<{sentence: string, sources: Array<{docId: string|undefined, docIndex: number, score: number}>}>,
   *   groundednessScore: number,
   *   hallucinationReport: object,
   *   metadata: {sentenceCount: number, docCount: number, config: object}
   * }}
   * @fires CitationTracker#tracked
   */
  track(answer, retrievedDocs) {
    // 1. Validate inputs
    if (!answer || typeof answer !== 'string') {
      throw new Error(
        'CitationTracker.track(): answer must be a non-empty string',
      );
    }
    // An empty array is valid (retrieval found nothing): every sentence is
    // then reported as unsupported rather than failing the whole run.
    if (!Array.isArray(retrievedDocs)) {
      throw new Error(
        'CitationTracker.track(): retrievedDocs must be an array',
      );
    }

    // 2. Normalize docs
    // A null entry is an empty document: skipped, and the others keep
    // their positions (docIndex)
    const docs = retrievedDocs.map((doc) =>
      doc == null ? { content: '' } : this._normalizeDoc(doc),
    );

    // 3. Split answer into sentences
    const sentences = splitSentences(answer);
    if (sentences.length === 0) {
      const result = {
        citations: [],
        groundednessScore: 0,
        hallucinationReport: detectHallucinations([]),
        metadata: {
          sentenceCount: 0,
          docCount: docs.length,
          config: this.config,
        },
      };
      this.emit('tracked', result);
      return result;
    }

    // 4. Build IDF weights if enabled
    // per sentence, over the sources sharing a word with it (BH-7)
    const idfDocs = docs.filter((_, i) => retrievedDocs[i] != null);
    const idfWeightsFor = (sentence) =>
      this.config.useIDFWeighting
        ? buildIDFWeights(idfDocs, { sentence })
        : null;

    // 5 & 6. Map each sentence to sources and build citations array. Each
    // source and the answer are prepared once for all the sentences.
    const preparedSources = docs.map((doc) =>
      prepareDocument(doc, doc.content || doc.text || ''),
    );
    const preparedAnswer = prepareAnswer(answer);
    // The best score of each sentence, also below the threshold
    const bestScores = [];
    const before = leadUps(answer, sentences);
    const citations = sentences.map((sentence, i) => {
      const best = { bestScore: 0 };
      bestScores.push(best);
      const sources = mapSentenceToSources(sentence, docs, {
        best,
        maxCitations: this.config.maxCitationsPerSentence,
        threshold: this.config.similarityThreshold,
        idfWeights: idfWeightsFor(sentence),
        answerText: preparedAnswer,
        preparedSources,
        conditionCheck: this.config.conditionCheck,
      });

      // A number the sources give for something else: no source supports the
      // sentence, though one holds its words and its number
      const { rejected, supportedBy, score } = checkPlacement(sentence, docs, {
        before: before[i],
        answerText: preparedAnswer,
        conditionCheck: this.config.conditionCheck,
      });
      if (sources.length > 0 && rejected) {
        best.bestScore *= NUMERIC_MISMATCH_FACTOR;
        return { sentence, sources: [] };
      }
      // Statements that a table, a heading or two sources spread out
      if (
        sources.length === 0 &&
        supportedBy &&
        score >= this.config.similarityThreshold
      ) {
        best.bestScore = score;
        return {
          sentence,
          sources: supportedBy
            .slice(0, this.config.maxCitationsPerSentence)
            .map((docIndex) => ({
              docId: docs[docIndex].id,
              docIndex,
              score,
            })),
        };
      }

      return {
        sentence,
        sources: sources.map((s) => ({
          docId: s.docId,
          docIndex: s.docIndex,
          score: s.score,
        })),
      };
    });

    // 7. Detect hallucinations
    const hallucinationReport = detectHallucinations(citations, {
      threshold: this.config.similarityThreshold,
      bestScores: bestScores.map((b) => b.bestScore),
    });

    // 8. Compute groundedness score
    let groundednessScore =
      sentences.length > 0
        ? hallucinationReport.summary.grounded / sentences.length
        : 0;
    if (this.config.allowAbstention || this.config.allowFraming) {
      groundednessScore = this._leaveOutNonClaims(
        answer,
        hallucinationReport,
        groundednessScore,
        docs,
      );
    }

    // 9. Emit 'tracked' event
    const result = {
      citations,
      groundednessScore,
      hallucinationReport,
      metadata: {
        sentenceCount: sentences.length,
        docCount: docs.length,
        config: this.config,
      },
    };

    /**
     * @event CitationTracker#tracked
     * @type {object}
     */
    this.emit('tracked', result);

    // 10. Return result
    return result;
  }

  /**
   * With allowAbstention or allowFraming: reclassify the sentences that
   * abstain (`abstention`) or frame (`framing`), in place, and return the
   * groundedness of the others (1 when no sentence makes a claim, as
   * checkAnswer does).
   * @private
   */
  _leaveOutNonClaims(answer, report, groundednessScore, docs) {
    // The sources let a scope sentence with numbers count when every number
    // is in them ("They cover remote work (up to 300 euros…)")
    const abstaining = this.config.allowAbstention
      ? new Set(
          checkAbstention({ answer, sources: docs }).sentences.map((t) =>
            String(t).trim(),
          ),
        )
      : new Set();
    const framing = (text) => this.config.allowFraming && isFraming(text);
    const summary = {
      grounded: 0,
      likely_hallucination: 0,
      definite_hallucination: 0,
      abstention: 0,
      framing: 0,
    };
    let changed = false;
    for (const sentence of report.sentences) {
      const text = String(sentence.text).trim();
      if (abstaining.has(text)) {
        sentence.classification = 'abstention';
        changed = true;
      } else if (sentence.classification !== 'grounded' && framing(text)) {
        sentence.classification = 'framing';
        changed = true;
      }
      summary[sentence.classification]++;
    }
    if (!changed) return groundednessScore;
    const claims =
      report.sentences.length - summary.abstention - summary.framing;
    report.summary = summary;
    report.hallucinationRate =
      claims > 0
        ? (summary.likely_hallucination + summary.definite_hallucination) /
          claims
        : 0;
    return claims > 0 ? summary.grounded / claims : 1;
  }
}

module.exports = { CitationTracker, DEFAULT_CONFIG };

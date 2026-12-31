'use strict';

const {
  splitSentences,
  tokenize,
  computeSupportScore,
  prepareDocument,
  prepareAnswer,
  sourceTokenSet,
  NUMERIC_MISMATCH_FACTOR,
} = require('./scoring');
const { buildIDFWeights } = require('../citation/source-mapper');
const { checkPlacement, leadUps } = require('../grounding/borrowed-number');

/**
 * Compute faithfulness score for an answer against retrieved documents.
 * Measures how well each sentence in the answer is supported by the retrieved context.
 *
 * @param {string} answer - The generated answer text
 * @param {Array<{content: string}>} retrievedDocs - Array of retrieved documents with content
 * @param {object} [options={}] - Configuration options
 * @param {number} [options.threshold=0.5] - Minimum similarity score to consider a sentence faithful
 * @param {boolean} [options.conditionCheck=true] - false: skip the 3.9 condition check (see computeSupportScore)
 * @param {boolean} [options.useIDFWeighting=true] - Weight words by IDF over
 *   the documents, as CitationTracker and checkAnswer do (3.9), so they agree
 *   on every sentence
 * @returns {{ score: number, faithfulSentences: number, totalSentences: number, details: Array<{ sentence: string, score: number, isFaithful: boolean, bestSource: number }> }}
 */
function computeFaithfulness(answer, retrievedDocs, options = {}) {
  const { threshold = 0.5, conditionCheck, useIDFWeighting = true } = options;

  if (!answer || typeof answer !== 'string' || answer.trim().length === 0) {
    return { score: 0, faithfulSentences: 0, totalSentences: 0, details: [] };
  }

  if (!Array.isArray(retrievedDocs) || retrievedDocs.length === 0) {
    const sentences = splitSentences(answer);
    const details = sentences.map((sentence) => ({
      sentence,
      score: 0,
      isFaithful: false,
      bestSource: -1,
    }));
    return {
      score: 0,
      faithfulSentences: 0,
      totalSentences: sentences.length,
      details,
    };
  }

  const sentences = splitSentences(answer);

  if (sentences.length === 0) {
    return { score: 0, faithfulSentences: 0, totalSentences: 0, details: [] };
  }

  // Each source and the answer are prepared once for all the sentences
  const prepared = retrievedDocs.map((doc) => {
    const docContent = doc && (doc.content || doc.text || '');
    return docContent ? prepareDocument(doc, docContent) : null;
  });
  const preparedAnswer = prepareAnswer(answer);
  // The same word weights as CitationTracker, over the same documents
  const idfDocs = retrievedDocs.filter((doc) => doc != null);

  const before = leadUps(answer, sentences);
  const details = sentences.map((sentence, at) => {
    const sentenceTokens = tokenize(sentence);
    // per sentence, as CitationTracker weights it
    const idfWeights = useIDFWeighting
      ? buildIDFWeights(idfDocs, { sentence })
      : null;
    let bestScore = 0;
    let bestSource = -1;

    for (let i = 0; i < retrievedDocs.length; i++) {
      const doc = prepared[i];

      if (!doc) {
        continue;
      }

      const similarity = computeSupportScore(
        sentenceTokens,
        sourceTokenSet(doc),
        idfWeights,
        {
          claimText: sentence,
          docText: doc,
          answerText: preparedAnswer,
          conditionCheck,
        },
      );

      if (similarity > bestScore) {
        bestScore = similarity;
        bestSource = i;
      }
    }

    // As CitationTracker: a number the sources give for something else
    // or a "not covered" they contradict, and statements that a table, a
    // heading or two sources spread out
    const { rejected, supportedBy, score } = checkPlacement(
      sentence,
      retrievedDocs,
      {
        before: before[at],
        answerText: preparedAnswer,
        conditionCheck,
      },
    );
    if (bestScore >= threshold && rejected) {
      bestScore *= NUMERIC_MISMATCH_FACTOR;
    } else if (bestScore < threshold && supportedBy && score >= threshold) {
      bestScore = score;
      bestSource = supportedBy[0];
    }

    return {
      sentence,
      score: bestScore,
      isFaithful: bestScore >= threshold,
      bestSource,
    };
  });

  const faithfulSentences = details.filter((d) => d.isFaithful).length;
  const totalSentences = details.length;
  const score = totalSentences > 0 ? faithfulSentences / totalSentences : 0;

  return { score, faithfulSentences, totalSentences, details };
}

/**
 * Derive faithfulness score from an existing citation result.
 * Shortcut that reuses citation analysis data rather than recomputing.
 *
 * @param {object} citationResult - Result from citation analysis
 * @param {number} citationResult.groundednessScore - Pre-computed groundedness score
 * @param {Array} [citationResult.citations] - Array of citation details
 * @returns {{ score: number, details: Array }}
 */
function computeFaithfulnessFromCitations(citationResult) {
  if (!citationResult || typeof citationResult !== 'object') {
    return { score: 0, details: [] };
  }

  const score =
    typeof citationResult.groundednessScore === 'number'
      ? citationResult.groundednessScore
      : 0;

  // CitationTracker only lists sources at or above its similarity threshold,
  // so a sentence is faithful exactly when it has at least one source.
  const details = Array.isArray(citationResult.citations)
    ? citationResult.citations.map((c) => {
        const best = Array.isArray(c.sources) ? c.sources[0] : undefined;
        return {
          sentence: c.sentence || c.text || '',
          score: best ? best.score : 0,
          isFaithful: Boolean(best),
          bestSource: best ? best.docIndex : -1,
        };
      })
    : [];

  return { score, details };
}

module.exports = { computeFaithfulness, computeFaithfulnessFromCitations };

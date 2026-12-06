'use strict';

/**
 * checkAnswer's opt-in local paraphrase check: an NLI model (see
 * ParaphraseChecker) rules on the sentences the lexical check failed for
 * lack of word overlap, never on sentences that failed a number, negation
 * or condition check, with the same fail-closed rules as the LLM judge: a
 * "supported" verdict must clear the threshold and its source must pass
 * the number, negation and condition checks against the sentence.
 *
 * Each sentence is compared with a few passages of the sources: windows of
 * consecutive source sentences, those sharing the most words with it first.
 * The model never sees a whole long document, which keeps each pair within
 * its input length and the check fast.
 */

const { tokenize, contentTokens, splitSentences } = require('../evaluate/scoring');
const {
  REASONS,
  REASON_TEXT,
  lexicalReasons,
  confirmSupport,
} = require('./llm-judge');

/** How each re-check failure reads after "but". */
const MISMATCH_TEXT = {
  [REASONS.numberMismatch]: 'the numbers do not match its source',
  [REASONS.polarityMismatch]: 'the negation does not match its source',
  [REASONS.conditionMismatch]: 'it leaves out a condition of its source',
};

/** Source sentences per passage, and passages tried per sentence. */
const PASSAGE_SENTENCES = 2;
const PASSAGES_PER_SENTENCE = 4;

/**
 * Windows of `size` consecutive sentences of a source (the whole source
 * when it has no more sentences than that).
 * @private
 */
function passagesOf(doc, size) {
  const sentences = splitSentences(doc.content);
  if (sentences.length <= size) return [doc.content.trim()];
  const passages = [];
  for (let i = 0; i + size <= sentences.length; i += 1) {
    passages.push(sentences.slice(i, i + size).join(' '));
  }
  return passages;
}

/**
 * The passages to compare a sentence with: those sharing the most content
 * words with it, earlier first on a tie.
 *
 * @param {string} sentence
 * @param {Array<{doc: Object, text: string, words: Set<string>}>} passages
 * @param {number} limit
 * @returns {Array<{doc: Object, text: string}>}
 * @private
 */
function closestPassages(sentence, passages, limit) {
  const words = [...new Set(contentTokens(tokenize(sentence)))];
  return passages
    .map((p, order) => ({
      p,
      order,
      shared: words.filter((w) => p.words.has(w)).length,
    }))
    .sort((a, b) => b.shared - a.shared || a.order - b.order)
    .slice(0, limit)
    .map(({ p }) => p);
}

/**
 * @typedef {Object} ParaphraseReport
 * @property {Array<import('./check-answer').JudgeVerdict & {score?: number}>} verdicts
 *   - One per sentence, in order. `decidedBy` is 'paraphrase' for the
 *   sentences the model ruled on; `score` is the best entailment
 *   probability it gave the sentence
 * @property {string} [model] - The model, when the checker names one
 * @property {number} threshold - The entailment probability needed
 * @property {number} pairs - Passage and sentence pairs the model scored
 */

/**
 * Run the paraphrase check on the sentences that failed for lack of
 * overlap and combine its verdicts with the lexical result.
 *
 * @param {Object} params
 * @param {{entailment: (pairs: Array<[string, string]>) => Promise<number[]>, threshold?: number, model?: string}} params.checker
 * @param {Array<{text: string, classification: string, bestSource: Object|null}>} params.sentences
 * @param {Array<{id: string, content: string}>} params.docs
 * @param {boolean} [params.conditionCheck=true]
 * @returns {Promise<ParaphraseReport>}
 */
async function runParaphrase({ checker, sentences, docs, conditionCheck }) {
  const threshold =
    typeof checker.threshold === 'number' ? checker.threshold : 0.9;
  const reasons = lexicalReasons(sentences, docs, undefined, {
    conditionCheck,
  });
  const verdicts = sentences.map((s, i) => {
    const supported = reasons[i] === REASONS.supported;
    const best = s.bestSource;
    return {
      sentence: s.text,
      verdict: supported ? 'supported' : 'unsupported',
      sourceId:
        supported && best && best.docId !== undefined
          ? String(best.docId)
          : null,
      reason: REASON_TEXT[reasons[i]],
      lexicalReason: reasons[i],
      decidedBy: 'lexical',
    };
  });
  const report = {
    verdicts,
    ...(typeof checker.model === 'string' && { model: checker.model }),
    threshold,
    pairs: 0,
  };

  const pending = verdicts
    .map((v, i) => i)
    .filter((i) => reasons[i] === REASONS.lowOverlap);
  if (pending.length === 0) return report;

  const passages = docs.flatMap((doc) =>
    passagesOf(doc, PASSAGE_SENTENCES).map((text) => ({
      doc,
      text,
      words: new Set(tokenize(text)),
    })),
  );
  const asks = pending.map((i) => ({
    index: i,
    passages: closestPassages(
      verdicts[i].sentence,
      passages,
      PASSAGES_PER_SENTENCE,
    ),
  }));
  const pairs = asks.flatMap((ask) =>
    ask.passages.map((p) => [p.text, verdicts[ask.index].sentence]),
  );
  const scores = await checker.entailment(pairs);
  if (!Array.isArray(scores) || scores.length !== pairs.length) {
    throw new TypeError(
      `paraphrase.entailment returned ${Array.isArray(scores) ? scores.length : typeof scores} scores for ${pairs.length} pairs`,
    );
  }
  report.pairs = pairs.length;

  const answerText = verdicts.map((v) => v.sentence).join(' ');
  let k = 0;
  for (const ask of asks) {
    const entry = verdicts[ask.index];
    const scored = ask.passages
      .map((p) => ({ ...p, score: Number(scores[k++]) || 0 }))
      .sort((a, b) => b.score - a.score);
    entry.decidedBy = 'paraphrase';
    entry.score = scored.length > 0 ? scored[0].score : 0;
    const entailing = scored.filter((p) => p.score >= threshold);
    if (entailing.length === 0) {
      entry.reason = `paraphrase model: no source passage entails it (best ${entry.score.toFixed(2)}, needs ${threshold})`;
      continue;
    }
    // The best entailing passage whose source passes the re-checks
    let failed = null;
    for (const p of entailing) {
      const confirmed = confirmSupport(
        entry.sentence,
        [p.doc],
        answerText,
        conditionCheck,
      );
      if (confirmed.ok) {
        entry.verdict = 'supported';
        entry.sourceId = p.doc.id;
        entry.score = p.score;
        entry.reason = `paraphrase model: entailed by source "${p.doc.id}" (${p.score.toFixed(2)})`;
        failed = null;
        break;
      }
      failed = failed || confirmed.lexicalReason;
    }
    if (failed) {
      entry.decidedBy = 'lexical';
      entry.lexicalReason = failed;
      entry.reason = `paraphrase model said entailed, but ${MISMATCH_TEXT[failed]}; kept unsupported`;
    }
  }
  return report;
}

module.exports = { runParaphrase, passagesOf, closestPassages };

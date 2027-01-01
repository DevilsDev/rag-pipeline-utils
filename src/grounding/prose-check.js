'use strict';

/**
 * checkAnswer's `localModels` option: two small models (see LocalModels) read
 * ordinary paragraphs, where a wrong answer can share nearly all its words
 * with the sources: "The bakery opened in spring" for "in autumn", or "The
 * documents don't say who runs it", when they do.
 *
 * - A sentence that the words support is unsupported when a passage
 *   contradicts it and none entails it.
 * - So is one that gives another answer to the question than the sources do:
 *   "9 euros", when they say 12.
 * - A sentence that failed for lack of shared words, or for its "not", is
 *   supported when a passage entails it and its numbers and conditions match.
 * - A sentence that says what the documents lack is unsupported when they
 *   answer the question, or what the sentence says is missing.
 *
 * Tables, lists and headings are left to the other checks: the models read
 * them badly, and there the words and numbers tell enough.
 */

const {
  tokenize,
  contentTokens,
  splitSentences,
  isNegated,
  checkNumericConsistency,
  checkConditionConsistency,
} = require('../evaluate/scoring');
const { topicOf } = require('./covered-topic');
const { root, numberOf } = require('./claim-words');
const { checkPlacement } = require('./borrowed-number');
const { REASONS, lexicalReasons, confirmSupport } = require('./llm-judge');

// Chosen on the "dev" half of the sets in benchmarks/paragraphs
const CONTRADICTED = 0.8;
const NOT_ENTAILED = 0.5;
const ENTAILED = 0.8;
const ENTAILED_DENIAL = 0.95;
const ANSWERED = 4;
const ANSWERED_YES_NO = 10;
const ANSWERED_SURELY = 8;

const PASSAGES_PER_SENTENCE = 8;
const PASSAGES_PER_QUESTION = 3;
const LONGEST_PASSAGE = 1200;

const MARKED_LINE = /^(?:\||#{1,6}\s|[-*•]\s|\d+[.)]\s)/;
/** Whether a source holds nothing but paragraphs. */
const isProse = (text) =>
  text
    .split('\n')
    .every(
      (line, i, lines) =>
        !MARKED_LINE.test(line.trimStart()) &&
        (i === lines.length - 1 || !/\S:$/.test(line.trimEnd())),
    );

// What an answer to "how much" must hold: "written consent" doesn't say "how
// much notice"
const QUANTITY =
  /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter|third|free|once|twice|double|daily|weekly|monthly|yearly|annually|several|few|dozen|no|none|full|current)\b/i;
const ASKS_QUANTITY =
  /\bhow (?:much|many|long|old|far|high|deep|tall|big|large|wide|heavy|fast|loud|cold|hot)\b|\bwhat (?:percentage|number|price)\b|\bwhat\b.{0,200}\bcosts?\b/i;
const fits = (question, found) =>
  !ASKS_QUANTITY.test(question) || QUANTITY.test(found);

// "Massage is excluded": the model often takes these for contradicted when
// they are right
const DENIES =
  /\b(?:not|no|never|neither|nor|without|excluded?s?|cannot)\b|n['’]t\b/i;

// "It can be paused for eight weeks": which membership is in an earlier
// sentence
const NAME = /(?<=[\p{Ll}\d,;:]\s)\p{Lu}[\p{L}\d]+/u;
const NAMES = new RegExp(NAME, 'gu');

/**
 * Each two sentences in a row, after the last sentence before them that names
 * something when the first of them doesn't.
 */
function windowsOf(content) {
  const sentences = splitSentences(content);
  const windows = [];
  let named = -1;
  for (let i = 0; i < Math.max(1, sentences.length - 1); i += 1) {
    if (NAME.test(sentences[i])) named = i;
    windows.push(
      [
        ...(named >= 0 && named < i ? [sentences[named]] : []),
        ...sentences.slice(i, i + 2),
      ].join(' '),
    );
  }
  return windows;
}

/** A source in parts that a model can read, at the ends of sentences. */
function partsOf(content) {
  const parts = [];
  let part = '';
  for (const sentence of splitSentences(content)) {
    if (part && part.length + 1 + sentence.length > LONGEST_PASSAGE) {
      parts.push(part);
      part = '';
    }
    part += (part ? ' ' : '') + sentence;
  }
  if (part) parts.push(part);
  return parts;
}

const passagesIn = (docs, split) =>
  docs.flatMap((doc) =>
    split(doc.content).map((text) => ({
      doc,
      text,
      words: new Set(tokenize(text)),
    })),
  );

/** The passages that share the most words with a text, first ones first. */
function closest(text, passages, limit) {
  const words = [...new Set(contentTokens(tokenize(text)))];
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
 * Whether a passage names nothing but what the sentence names: not the Light
 * cover's list, for the Complete cover.
 */
const namesOnly = (text, sentence) =>
  !NAME.test(` ${sentence}`) ||
  [...text.matchAll(NAMES)].every(([name]) => sentence.includes(name));

const YES_NO =
  /^\W*(?:is|are|was|were|do|does|did|can|could|may|must|has|have|had|will|would|should)\b/i;
/** The words of a text, and its numbers as "#2" for "two". */
const wordsIn = (text) =>
  new Set(
    contentTokens(tokenize(text)).map((w) => {
      const number = numberOf(w);
      return number === null ? root(w) : `#${number}`;
    }),
  );

// "weekly", "Fridays": one of these for another is never a synonym
const TIME_NAME =
  /^(?:(?:hour|week|month|quarter)ly|daily|annual|yearly|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|winter)$/;
const timesIn = (text) =>
  tokenize(text)
    .filter((w) => TIME_NAME.test(w))
    .map((w) => w.replace(/days$/, 'day').replace(/^yearly$/, 'annual'));

/**
 * How a sentence gives another answer to a question than the one found in the
 * sources: 'amount' for other numbers or days, 'words' when it has none of
 * its words ("Lisbon" for "Porto"). Or null.
 */
function otherAnswer(question, sentence, found) {
  const asked = wordsIn(question);
  const said = wordsIn(sentence);
  const own = [...wordsIn(found)].filter((w) => !asked.has(w));
  const numbers = own.filter((w) => /\d/.test(w));
  const numbersSaid = [...said].filter((w) => /\d/.test(w));
  if (numbers.length > 0 && numbersSaid.length > 0) {
    return numbers.some((n) => said.has(n)) ||
      // "two weeks", for "14 days"
      checkNumericConsistency(sentence, found).consistent
      ? null
      : 'amount';
  }
  if (numbers.length > 0) return null;
  const [times, timesSaid] = [timesIn(found), timesIn(sentence)];
  if (times.length > 0 && timesSaid.length > 0) {
    return times.some((t) => timesSaid.includes(t)) ? null : 'amount';
  }
  return own.length > 0 && !own.some((w) => said.has(w)) ? 'words' : null;
}

// "With pets, the filter should be cleaned every month", when asked how often
const IN_CASE =
  /^\W*(?:with|without|if|when|for|during|on|under|in|at|after|before|unless|until)\s([^,]{1,80}),|\s(?:if|when|unless|except|for)\s([^,.]{1,80})/i;
/** Whether a sentence speaks of a case that the question doesn't. */
function isOtherCase(question, sentence) {
  const [, before, after] = IN_CASE.exec(sentence) || [];
  const asked = wordsIn(question);
  return [...wordsIn(before || after || '')].some(
    (w) => !asked.has(w) && !/\d/.test(w),
  );
}

/** Whether a sentence is about a thing of the sources that the question isn't. */
const namesAnother = (sentence, question, docs) =>
  [...` ${sentence}`.matchAll(NAMES)].some(
    ([name]) =>
      !question.includes(name) && docs.some((d) => d.content.includes(name)),
  );

function checkLength(name, given, asked) {
  if (!Array.isArray(given) || given.length !== asked) {
    throw new TypeError(
      `localModels.${name} returned ${Array.isArray(given) ? given.length : typeof given} results for ${asked} pairs`,
    );
  }
  return given;
}

/** The best answer to a question in the passages closest to it. */
async function bestAnswer(question, passages, ask) {
  const near = closest(question, passages, PASSAGES_PER_QUESTION);
  const found = await ask(near.map((p) => [question, p.text]));
  return found
    .map(({ text, margin }, i) => ({
      text,
      doc: near[i].doc,
      margin: fits(question, text) ? margin : Math.min(margin, -5),
    }))
    .reduce((a, b) => (b.margin > a.margin ? b : a));
}

/**
 * The answer that the sources give to a question, or to what a sentence says
 * they lack. Null when they don't.
 */
async function answerTo(sentence, question, passages, ask) {
  const { topic = '' } = topicOf(sentence) || {};
  const own =
    topic &&
    `${topic[0].toUpperCase()}${topic.slice(1).replace(/[.\s]{0,20}$/, '')}?`;
  const best = [];
  for (const asked of [question, own].filter(Boolean)) {
    best.push(await bestAnswer(asked, passages, ask));
  }
  if (best.length === 0) return null;
  const mean = best.reduce((total, b) => total + b.margin, 0) / best.length;
  const needed = /^(?:whether|if)\b/i.test(topic) ? ANSWERED_YES_NO : ANSWERED;
  return mean > needed
    ? best.reduce((a, b) => (b.margin > a.margin ? b : a))
    : null;
}

/**
 * @typedef {Object} LocalModelsVerdict
 * @property {string} sentence
 * @property {'supported'|'unsupported'} verdict - The combined verdict
 * @property {'inference'|'question'} decidedBy - The model that decided it
 * @property {string} reason - Why, in words
 * @property {string|null} sourceId - The source that it read this in
 */

/**
 * What the `localModels` option did.
 *
 * @typedef {Object} LocalModelsReport
 * @property {boolean} used - false when a source holds a table, a list or a
 *   heading: the models read paragraphs only, and the other checks stand
 * @property {LocalModelsVerdict[]} verdicts - The sentences whose verdict the
 *   models changed, in order
 * @property {string[]} [models] - The names of the models
 */

/**
 * Let the models read the sentences that the words alone don't settle.
 *
 * @param {Object} params
 * @param {import('./check-answer').LocalModelsCheck} params.localModels
 * @param {Array<{text: string, classification: string}>} params.sentences
 * @param {Set<string>} params.unsupported - Sentences unsupported so far
 * @param {Set<string>} params.settled - Sentences that another model ruled on
 * @param {{sentences: string[], contradicted?: string[]}} params.abstention
 * @param {boolean} params.allowAbstention
 * @param {Array<{id: string, content: string}>} params.docs
 * @param {string} [params.question]
 * @param {string} params.answer
 * @param {boolean} [params.conditionCheck=true]
 * @returns {Promise<LocalModelsReport>}
 */
async function runLocalModels({
  localModels,
  sentences,
  unsupported,
  settled,
  abstention,
  allowAbstention,
  docs,
  question,
  answer,
  conditionCheck = true,
}) {
  const report = {
    used: docs.length > 0 && docs.every((doc) => isProse(doc.content)),
    verdicts: [],
    ...(Array.isArray(localModels.models) && { models: localModels.models }),
  };
  if (!report.used) return report;

  const abstains = new Set(
    [...abstention.sentences, ...(abstention.contradicted || [])].map((s) =>
      s.trim(),
    ),
  );
  const reasons = lexicalReasons(sentences, docs, undefined, {
    conditionCheck,
  });
  const ask = async (pairs) =>
    checkLength('answers', await localModels.answers(pairs), pairs.length);
  const infer = async (pairs) =>
    checkLength('inference', await localModels.inference(pairs), pairs.length);
  let windows;
  let parts;
  let given;

  for (const [i, { text }] of sentences.entries()) {
    const sentence = text.trim();
    const isFlagged = unsupported.has(text);
    const decide = (verdict, decidedBy, reason, doc) =>
      report.verdicts.push({
        sentence: text,
        verdict,
        decidedBy,
        reason,
        sourceId: doc ? doc.id : null,
      });

    if (abstains.has(sentence)) {
      // Without allowAbstention, each of them is unsupported already
      if (!allowAbstention || isFlagged) continue;
      parts = parts || passagesIn(docs, partsOf);
      const found = await answerTo(sentence, question, parts, ask);
      if (found) {
        decide(
          'unsupported',
          'question',
          `question model: source "${found.doc.id}" answers it: "${found.text}"`,
          found.doc,
        );
      }
      continue;
    }
    if (settled.has(text)) continue;

    const lacksWords = reasons[i] === REASONS.lowOverlap;
    const isReadable = isFlagged
      ? lacksWords ||
        (reasons[i] === REASONS.polarityMismatch &&
          isNegated(tokenize(sentence)))
      : reasons[i] === REASONS.supported;
    if (!isReadable) continue;

    windows = windows || passagesIn(docs, windowsOf);
    const near = closest(sentence, windows, PASSAGES_PER_SENTENCE);
    const scores = await infer(near.map((p) => [p.text, sentence]));
    const placed = checkPlacement(sentence, docs, { answerText: answer });

    if (!isFlagged) {
      const entailed = Math.max(...scores.map((s) => s.entailment));
      const contradicted = Math.max(...scores.map((s) => s.contradiction));
      if (
        !DENIES.test(sentence) &&
        contradicted > CONTRADICTED &&
        entailed < NOT_ENTAILED &&
        !placed.supportedBy
      ) {
        const at = scores.findIndex((s) => s.contradiction === contradicted);
        decide(
          'unsupported',
          'inference',
          `inference model: contradicted by source "${near[at].doc.id}" (${contradicted.toFixed(2)})`,
          near[at].doc,
        );
        continue;
      }
      // Among near-identical rules, the question model can pick the wrong one
      if (!question || YES_NO.test(question) || placed.supportedBy) continue;
      parts = parts || passagesIn(docs, partsOf);
      given = given || (await bestAnswer(question, parts, ask));
      const isUnlike = (said) => {
        const how = otherAnswer(question, said, given.text);
        // "Sold badly" for "sold poorly" is entailed
        return how === 'amount' || (how && entailed < NOT_ENTAILED);
      };
      if (
        given.margin > ANSWERED_SURELY &&
        isUnlike(sentence) &&
        !isOtherCase(question, sentence) &&
        !namesAnother(sentence, question, docs)
      ) {
        // "It opens at 10" isn't an answer to what entry costs
        const [own] = await ask([[question, sentence]]);
        if (own.margin > -ANSWERED && isUnlike(own.text)) {
          decide(
            'unsupported',
            'question',
            `question model: source "${given.doc.id}" answers "${given.text}"`,
            given.doc,
          );
        }
      }
      continue;
    }
    if (placed.rejected) continue;
    const at = scores.findIndex(({ entailment }, k) => {
      const { doc, text: passage } = near[k];
      if (lacksWords) {
        return (
          entailment >= ENTAILED &&
          confirmSupport(sentence, [doc], answer, conditionCheck).ok
        );
      }
      // "Rent is eligible, but travel is not", for "Travel isn't covered":
      // the word check can't pair the two
      return (
        entailment >= ENTAILED_DENIAL &&
        namesOnly(passage, sentence) &&
        checkNumericConsistency(sentence, doc.content).consistent &&
        (!conditionCheck ||
          checkConditionConsistency(sentence, doc.content, answer).consistent)
      );
    });
    if (at >= 0) {
      decide(
        'supported',
        'inference',
        `inference model: entailed by source "${near[at].doc.id}" (${scores[at].entailment.toFixed(2)})`,
        near[at].doc,
      );
    }
  }
  return report;
}

module.exports = { runLocalModels, isProse, windowsOf, partsOf };

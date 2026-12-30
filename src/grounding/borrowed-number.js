'use strict';

/**
 * A claim whose number belongs to something else in the sources: "Meals are
 * reimbursed up to 250 euros per day" when the sentence about meals says 60
 * euros and 250 euros is a hotel rate (F-036). The word and number checks
 * pass it, because one source holds both the words and the number.
 */

const {
  splitSentences,
  tokenize,
  extractNumbers,
  withoutMarkers,
} = require('../evaluate/scoring');
const { stem, subjectOf, sourceText } = require('./abstention');

const NUMBER_WORD =
  '(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)';
const UNIT =
  '(?:days?|weeks?|months?|years?|hours?|minutes?|euros?|eur|dollars?|usd|pounds?|percent)';

// A number, then its unit, with at most one word between ("ten working
// days"). Not inside a longer number or word.
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{N}.,])(\\d+(?:[.,]\\d+)*(?:\\s+(?:thousand|million|billion))?|${NUMBER_WORD}(?:[\\s-]+(?:and\\s+)?${NUMBER_WORD})*)[\\s-]+(?:(?!per\\b|a\\b|an\\b|and\\b|or\\b|to\\b)\\p{L}+[\\s-]+)?(${UNIT})\\b`,
  'giu',
);

const CURRENCY = { $: 'dollars', '€': 'euros', '£': 'pounds' };
const UNIT_NAMES = { eur: 'euro', usd: 'dollar' };

/** The amounts a text states: `{ value: "250", unit: "euro" }`. */
function amounts(text) {
  const spelled = String(text)
    .replace(
      /([$€£])\s?(\d+(?:[.,]\d+)*(?:\s+(?:thousand|million|billion)\b)?)/gi,
      (_, sign, number) => `${number} ${CURRENCY[sign]}`,
    )
    .replace(/(\d)\s?%/g, '$1 percent');
  return [...spelled.matchAll(AMOUNT)].flatMap(([, number, word]) => {
    const { values } = extractNumbers(number);
    const unit = stem(word.toLowerCase());
    return values.length === 1
      ? [{ value: values[0], unit: UNIT_NAMES[unit] || unit }]
      : [];
  });
}

// A source's sentences are read once, not once per claim
const readSources = new WeakMap();

/** A source's sentences, each with its words, numbers and amounts. */
function sentencesOf(source) {
  const text = sourceText(source);
  const cached =
    source && typeof source === 'object' ? readSources.get(source) : null;
  if (cached && cached.text === text) return cached.sentences;
  const sentences = splitSentences(text).map((sentence) => ({
    text: sentence,
    words: new Set(tokenize(sentence).map(stem)),
    numbers: new Set(extractNumbers(sentence).parts),
    amounts: amounts(sentence),
  }));
  if (source && typeof source === 'object') {
    readSources.set(source, { text, sentences });
  }
  return sentences;
}

/**
 * The amount a claim takes from something else in the sources, or null.
 *
 * Kept narrow, so that a correct claim isn't failed: the claim must share at
 * least two subject words with the sources; at least one source sentence
 * must hold all of them and state another amount in the same unit, or the
 * same number in another unit; and no
 * sentence that holds them all may state the claim's amount. Words that no
 * source has don't count. When no single sentence covers the claim's subject
 * nothing is decided here.
 *
 * @param {string} claim - One sentence of an answer
 * @param {Array<string|Object>} sources
 * @returns {{value: string, unit: string, sourceSentence: string}|null}
 */
function borrowedNumber(claim, sources) {
  const text = withoutMarkers(String(claim || ''));
  const stated = amounts(text);
  if (stated.length === 0) return null;
  const sentences = (sources || []).flatMap(sentencesOf);
  const subject = subjectOf(text).filter((word) =>
    sentences.some((s) => s.words.has(word)),
  );
  if (subject.length < 2) return null;
  const about = sentences.filter((s) => subject.every((w) => s.words.has(w)));
  for (const { value, unit } of stated) {
    // The claim's number, unless the sentence gives it in another unit only
    // ("300 euros" doesn't state "300 days")
    const states = (s) => {
      const units = s.amounts.filter((a) => a.value === value);
      return units.length > 0
        ? units.some((a) => a.unit === unit)
        : s.numbers.has(value);
    };
    if (about.some(states)) continue;
    const other = about.find((s) =>
      s.amounts.some((a) => a.unit === unit || a.value === value),
    );
    if (other) return { value, unit, sourceSentence: other.text };
  }
  return null;
}

module.exports = { borrowedNumber, amounts };

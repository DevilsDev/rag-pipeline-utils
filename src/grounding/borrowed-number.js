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
  STOPWORDS,
} = require('../evaluate/scoring');
const { stem, subjectOf, sourceText } = require('./claim-words');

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

// A number and the word after it, for what AMOUNT has no unit for: "six
// classes", "14 characters"
const COUNT = new RegExp(
  `(?<![\\p{L}\\p{N}.,])(\\d+(?:[.,]\\d+)*|${NUMBER_WORD}(?:[\\s-]+${NUMBER_WORD})*)[\\s-]+(\\p{L}{3,})`,
  'giu',
);

/** Every amount of a text, also of things without a unit of measure. */
function counts(text) {
  const found = amounts(text);
  for (const [, number, word] of String(text).matchAll(COUNT)) {
    const { values } = extractNumbers(number);
    const lower = word.toLowerCase();
    if (values.length !== 1 || STOPWORDS.has(lower) || lower === 'per')
      continue;
    if (found.some((a) => a.value === values[0])) continue;
    found.push({ value: values[0], unit: stem(lower), counted: true });
  }
  return found;
}

/** A word without its ending, so "working from home" is "work from home". */
function root(token) {
  const word = stem(token);
  const cut = word.replace(/(?:ing|ed)$/, '');
  if (cut === word || cut.length < 3) return word.replace(/(?<=\w{3})e$/, '');
  return cut.replace(/([^aeiouls])\1$/, '$1').replace(/ll$/, 'l');
}

// Where a sentence breaks into statements that can each hold a number
const CLAUSE_BREAK =
  /(?<!\d),|,(?!\d{3}\b)|[;:–—]|\s-\s|\b(?:and|or|but|plus|while|whereas)\b/i;

/**
 * The statements of a sentence that hold an amount, each with its amounts
 * and what it is about. One with no subject of its own ("(up to ten days per
 * year)") is about what stands before it. `previous` is what the statement
 * before it is about.
 */
function statements(text) {
  const found = [];
  const read = (part, before) => {
    let subject = before;
    let previous = [];
    for (const clause of part.split(CLAUSE_BREAK)) {
      const own = counts(clause);
      const units = new Set(own.map((a) => a.unit));
      const words = subjectOf(clause);
      if (words.some((w) => !units.has(w))) {
        previous = subject === before ? [] : subject;
        subject = words;
      }
      if (own.length > 0) found.push({ amounts: own, subject, previous });
    }
  };
  read(text.replace(/\([^()]*\)/g, ' , '), []);
  for (const { 1: inside, index } of text.matchAll(/\(([^()]*)\)/g)) {
    const before = text.slice(Math.max(0, index - 200), index);
    read(inside, subjectOf(before.split(/[(),;]/).pop()));
  }
  return found;
}

// A Markdown heading, or a line that opens a list ("Hotel limits:")
const HEADING = /^#{1,6}\s|:$/;
const POINTS_BACK = /^(?:it|its|this|that|these|those|they|their|such)\b/i;

// A source's sentences are read once, not once per claim
const readSources = new WeakMap();

/** A source's sentences, each with its words, numbers and amounts. */
function sentencesOf(source) {
  const text = sourceText(source);
  const cached =
    source && typeof source === 'object' ? readSources.get(source) : null;
  if (cached && cached.text === text) return cached.sentences;
  let before = [];
  let heading = [];
  const sentences = splitSentences(text).map((sentence) => {
    const roots = tokenize(sentence).map(root);
    if (HEADING.test(sentence)) heading = roots;
    // What a short sentence leaves to the text around it: its heading, and
    // the sentence it points back to
    const context = POINTS_BACK.test(sentence)
      ? [...heading, ...before]
      : heading;
    before = roots;
    return {
      text: sentence,
      words: new Set(tokenize(sentence).map(stem)),
      numbers: new Set(extractNumbers(sentence).parts),
      amounts: amounts(sentence),
      counts: counts(sentence),
      roots: new Set(roots),
      context: new Set([...roots, ...context]),
    };
  });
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
 * same number in another unit; and no sentence that holds them all may state
 * the claim's amount. Words that no source has don't count. A claim that no
 * single sentence covers is read statement by statement
 * (borrowedInStatement).
 *
 * @param {string} claim - One sentence of an answer
 * @param {Array<string|Object>} sources
 * @returns {{value: string, unit: string, sourceSentence: string}|null}
 */
function borrowedNumber(claim, sources) {
  const text = withoutMarkers(String(claim || ''));
  const parts = statements(text);
  if (parts.length === 0) return null;
  const sentences = (sources || []).flatMap(sentencesOf);
  const whole = borrowedInClaim(text, sentences);
  if (whole) return whole;
  for (const part of parts) {
    const borrowed = borrowedInStatement(part, sentences);
    if (borrowed) return borrowed;
  }
  return null;
}

/** borrowedNumber for a sentence taken as one statement. */
function borrowedInClaim(text, sentences) {
  const stated = amounts(text);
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

// Words that say the sources hold something, not what it is about: "The
// handbook only covers working from home"
const ABOUT_SOURCES = new Set(
  (
    'only just also mainly mostly cover mention include describe address ' +
    'discuss handbook document source policy guide'
  )
    .split(' ')
    .map(root),
);

// Share of a statement's words a source sentence must have to be about it
const MOSTLY = 2 / 3;

const HOURS = { minute: 1 / 60, hour: 1, day: 24, week: 168 };

/** Whether an amount is another answer to the same "how much?". */
function differs(a, b) {
  if (a.unit === b.unit) return a.value !== b.value;
  if (a.counted || b.counted) return false;
  if (a.value === b.value) return true;
  return (
    a.unit in HOURS &&
    b.unit in HOURS &&
    Math.abs(a.value * HOURS[a.unit] - b.value * HOURS[b.unit]) > 1e-6
  );
}

/**
 * The same for one statement of a longer sentence: "It covers remote work
 * (working from home for up to ten days per year) and travel", where no
 * source sentence is about all of that. The number is borrowed when a source
 * sentence gives another amount for the statement's subject, and every
 * sentence that gives the statement's amount shares less of that subject:
 * only some of the words the first one shares, and none it lacks.
 */
function borrowedInStatement(
  { amounts: stated, subject, previous },
  sentences,
) {
  const words = [...new Set(subject.map(root))].filter(
    (word) => !ABOUT_SOURCES.has(word),
  );
  const shared = (held) => words.filter((w) => held.has(w));
  // "…costs $60 and takes 2 weeks": one word says little of what takes 2
  // weeks, so a sentence on the previous statement's subject counts too
  const earlier = words.length === 1 ? previous.map(root) : [];
  for (const amount of stated) {
    const { value, unit } = amount;
    const states = (s) => {
      const same = s.counts.filter((a) => a.value === value);
      return same.length > 0 && !amount.counted && !same.some((a) => a.counted)
        ? same.some((a) => a.unit === unit)
        : s.numbers.has(value);
    };
    const stating = sentences.filter(states);
    const other = sentences.find((s) => {
      if (states(s)) return false;
      if (!s.counts.some((a) => differs(a, amount))) return false;
      const common = shared(s.roots);
      return (
        common.length > 0 &&
        common.length >= words.length * MOSTLY &&
        stating.every((held) => {
          const also = shared(held.context);
          return (
            also.length < common.length &&
            also.every((w) => common.includes(w)) &&
            !earlier.some((w) => held.context.has(w) && !s.roots.has(w))
          );
        })
      );
    });
    if (other) return { value, unit, sourceSentence: other.text };
  }
  return null;
}

module.exports = { borrowedNumber, amounts };

'use strict';

/**
 * Whether an answer says the right thing about the right thing. Both the
 * answer and the sources are read into statements (statements.js), so an
 * amount is compared with the policy, coverage or group it belongs to, also
 * when a heading or a table column names it: "The Standard policy covers
 * theft up to 900 euros" is wrong when 900 euros is Standard's limit for
 * water damage and Premium's for theft.
 */

const {
  withoutMarkers,
  checkConditionConsistency,
  computeSupportScore,
  tokenize,
} = require('../evaluate/scoring');
const { sourceText } = require('./claim-words');
const { SOURCE } = require('./gap-sentence');
const {
  readStatements,
  comparable,
  plain,
  wordsOf,
  GENERIC,
  NEGATION,
  DENIAL,
} = require('./statements');

// Metadata that says what a whole chunk is about
const TITLE_KEYS = ['title', 'heading', 'section', 'headings'];

/** The titles a source's metadata gives it. */
function titlesOf(source) {
  const metadata =
    (source && typeof source === 'object' && source.metadata) || {};
  return TITLE_KEYS.flatMap((key) => metadata[key]).filter(
    (value) =>
      typeof value === 'string' && value.length > 0 && value.length <= 120,
  );
}

// A source is read once, not once per claim
const readOnce = new WeakMap();

/** The statements of a source. */
function statementsOf(source) {
  const text = sourceText(source);
  if (!source || typeof source !== 'object') return readStatements(text);
  const cached = readOnce.get(source);
  if (cached && cached.text === text) return cached.statements;
  const statements = readStatements(text, titlesOf(source));
  readOnce.set(source, { text, statements });
  return statements;
}

/** The statements of all sources, each with the position of its source. */
function allStatements(sources) {
  return (sources || []).flatMap((source, index) =>
    statementsOf(source).map((statement) => ({ statement, index })),
  );
}

// Every sentence of an answer is compared with the same sources
const indexed = new WeakMap();

/**
 * The statements of the sources, with what finds them: by amount, and by
 * each word they are surely about.
 */
function indexOf(sources) {
  const list = Array.isArray(sources) ? sources : [];
  const read = list.map(statementsOf);
  const cached = indexed.get(list);
  if (
    cached &&
    cached.read.length === read.length &&
    cached.read.every((r, i) => r === read[i])
  ) {
    return cached;
  }
  const all = allStatements(list);
  const byValue = new Map();
  const byWord = new Map();
  const vocabulary = new Set();
  const add = (map, key, item) => {
    const held = map.get(key);
    if (held) held.push(item);
    else map.set(key, [item]);
  };
  for (const item of all) {
    const { amount, sure, maybe } = item.statement;
    for (const word of maybe) vocabulary.add(word);
    if (amount) add(byValue, amount.value, item);
    for (const word of sure) add(byWord, word, item);
  }
  const durations = all.filter(
    ({ statement: { amount } }) => amount && amount.unit in HOURS,
  );
  const index = { read, all, byValue, byWord, durations, vocabulary };
  indexed.set(list, index);
  return index;
}

/** The statements surely about at least `count` of these words. */
function aboutMost(words, count, byWord) {
  const lists = words
    .map((w) => byWord.get(w) || [])
    .sort((a, b) => a.length - b.length)
    // One of these holds any statement with that many of the words
    .slice(0, words.length - count + 1);
  return [...new Set(lists.flat())];
}

/** The statements of a claim, read after the text that leads up to it. */
function claimStatements(claim, before) {
  const alone = readStatements(claim);
  if (!before) return alone;
  if (!alone.some((s) => s.amount !== null || s.denies)) return alone;
  const whole = readStatements(`${before}${claim}`).slice(-alone.length);
  // The claim's own statements, unless the text before it changes how it is
  // read
  return whole.length === alone.length &&
    whole.every(
      (s, i) =>
        (s.amount && s.amount.value) ===
        (alone[i].amount && alone[i].amount.value),
    )
    ? whole
    : alone;
}

// Share of a claim's words a statement must have to support it, as for a
// whole source (CitationTracker's similarityThreshold)
const MIN_SUPPORT = 0.5;

// Most amounts of one sentence that are compared
const MAX_AMOUNTS = 60;

// Share of a claim's words the other amount's statement must have
const MOSTLY = 2 / 3;

const same = (a, b) => a.value === b.value && comparable(a, b);

const HOURS = {
  minute: 1 / 60,
  hour: 1,
  day: 24,
  week: 168,
  month: 730,
  year: 8760,
};
const TIME_UNITS = Object.keys(HOURS);
const MONEY = new Set(['euro', 'dollar', 'pound', 'cent']);
const hours = (a) => Number(a.value) * HOURS[a.unit];

/** Whether two lengths of time are equal, near enough: a month, 30 days. */
const sameTime = (a, b) =>
  a.unit in HOURS &&
  b.unit in HOURS &&
  Math.abs(hours(a) - hours(b)) <= 0.05 * Math.max(hours(a), hours(b));

/** Whether an amount is another answer to the same "how much?". */
function differs(a, b) {
  if (a.unit === b.unit) return a.value !== b.value;
  if (a.unit === null && a.of) return a.of === b.unit && a.value !== b.value;
  if (b.unit === null && b.of) return b.of === a.unit && a.value !== b.value;
  if (a.unit === 'free') return MONEY.has(b.unit) && b.value !== '0';
  // Weeks and months, but not days and years, answer the same question
  return (
    a.unit in HOURS &&
    b.unit in HOURS &&
    (Math.abs(TIME_UNITS.indexOf(a.unit) - TIME_UNITS.indexOf(b.unit)) === 1 ||
      (HOURS[a.unit] <= 24 && HOURS[b.unit] <= 24)) &&
    !sameTime(a, b)
  );
}

const specific = (words) => [...words].filter((word) => !GENERIC.has(word));

// What a name is a name of: a "Standard" column is "the Standard policy"
const KINDS = new Set(
  (
    'policy plan tariff contract package scheme insurance warranty option ' +
    'customer employee staff member rule case period per'
  ).split(' '),
);
/** Words a source leaves out without saying anything else. */
const unnamed = (word, vocabulary) => KINDS.has(word) && !vocabulary.has(word);

const AT_LEAST = /\b(?:at least|minimum|no less than|not less than)\b/i;
const AT_MOST =
  /\b(?:at most|up to|maximum|max|no more than|not more than|limit(?:ed)?|capped)\b/i;
/** Whether one text gives a lower bound and the other an upper one. */
const boundsClash = (a, b) =>
  (AT_LEAST.test(a) && AT_MOST.test(b) && !AT_LEAST.test(b)) ||
  (AT_LEAST.test(b) && AT_MOST.test(a) && !AT_LEAST.test(a));

/**
 * Compares a claim with what the sources state.
 *
 * - `misplaced`: an amount the sources give only for something else, while
 *   they give another amount, or none, for what the claim names.
 * - `contradicted`: the claim says something isn't covered, and a source
 *   statement covers all it names.
 * - `supportedBy`: positions of the sources whose statements, read with
 *   their headings and columns, say what the claim says; null when they
 *   don't. `score`: the share of its words they have.
 *
 * It decides nothing (all null) when the statements don't settle it.
 *
 * @param {string} claim - One sentence of an answer
 * @param {Array<string|Object>} sources
 * @param {Object} [options]
 * @param {string} [options.before] - The answer's text before the claim
 * @param {string|Object} [options.answerText] - The whole answer, for a
 *   condition that it keeps in another sentence
 * @param {boolean} [options.conditionCheck=true]
 * @returns {{misplaced: {value: string, unit: string, sourceSentence: string}|null, contradicted: {sourceSentence: string}|null, confirmed: boolean, possible: boolean, supportedBy: number[]|null, score?: number}}
 *   `confirmed`: the sources state every amount for all that the claim ties
 *   it to. `possible`: they may, by words that a sentence leaves open
 */
function compareStatements(
  claim,
  sources,
  { before, answerText, conditionCheck = true } = {},
) {
  const none = {
    misplaced: null,
    contradicted: null,
    confirmed: false,
    possible: false,
    supportedBy: null,
  };
  const text = withoutMarkers(String(claim || ''));
  const denies = DENIAL.test(text);
  const read = claimStatements(text, before);
  const amounts = read.filter((s) => s.amount !== null);
  if (amounts.length === 0 && !denies) return none;
  const index = indexOf(sources);
  if (index.all.length === 0) return none;
  if (amounts.length === 0) {
    return { ...none, ...compareDenial(text, read, index) };
  }
  // A long list of amounts isn't told apart
  if (amounts.length > MAX_AMOUNTS) return none;

  const { byValue, byWord, durations, vocabulary } = index;
  let confirmed = true;
  let possible = true;
  const used = [];
  for (const { amount, sure, maybe } of amounts) {
    const words = specific(sure).filter((word) => vocabulary.has(word));
    const giving = [
      ...(byValue.get(amount.value) || []).filter((s) =>
        same(s.statement.amount, amount),
      ),
      ...durations.filter(
        (s) =>
          s.statement.amount.unit !== amount.unit &&
          sameTime(s.statement.amount, amount),
      ),
    ];
    const holding =
      words.length > (amount.unit === null ? 1 : 0)
        ? giving.filter((s) => words.every((w) => s.statement.sure.includes(w)))
        : [];
    const extra = ({ statement }) =>
      specific(statement.own).some((w) => !maybe.includes(w));
    // "Overtime is paid at 200 percent" leaves out "on Sundays", and another
    // amount is given for overtime as such
    const partial =
      holding.length > 0 &&
      holding.every(extra) &&
      aboutMost(words, words.length, byWord).some(
        (s) =>
          s.statement.amount &&
          differs(s.statement.amount, amount) &&
          words.every((w) => s.statement.sure.includes(w)) &&
          !extra(s),
      );
    if (holding.length > 0 && !partial) used.push({ ...holding[0], amount });
    else confirmed = false;
    if (
      partial ||
      words.length === 0 ||
      !giving.some((s) => words.every((w) => s.statement.maybe.includes(w)))
    ) {
      possible = false;
    }
    // A number without a unit ("open from 9 to 5") says little: only when
    // enough else is named
    if (words.length === 0) continue;
    if (amount.unit === null && (words.length < 2 || !amount.stated)) continue;
    const most = Math.ceil(words.length * MOSTLY);
    const about = aboutMost(words, most, byWord);
    const held = giving.map((s) =>
      words.filter((w) => s.statement.maybe.includes(w)),
    );
    const fewer = (common) =>
      held.every(
        (own) =>
          own.length < common.length && own.every((w) => common.includes(w)),
      );
    const other =
      about.find(({ statement }) => {
        if (!statement.amount || !differs(statement.amount, amount)) {
          return false;
        }
        const common = words.filter((w) => statement.sure.includes(w));
        return (
          // No source gives the amount: only a statement on all of it
          common.length >= (giving.length > 0 ? most : words.length) &&
          fewer(common)
        );
      }) ||
      // "Storm damage: not covered", for an answer that gives a limit
      about.find(
        ({ statement }) =>
          statement.denies &&
          words.length > 1 &&
          words.every((w) => statement.sure.includes(w)) &&
          // Not "theft abroad is not covered", for an answer on theft
          specific(statement.own).every((w) => words.includes(w)) &&
          fewer(words),
      );
    if (other) {
      return {
        ...none,
        misplaced: {
          value: amount.value,
          unit: amount.unit,
          sourceSentence: other.statement.text,
        },
      };
    }
  }
  if (!confirmed) return { ...none, possible };
  return {
    ...none,
    confirmed,
    possible,
    ...supportOf(text, used, vocabulary, {
      conditionCheck,
      answerText,
    }),
  };
}

// "…, according to the documents", "Based on the table, …"
const ACCORDING = new RegExp(
  `\\b(?:according\\s+to|based\\s+on|as\\s+(?:stated|listed|shown|given|described)\\s+(?:in|by))\\s+${SOURCE}\\b`,
  'gi',
);

/**
 * The sources of the statements that support a claim with amounts, or null
 * when the claim says more than they do, or drops a condition of theirs.
 */
function supportOf(text, used, vocabulary, { conditionCheck, answerText }) {
  if (NEGATION.test(plain(text)) || used.some((u) => u.statement.negated))
    return null;
  const held = new Set(used.flatMap((u) => [...u.statement.maybe]));
  const said = specific(wordsOf(plain(text).replace(ACCORDING, ' '))).filter(
    // What is counted is part of the amount ("six classes")
    (w) => !used.some((u) => u.amount.unit === w),
  );
  const sourceSentences = used.map((u) => u.statement.text);
  if (sourceSentences.some((s) => boundsClash(text, s))) return null;
  if (
    conditionCheck &&
    !checkConditionConsistency(text, sourceSentences.join(' '), answerText)
      .consistent
  ) {
    return null;
  }
  const supportedBy = [...new Set(used.map((u) => u.index))];
  if (said.every((w) => held.has(w) || unnamed(w, vocabulary))) {
    return { supportedBy, score: 1 };
  }
  // Other words count as they do against a whole source
  const read = used.map(
    (u) => `${u.statement.sure.join(' ')} ${u.statement.text}`,
  );
  const score = computeSupportScore(
    tokenize(text),
    new Set(tokenize(read.join(' '))),
  );
  return score >= MIN_SUPPORT ? { supportedBy, score } : null;
}

/** A claim that something isn't covered, against what the sources cover. */
function compareDenial(text, read, { all, byWord, vocabulary }) {
  const said = [...new Set(specific(wordsOf(plain(text))))];
  // The heading or policy the answer named before
  const lead = specific(read.flatMap((s) => [...s.sure]));
  const words = [...new Set([...said, ...lead])].filter(
    (w) => !unnamed(w, vocabulary),
  );
  if (words.length === 0) return {};
  if (words.some((w) => !vocabulary.has(w))) return {};
  const denial = all.filter(
    ({ statement }) =>
      statement.negated && words.every((w) => statement.maybe.includes(w)),
  );
  if (denial.length > 0) {
    const sure = denial.filter(
      ({ statement }) =>
        statement.denies && words.every((w) => statement.sure.includes(w)),
    );
    return sure.length > 0
      ? { supportedBy: [...new Set(sure.map((s) => s.index))], score: 1 }
      : {};
  }
  const covering = aboutMost(words, words.length, byWord).find(
    ({ statement }) =>
      statement.holds &&
      !statement.negated &&
      words.every((w) => statement.sure.includes(w)),
  );
  return covering
    ? { contradicted: { sourceSentence: covering.statement.text } }
    : {};
}

module.exports = { compareStatements, indexOf, aboutMost, unnamed };

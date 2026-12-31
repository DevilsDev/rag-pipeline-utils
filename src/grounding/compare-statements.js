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
const { sourceText, root } = require('./claim-words');
const { SOURCE } = require('./gap-sentence');
const { readable } = require('./layouts');
const {
  readStatements,
  comparable,
  plain,
  wordsOf,
  clashes,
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
  const index = {
    read,
    all,
    byValue,
    byWord,
    durations,
    vocabulary,
    names: namesOf(list),
  };
  indexed.set(list, index);
  return index;
}

// "the Basic tariff", "in the Beta trial". Not "Moore helped"
const NAMED = new RegExp(
  `(?<=[\\p{Ll}\\d,;:]\\s)(\\p{Lu}[\\p{L}\\d]+)\\s+((?:${[
    'polic(?:y|ie)|plan|tariff|contract|package|scheme|subscription|membership',
    'account|card|ticket|fare|pass|licen[cs]e|edition|version|model|option|tier',
    'level|class|categor(?:y|ie)|group|zone|region|district|area|branch|office',
    'store|shop|campus|site|building|wing|hall|room|suite|ward|pool|route|line',
    'trail|trial|study|arm|cohort|course|programme|program|fund|loan|visa|team',
  ].join('|')})(?:e?s)?)\\b`,
  'gu',
);

/** The names that stand before one noun: "tariff" of "Basic" and "Flex". */
function namesOf(sources) {
  const names = new Map();
  for (const source of sources) {
    for (const [, name, noun] of sourceText(source).matchAll(NAMED)) {
      const kind = root(noun);
      if (GENERIC.has(kind)) continue;
      const word = root(name.toLowerCase());
      if (!names.has(word)) names.set(word, new Set());
      names.get(word).add(kind);
    }
  }
  return names;
}

/**
 * The statement that gives a claim's amount for another thing of the same
 * kind: "The Basic tariff has a monthly charge of 10 euros", when only the
 * Flex tariff has. Null unless all statements with the amount do.
 */
function rival(words, giving, { names }) {
  if (giving.length === 0) return null;
  const others = giving.every(({ statement: { sure, maybe } }) => {
    // "tier 1" for "tier 2"
    if (
      clashes(
        words.filter((w) => !maybe.includes(w)),
        sure.filter((w) => !words.includes(w)),
      )
    ) {
      return true;
    }
    return words.some(
      (word) =>
        names.has(word) &&
        !maybe.includes(word) &&
        sure.some(
          (w) =>
            w !== word &&
            !words.includes(w) &&
            names.has(w) &&
            [...names.get(w)].some((kind) => names.get(word).has(kind)),
        ),
    );
  });
  return others ? giving[0] : null;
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
// "20 cents" is another amount than "1 euro"
const HUNDREDTHS = { cent: ['euro', 'dollar'], pence: ['pound'] };
const smaller = (a, b) => (HUNDREDTHS[a.unit] || []).includes(b.unit);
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
  if (smaller(a, b)) return Number(a.value) !== Number(b.value) * 100;
  if (smaller(b, a)) return Number(b.value) !== Number(a.value) * 100;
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

// "Nova 8 Max" is not "Nova 8" (statements.js writes "maxvariant")
const isVariant = (word) => word.endsWith('variant');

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
  const index = indexOf(sources);
  if (index.all.length === 0) return none;
  if (amounts.length === 0) {
    return {
      ...none,
      ...(denies
        ? compareDenial(text, read, index)
        : compareGrant(text, read, index)),
    };
  }
  // A long list of amounts isn't told apart
  if (amounts.length > MAX_AMOUNTS) return none;

  const { byValue, byWord, durations, vocabulary } = index;
  let confirmed = true;
  let possible = true;
  const used = [];
  for (const { amount: stated, sure, maybe } of amounts) {
    const words = specific(sure).filter((word) => vocabulary.has(word));
    // "Fires rose from 412 to 455": a number of fires
    const counted =
      stated.unit === null && !stated.of
        ? (byValue.get(stated.value) || []).find(
            ({ statement: { amount: a } }) =>
              a.counted && words.includes(root(a.unit)),
          )
        : undefined;
    const amount = counted
      ? { ...stated, of: counted.statement.amount.unit, stated: true }
      : stated;
    const given = [
      ...(byValue.get(amount.value) || []).filter((s) =>
        same(s.statement.amount, amount),
      ),
      ...durations.filter(
        (s) =>
          s.statement.amount.unit !== amount.unit &&
          sameTime(s.statement.amount, amount),
      ),
    ];
    // An amount of the "Nova 8 Max" isn't one of the "Nova 8", when the
    // sources have both
    const another = ({ statement }) =>
      statement.sure.some((w) => isVariant(w) && !maybe.includes(w));
    const giving =
      given.some(another) &&
      aboutMost(words, words.length, byWord).some(
        (s) => words.every((w) => s.statement.sure.includes(w)) && !another(s),
      )
        ? given.filter((s) => !another(s))
        : given;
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
    const fewer = (common, may = []) =>
      held.every(
        (own) =>
          own.length <
            words.filter((w) => common.includes(w) || may.includes(w)).length &&
          own.every((w) => common.includes(w) || may.includes(w)),
      );
    const other =
      about.find(({ statement }) => {
        if (!statement.amount || !differs(statement.amount, amount)) {
          return false;
        }
        if (another({ statement })) return false;
        const common = words.filter((w) => statement.sure.includes(w));
        return (
          // No source gives the amount: only a statement on all of it
          common.length >= (giving.length > 0 ? most : words.length) &&
          fewer(common, statement.maybe)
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
    const mistaken =
      other ||
      shorterName(text, words, maybe, amount, holding, index, sources) ||
      rival(words, giving, index) ||
      byKind(words, sure, amount, giving, byWord);
    if (mistaken) {
      return {
        ...none,
        misplaced: {
          value: amount.value,
          unit: amount.unit,
          sourceSentence: mistaken.statement.text,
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

// "Business Basic", "VK-20": a name, and what can make it a longer one
const NAME =
  /(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]*(?:[ -](?:\p{Lu}|\d)[\p{L}\p{N}]*)*/gu;

/** The sources as statements.js reads them, with their titles. */
const namedTexts = (sources) =>
  (sources || []).map((source) =>
    [...titlesOf(source), readable(sourceText(source))].join('\n'),
  );

/** The words that follow one of a text's names in the sources' names. */
function longerBy(claim, sources) {
  const longer = new Set();
  const texts = namedTexts(sources);
  for (const [whole] of claim.matchAll(NAME)) {
    const name = whole.replace(/^(?:The|An?|For|In|On|With|Our|Your)[ ]/, '');
    if (name.length < 3) continue;
    const start = new RegExp(
      `(?<![\\p{L}\\p{N}])${name}[ _-](\\p{Lu}[\\p{L}\\p{N}]*)`,
      'gu',
    );
    for (const text of texts) {
      for (const [, next] of text.matchAll(start)) {
        for (const word of wordsOf(plain(next))) longer.add(word);
        longer.add(`${next.toLowerCase()}variant`);
      }
    }
  }
  return longer;
}

/**
 * The statement on the thing itself, when the claim's amount is only given
 * for things whose longer names start with its name: "Business Basic Plus"
 * for "Business Basic".
 */
function shorterName(claim, words, maybe, amount, holding, index, sources) {
  if (holding.length === 0) return undefined;
  const others = aboutMost(words, words.length, index.byWord).filter(
    ({ statement }) =>
      statement.amount &&
      differs(statement.amount, amount) &&
      words.every((w) => statement.sure.includes(w)),
  );
  if (others.length === 0) return undefined;
  const longer = longerBy(claim, sources);
  const isLonger = ({ statement }) =>
    statement.sure.some((w) => longer.has(w) && !maybe.includes(w));
  return holding.every(isLonger) ? others.find((s) => !isLonger(s)) : undefined;
}

// General words that can still tell two amounts of one thing apart: "the
// rate for Class I", beside its surcharge
const TELLING = new Set(
  'rate limit price charge refund value grant amount cost cap guide source'
    .split(' ')
    .map(root),
);

/** The statement on the same thing and kind of amount as a claim's. */
function byKind(words, sure, amount, giving, byWord) {
  const kinds = [...sure].filter((w) => TELLING.has(w));
  if (kinds.length === 0 || giving.length === 0) return undefined;
  const told = giving.every(
    ({ statement }) =>
      kinds.some((k) => !statement.maybe.includes(k)) &&
      specific(statement.sure).some((w) => !sure.includes(w)),
  );
  if (!told) return undefined;
  return aboutMost(words, words.length, byWord).find(
    ({ statement }) =>
      statement.amount &&
      differs(statement.amount, amount) &&
      [...words, ...kinds].every((w) => statement.sure.includes(w)) &&
      specific(statement.own).every((w) => sure.includes(w)),
  );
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
  const all = [...new Set(wordsOf(plain(text)))];
  const score = Math.max(
    computeSupportScore(tokenize(text), new Set(tokenize(read.join(' ')))),
    // "Class II" is one word there
    all.length > 0 ? all.filter((w) => held.has(w)).length / all.length : 0,
  );
  return score >= MIN_SUPPORT ? { supportedBy, score } : null;
}

// What says that something is covered, allowed, given or advised
const GRANTS = [
  /\b(?:cover|includ|insur|reimburs)\w*/i,
  /\b(?:allow|permit)\w*/i,
  /\b(?:available|provided|offered)\b/i,
  /\brecommend\w*/i,
];

/** A claim that something is covered, against what the sources rule out. */
function compareGrant(text, read, { all, byWord, vocabulary }) {
  if (NEGATION.test(plain(text)) || /\?\s*$/.test(text)) return {};
  const grant = GRANTS.find((pattern) => pattern.test(text));
  if (!grant) return {};
  const words = specific([
    ...wordsOf(plain(text)),
    ...read.flatMap((s) => [...s.sure]),
  ]);
  const said = [...new Set(words)].filter((w) => !unnamed(w, vocabulary));
  if (said.length === 0) return {};
  // The title of the only document is what every statement is about
  const everywhere = (word) =>
    all.every(({ statement }) => statement.sure.includes(word));
  const denial = aboutMost(said, 1, byWord).find(({ statement }) => {
    const about = specific(statement.sure).filter(
      (w) => !unnamed(w, vocabulary),
    );
    return (
      statement.denies &&
      (statement.cell || grant.test(statement.text)) &&
      about.length > 0 &&
      about.some((w) => said.includes(w)) &&
      // "Not allowed without approval" allows it with approval
      !/\b(?:without|unless|until|except|only|whereas)\b/i.test(
        statement.text,
      ) &&
      about.every(
        (w) =>
          said.includes(w) || (everywhere(w) && !statement.own.includes(w)),
      )
    );
  });
  if (!denial) return {};
  const granted = all.some(
    ({ statement }) =>
      !statement.negated &&
      (statement.holds || grant.test(statement.text)) &&
      said.every((w) => !vocabulary.has(w) || statement.sure.includes(w)),
  );
  return granted
    ? {}
    : { contradicted: { sourceSentence: denial.statement.text } };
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
  // "Not recommended for children", for a drug with a dose for children
  if (words.length > 2 && words.includes('recommend')) {
    const named = words.filter((w) => w !== 'recommend');
    const about = aboutMost(named, named.length, byWord)
      .map((s) => s.statement)
      .filter((s) => s.cell && named.every((w) => s.sure.includes(w)));
    if (about.length > 0 && about.every((s) => s.amount && !s.negated)) {
      return { contradicted: { sourceSentence: about[0].text } };
    }
  }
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

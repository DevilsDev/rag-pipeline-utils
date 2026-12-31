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
  splitSentences,
  STOPWORDS,
  computeSupportScore,
  tokenize,
} = require('../evaluate/scoring');
const { sourceText, root } = require('./claim-words');
const { SOURCE, saysGap } = require('./gap-sentence');
const { otherDetail } = require('./other-detail');
const { readable } = require('./layouts');
const {
  readStatements,
  withPeriods,
  withRows,
  comparable,
  isConcentration,
  plain,
  wordsOf,
  clashes,
  GENERIC,
  NEGATION,
  DENIAL,
} = require('./statements');
const { whenOf, isOtherTime, isThen, withDayColumns } = require('./when');
const {
  siblingCell,
  withoutTitleDay,
  numbersInTitles,
} = require('./sibling-tables');
const { withNumberedColumns } = require('./numbered-columns');
const { swappedCode } = require('./swapped-code');
const { otherRowsCode } = require('./listed-codes');
const { exactCell, flat, numbersInGroups, saysMinus } = require('./exact-rows');
const { cellSaid, saysHeader } = require('./cell-kinds');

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

// The words for columns named after a time (periodOf in statements.js)
const PERIODS = 'hourno dayno nightno weekno monthno quarterno yearno'.split(
  ' ',
);

const HOW_OFTEN =
  /^[\s*•_-]*(?:how\s+often|frequency|times|intake|schedule|taken)\b[^:]{0,30}:/i;
/**
 * Whether a number of times goes with the amount before it: "250 mg three
 * times a day", also in the next cell of a row. Not "costs 3 euros and runs
 * four times a day".
 */
function isTaken(dose, times) {
  const [a, b] = [dose.statement, times.statement];
  if (dose.index !== times.index) return false;
  if (a.cell || b.cell) {
    return Boolean(a.cell && b.cell) && a.own.join() === b.own.join();
  }
  if (a.text !== b.text) {
    // "Single dose: 30 mg", and "How often: three times daily" under it
    const [above, over] = [a, b].map((s) =>
      s.sure.filter((w) => !s.own.includes(w)).join(),
    );
    return above !== '' && above === over && HOW_OFTEN.test(b.text);
  }
  // "3,000 mg" is written "3000" in an amount
  const text = plain(a.text).replace(/(\d),(?=\d{3}\b)/g, '$1');
  const from = text.search(new RegExp(`(?<![\\d.])${a.amount.value}(?![\\d])`));
  const to = text.indexOf('timesper', Math.max(from, 0));
  return (
    from >= 0 &&
    to > 0 &&
    !/;|\b(?:and|but|while)\b/i.test(text.slice(from, to))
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
  // "5 mg twice a day" is 10 mg a day
  const totals = [];
  const doses = new Map();
  let before = null;
  all.forEach((item) => {
    const { amount: times, sure } = item.statement;
    const dose = before;
    if (times) before = item;
    if (!times || !/^timesper/.test(times.unit || '') || !dose) return;
    const { amount } = dose.statement;
    const total = amount && Number(amount.value) * Number(times.value);
    if (
      Number(times.value) > 1 &&
      total > 0 &&
      sure.length > 0 &&
      isTaken(dose, item)
    ) {
      doses.set(dose.statement, times.unit.slice('timesper'.length));
      totals.push({
        ...item,
        per: times.unit.slice('timesper'.length),
        statement: {
          ...dose.statement,
          amount: { ...amount, value: String(+total.toFixed(4)) },
        },
      });
    }
  });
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
    totals,
    doses,
    periods: PERIODS.filter((word) =>
      (byWord.get(word) || []).some(({ statement: s }) => s.cell || s.period),
    ),
    rows: [...new Set(all.flatMap(({ statement: s }) => s.rows || []))],
    names: namesOf(list),
    // The cells of rows named by a date or a time
    dated: all.filter(({ statement: s }) => s.when && s.amount),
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

// "the Standard policy" in a claim; "Premium policy" in a heading
const TIERS =
  '(polic(?:y|ies)|plans?|tariffs?|packages?|subscriptions?|memberships?|tiers?|editions?)';
const CLAIMED_TIER = new RegExp(
  `\\b[Tt]he\\s+(\\p{Lu}[\\p{L}\\d]+)\\s+${TIERS}\\b`,
  'gu',
);
const STATED_TIER = new RegExp(
  `(?<![\\p{L}\\p{N}-])(\\p{Lu}[\\p{L}\\d]+)\\s+${TIERS}\\b`,
  'gu',
);
// "The Company policy" is no other policy than "Travel policy"
const NOT_A_TIER = new Set(
  (
    'the a an our your this that these those their its my his her each every any no all ' +
    'company corporate group staff employee insurance current new old same general ' +
    'official internal standing whole entire'
  ).split(' '),
);
/**
 * The statement that gives a claim's amount for a policy, plan or tariff,
 * when the claim ties it to one that no source names: "The Standard policy
 * has a storm limit of 3,000 euros", under the heading "Premium policy".
 */
function unknownTier(text, giving, sources) {
  const claimed = [...text.matchAll(CLAIMED_TIER)].filter(
    ([, name]) => !NOT_A_TIER.has(name.toLowerCase()),
  );
  if (claimed.length === 0 || giving.length === 0) return null;
  const texts = namedTexts(sources);
  const known = new Set(texts.flatMap((t) => tokenize(t).map(root)));
  const strange = claimed.filter(
    ([, name]) => !known.has(root(name.toLowerCase())),
  );
  if (strange.length === 0) return null;
  const kinds = new Set(strange.map(([, , noun]) => root(noun)));
  const stated = new Set(
    texts.flatMap((t) =>
      [...t.matchAll(STATED_TIER)]
        .filter(
          ([, name, noun]) =>
            kinds.has(root(noun)) && !NOT_A_TIER.has(name.toLowerCase()),
        )
        .map(([, name]) => root(name.toLowerCase())),
    ),
  );
  return giving.every(({ statement }) =>
    statement.maybe.some((w) => stated.has(w)),
  )
    ? giving[0]
    : null;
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

/**
 * A text without the sentences that only say what the sources lack: "There
 * is nothing about weekend delivery." isn't what the next one is about.
 */
function withoutGaps(text) {
  const gaps = splitSentences(text).filter(
    (s) => saysGap(s) && !/[;:–—]|\b(?:but|though|although|only)\b/i.test(s),
  );
  return gaps.reduce((rest, gap) => rest.replace(gap, ''), text);
}

/** The statements of a claim, read after the text that leads up to it. */
function claimStatements(claim, before) {
  const alone = readStatements(claim);
  if (!before) return alone;
  if (!alone.some((s) => s.amount !== null || s.denies)) return alone;
  const whole = readStatements(`${withoutGaps(before)}${claim}`).slice(
    -alone.length,
  );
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
  if (a.unit === null && a.of) {
    return (a.of === b.unit || isConcentration(b.unit)) && a.value !== b.value;
  }
  if (b.unit === null && b.of) {
    return (b.of === a.unit || isConcentration(a.unit)) && a.value !== b.value;
  }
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

/** Whether two amounts can stand in one column. */
const alike = (a, b) =>
  a.unit === b.unit || (a.unit in HOURS && b.unit in HOURS);

const specific = (words) => [...words].filter((word) => !GENERIC.has(word));

// What a name is a name of: a "Standard" column is "the Standard policy"
const KINDS = new Set(
  (
    'policy plan tariff contract package scheme insurance warranty option ' +
    'customer employee staff member rule case period per ' +
    'membership subscription tier'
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

// "They only cover grants, such as …": the kind of thing the documents are
// about, which their rules needn't repeat
const ABOUT_SOURCES = new RegExp(
  `^\\W*(?:they|these|those|it|${SOURCE})\\s+(?:(?:only|mainly|mostly|just)\\s+)?(?:(?:cover|describe|discuss|address|explain|list)(?:e?s)?|(?:deal|deals)\\s+(?:only\\s+)?with|talks?\\s+(?:only\\s+)?about|focus(?:es)?\\s+(?:only\\s+)?on|(?:are|is)\\s+(?:only\\s+|mainly\\s+)?about)\\s+`,
  'i',
);
const KIND_OF_THING =
  /^([^,;:()\d]{2,60}?)(?:(,?\s+(?:such\s+as|for\s+example|for\s+instance|e\.g\.|like|namely)[,:]?\s)|\s*(\()|[,;:]\s+(?:and\s+|where\s+)?|\s+(?=(?:for|on|of|with|in|under)\s))/i;

/**
 * What a sentence says after the kind of thing it says the documents cover,
 * and whether the rest is an example of that kind. Null for other sentences.
 */
function afterKind(claim) {
  const lead = ABOUT_SOURCES.exec(claim);
  if (!lead) return null;
  const said = claim.slice(lead[0].length);
  const kind = KIND_OF_THING.exec(said);
  if (!kind) return null;
  const rest = said.slice(kind[0].length);
  return {
    // "They cover travel (meals up to 30 euros) and remote work."
    rest: kind[3] ? rest.replace(/\).*$/su, '') : rest,
    example: Boolean(kind[2]),
  };
}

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
 * @returns {{misplaced: {value: string, unit: string, sourceSentence: string}|null, contradicted: {sourceSentence: string}|null, confirmed: boolean, possible: boolean, supportedBy: number[]|null, score?: number, dropsCondition?: boolean}}
 *   `confirmed`: the sources state every amount for all that the claim ties
 *   it to. `possible`: they may, by words that a sentence leaves open.
 *   `dropsCondition`: it leaves out a condition that comes with an amount
 */
function compareStatements(claim, sources, options) {
  const each = forEach(claim);
  for (const one of each) {
    const { misplaced } = compareClaim(one, sources, options);
    if (misplaced) return { ...NOTHING_SAID, misplaced };
  }
  const whole = compareClaim(claim, sources, options);
  if (whole.misplaced || whole.contradicted) return whole;
  // "Entry is free on Mondays" can have the right amount and another day
  if (whole.confirmed && !/\bfree\b/i.test(claim)) return whole;
  const said =
    whole.supportedBy && !whole.confirmed ? null : otherDetail(claim, sources);
  if (said) {
    return { ...NOTHING_SAID, contradicted: { sourceSentence: said } };
  }
  if (whole.confirmed) return whole;
  const about = afterKind(String(claim || ''));
  if (!about) return whole;
  const rest = compareClaim(about.rest, sources, options);
  return rest.misplaced || (about.example && rest.confirmed) ? rest : whole;
}

// "The Tarif Go Plus and the Tarif Go Max both cost 12 euros."
const BOTH_FIRST =
  /^\W*(?:both\s+)?((?:the|a|an)\s+)?([^,;:.()]{2,50}?)\s+and\s+(?:(?:the|a|an)\s+)?([^,;:.()]{2,50}?)\s+(?:both\s+|each\s+)((?:costs?|has|have|is|are|get|gets|takes?|weighs?|lasts?|offers?|includes?|allows?|pays?|needs?|runs?|holds?|seats?|covers?)\b[^;]*)$/i;
/** A claim about two things that share an amount, once for each. */
function forEach(claim) {
  const match = BOTH_FIRST.exec(String(claim || ''));
  if (!match || !/\d/.test(match[4]) || /\brespectively\b/i.test(claim)) {
    return [];
  }
  const [, article = '', first, second, rest] = match;
  return [first, second].map((name) => `${article}${name} ${rest}`);
}

// Other ways to say that something isn't covered
const REWORDED = [
  // "Roaming falls outside the Go tariff"
  [
    /^(.*?)\s+(?:falls?|is|are|lies?)\s+outside\s+(?:of\s+)?(?:the\s+(?:scope|cover(?:age)?)\s+of\s+)?(.*)$/i,
    '$1 is not covered by $2',
  ],
  // "Go leaves out roaming", "Go customers have to do without roaming"
  [
    /^(.*?)\s+(?:leaves?\s+out|lacks?|omits?|(?:(?:have|has|must)\s+(?:to\s+)?)?(?:do|does|go|goes)\s+without|(?:is|are)\s+without|misses\s+out\s+on|miss\s+out\s+on)\s+(.*)$/i,
    '$1 does not include $2',
  ],
  // "Roaming is not something the Go tariff includes"
  [
    /^(.*?)\s+(?:is|are)(?:\s+not|n['’]t)\s+(?:something|anything|one\s+of\s+the\s+things)\s+(?:that\s+)?(.*?)\s+(?:covers?|includes?|offers?|provides?|pays?\s+for)\b(.*)$/i,
    '$1 is not included in $2$3',
  ],
  // "The Go tariff doesn't come with roaming", "…does not apply to cooks"
  [
    /\b(does\s+not|do\s+not|doesn['’]t|don['’]t)\s+(?:come\s+with|extend\s+to)\s+/i,
    '$1 include ',
  ],
  [
    /^([^,]*?)\s+(?:does\s+not|do\s+not|doesn['’]t|don['’]t)\s+(?:apply|extend)\s+(?:to|for|in|with|under)\s+/i,
    '$1 is not available for ',
  ],
  // "Gold policyholders"
  [
    /\b(\p{Lu}[\p{L}\d]*)\s+(?:policy[\s-]?holders|subscribers|users|clients|buyers)\b/gu,
    '$1 customers',
  ],
];
// "$30 billion in constant 2004 dollars": the 2004 is no amount
const MONEY_OF_YEAR =
  /\b(in\s+|(?:constant|current|real|nominal)\s+)(?:19|20)\d\d\s+((?:US\s+)?(?:dollars?|euros?|pounds?))\b/gi;
// "In thousands of US dollars, exports were 396": 396 dollars, as the table
// counts them
const IN_THOUSANDS =
  /\s*\(in\s+(?:thousand|million|billion)s?\s+of\s+(?:US\s+)?(dollars|euros|pounds)\)|^in\s+(?:thousand|million|billion)s?\s+of\s+(?:US\s+)?(dollars|euros|pounds),\s*/i;
const SIGNS = { dollars: '$', euros: '€', pounds: '£' };
function withMoney(claim) {
  const match = IN_THOUSANDS.exec(claim);
  const rest = match && claim.replace(match[0], '');
  if (!match || (rest.match(/\d[\d,.]*/g) || []).length !== 1) return claim;
  const sign = SIGNS[(match[1] || match[2]).toLowerCase()];
  return rest.replace(/(?<![$€£])\d/, (digit) => `${sign}${digit}`);
}
function saidPlainly(claim) {
  if (/\d/.test(claim)) {
    return withMoney(claim.replace(MONEY_OF_YEAR, '$1$2'));
  }
  const plainly = REWORDED.reduce(
    (text, [pattern, words]) => text.replace(pattern, words),
    claim,
  );
  return DENIAL.test(plainly) ? plainly : claim;
}

const NOTHING_SAID = {
  misplaced: null,
  contradicted: null,
  confirmed: false,
  possible: false,
  supportedBy: null,
};

/**
 * The amounts of a claim, without the numbers in the title of a table that it
 * names, and with "27-28" as one amount where a table has that.
 */
function ownAmounts(text, read, { all, byValue }) {
  const amounts = read.filter((s) => s.amount !== null);
  if (amounts.length < 2) return amounts;
  const named = [...numbersInTitles(text, all), ...numbersInGroups(text, all)];
  const own = amounts.filter(
    ({ amount }) => !named.includes(flat(amount.value).trim()),
  );
  const [, low, high] =
    /(\d+(?:\.\d+)?) to (\d+(?:\.\d+)?)/.exec(plain(text)) || [];
  const range = `${low} to ${high}`;
  if (low === undefined || !byValue.has(range)) {
    return own.length > 0 ? own : amounts;
  }
  const last = own.find(({ amount }) => amount.value === high);
  return own.flatMap((s) => {
    if (s.amount.value === high) return [];
    if (s.amount.value !== low) return [s];
    const ends = (w) => w === `#${low}` || w === `#${high}`;
    return [
      {
        ...s,
        amount: { ...(last || s).amount, value: range },
        sure: s.sure.filter((w) => !ends(w)),
        maybe: s.maybe.filter((w) => !ends(w)),
      },
    ];
  });
}

/**
 * The cell at the time that a claim names, when its amount was measured at
 * another. `then` are all cells of that time.
 */
function atOtherTime(when, then, words, giving) {
  if (giving.length === 0) return undefined;
  const held = ({ statement: s }) =>
    words.filter((w) => s.sure.includes(w)).length;
  const isOther = ({ statement: s }) => s.when && isOtherTime(when, s.when);
  const inColumn = (cells) =>
    then.find((s) =>
      cells.some((g) => g.statement.header === s.statement.header),
    );
  if (giving.every(isOther)) return inColumn(giving) || then[0];
  // 11.8 of calcium in July, and of sulfate at the time of the claim
  const most = Math.max(...giving.map(held));
  const closest = giving.filter((s) => held(s) === most);
  return closest.every(isOther)
    ? inColumn(closest.filter((s) => most > 0 && s.statement.header))
    : undefined;
}

/**
 * The sentence that gives an amount of a claim, with all its words, for
 * another day than the claim: "On June 30, it insured 1,240 banks", when it
 * did on March 31. Only when no other statement gives that amount.
 */
function onOtherDay(text, amounts, { byValue, vocabulary }) {
  const day = amounts.filter(({ amount }) => amount.unit === 'dated');
  const rest = amounts.filter(({ amount }) => amount.unit !== 'dated');
  if (day.length !== 1 || rest.length !== 1) return undefined;
  const when = whenOf(text);
  if (!when || when.dates.length !== 1) return undefined;
  const [{ amount, sure }] = rest;
  const giving = byValue.get(amount.value) || [];
  const words = specific(sure).filter((word) => vocabulary.has(word));
  if (giving.length === 0 || words.length < 2) return undefined;
  const isOther = ({ statement: s }) => {
    if (s.cell || !same(s.amount, amount)) return false;
    const there = whenOf(s.text);
    return (
      there !== null &&
      there.dates.length === 1 &&
      isOtherTime({ dates: when.dates, times: [] }, there) &&
      words.every((w) => s.sure.includes(w))
    );
  };
  return giving.every(isOther) ? giving[0] : undefined;
}

/** compareStatements for a claim as it is written. */
function compareClaim(
  claim,
  sources,
  { before, answerText, conditionCheck = true } = {},
) {
  const none = NOTHING_SAID;
  const index = indexOf(sources);
  let text = saidPlainly(withoutMarkers(String(claim || '')));
  text = withDayColumns(withoutTitleDay(text, index.all), index.all);
  text = withNumberedColumns(text, index.all);
  // The rows of "August 14 at 0830": its numbers are no amounts there
  const when = index.dated.length > 0 ? whenOf(text) : null;
  const then = when
    ? index.dated.filter(({ statement }) => isThen(when, statement.when))
    : [];
  if (then.length > 0 && /\d/.test(when.rest)) text = when.rest;
  const denies = DENIAL.test(text);
  const read = claimStatements(
    withRows(withPeriods(text, index.periods), index.rows),
    before,
  );
  const amounts = ownAmounts(text, read, index);
  if (index.all.length === 0) return none;
  const swap = denies
    ? null
    : swappedCode(text, sources) || otherRowsCode(claim, sources);
  if (swap) {
    return {
      ...none,
      misplaced: {
        value: swap.code,
        unit: null,
        sourceSentence: swap.sentence,
      },
    };
  }
  if (amounts.length === 0) {
    return {
      ...none,
      ...(denies
        ? compareDenial(text, read, index)
        : compareGrant(text, read, index)),
    };
  }
  const otherDay = denies ? undefined : onOtherDay(text, amounts, index);
  if (otherDay) {
    const { amount } = amounts.find((a) => a.amount.unit !== 'dated');
    return {
      ...none,
      misplaced: {
        value: amount.value,
        unit: amount.unit,
        sourceSentence: otherDay.statement.text,
      },
    };
  }
  // A long list of amounts isn't told apart
  if (amounts.length > MAX_AMOUNTS) return none;

  const { byValue, byWord, durations, vocabulary } = index;
  // "10 mg a day in total", not "10 mg once a day"
  const inTotal = /\b(?:in\s+total|altogether|in\s+all)\b/i.test(text);
  const often = amounts.some((s) => /^timesper/.test(s.amount.unit || ''));
  const isPer = (per) =>
    new RegExp(
      `\\b(?:a|per|each|every)\\s+${per}\\b|\\b${ADVERB[per] || per}\\b`,
      'i',
    ).test(text);
  const totalsPer =
    often && !inTotal ? [] : index.totals.filter(({ per }) => isPer(per));
  // "250 mg a day", when 250 mg is one of the day's three doses
  const oneOf = (s) =>
    !often &&
    index.doses.has(s.statement) &&
    amounts.filter((a) => a.amount.unit === s.statement.amount.unit).length ===
      1 &&
    isPer(index.doses.get(s.statement)) &&
    !/\b(?:each\s+time|at\s+a\s+time|(?:per|each|single)\s+(?:dose|time))\b/i.test(
      text,
    );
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
      ...totalsPer.filter((s) => same(s.statement.amount, amount)),
    ];
    // "-55" isn't the 55 of another row
    const signed = given.filter((s) => s.statement.minus);
    const minus = signed.length > 0 && saysMinus(text, amount);
    if (minus) given.splice(0, given.length, ...signed);
    // An amount of the "Nova 8 Max" isn't one of the "Nova 8", when the
    // sources have both
    const another = ({ statement }) =>
      statement.sure.some((w) => isVariant(w) && !maybe.includes(w));
    const dose = given.find(
      (s) =>
        oneOf(s) &&
        words.length > 0 &&
        words.every((w) => s.statement.sure.includes(w) || DAILY.has(w)),
    );
    if (
      dose &&
      !given.some(
        (s) => !oneOf(s) && words.every((w) => s.statement.maybe.includes(w)),
      )
    ) {
      return {
        ...none,
        misplaced: {
          value: amount.value,
          unit: amount.unit,
          sourceSentence: dose.statement.text,
        },
      };
    }
    const giving =
      given.some(another) &&
      aboutMost(words, words.length, byWord).some(
        (s) => words.every((w) => s.statement.sure.includes(w)) && !another(s),
      )
        ? given.filter((s) => !another(s))
        : given;
    const holding =
      words.length >
      (amount.unit === null && !giving.some((g) => then.includes(g)) ? 1 : 0)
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
    const swapped =
      (then.length > 0 && atOtherTime(when, then, words, giving)) ||
      exactCell(text, words, amount, giving, index.all, differs) ||
      siblingCell(text, words, giving, index.all, differs) ||
      (words.length > 0 &&
        (otherCode(words, amount, giving, byWord) ||
          unknownTier(text, giving, sources)));
    if (swapped) {
      return {
        ...none,
        misplaced: {
          value: amount.value,
          unit: amount.unit,
          sourceSentence: swapped.statement.text,
        },
      };
    }
    if (words.length === 0) continue;
    if (
      amount.unit === null &&
      (words.length < 2 || !(amount.stated || minus))
    ) {
      continue;
    }
    // "On March 31, it insured 1,240 banks", for "It insured 1,240 banks on
    // 31 March"
    if (
      amount.unit === 'dated' &&
      giving.some(({ statement: { cell, text: said } }) => {
        if (cell) return false;
        const there = wordsOf(plain(said));
        return (
          words.every((w) => there.includes(w)) &&
          amounts.every(({ amount: a }) =>
            (byValue.get(a.value) || []).some((s) => s.statement.text === said),
          )
        );
      })
    ) {
      continue;
    }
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
    // "Hiring one for two weeks costs $210": what it says is said of $210
    const alone = amounts.every(
      (a) => a.amount === stated || !alike(a.amount, stated),
    );
    // "3,337" in the column of the claim's "1,174 metric tons", also in
    // another part of the table
    const columnsOf = (s) => s.across.map((c) => c.header).join('|');
    const inColumn = ({ statement: s }) =>
      s.cell &&
      s.amount.unit === null &&
      !s.amount.of &&
      s.amount.value !== amount.value &&
      giving.length > 0 &&
      giving.every(
        ({ statement: g }) =>
          g.cell &&
          g.header === s.header &&
          g.amount.unit === null &&
          (g.place === s.place || columnsOf(g) === columnsOf(s)),
      );
    const other =
      about.find(({ statement }) => {
        const given = statement.amount;
        // "Guest visits: 8", and "1 guest visit"
        const counts =
          given &&
          given.counted &&
          amount.unit === null &&
          words.includes(root(amount.of || '')) &&
          words.includes(root(given.unit)) &&
          statement.sure.includes(root(amount.of)) &&
          given.value !== amount.value;
        if (
          !given ||
          !(counts || differs(given, amount) || inColumn({ statement }))
        ) {
          return false;
        }
        if (another({ statement })) return false;
        const common = words.filter((w) => statement.sure.includes(w));
        return (
          // No source gives the amount: only a statement on all of it
          common.length >= (giving.length > 0 ? most : words.length) &&
          fewer(common, statement.maybe) &&
          // "The Student plan costs €19, plus the joining fee"
          !(
            alone &&
            statement.across &&
            giving.some((s) => saysHeader(text, s.statement, statement))
          )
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
      longerName(text, words, amount, holding, giving, about) ||
      shorterName(text, words, maybe, amount, given, index, sources) ||
      rival(words, giving, index) ||
      (alone && anotherKind(text, words, amount, giving)) ||
      (amounts.length === 1 &&
        (outdone(text, words, amount, holding, index, sources) ||
          otherColumn(words, giving, about))) ||
      shorterColumn(words, amount, holding, about) ||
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

// "The phone number of Repairs" is about Repairs
const CODE_LABELS = new Set(
  'phone telephone number code order policy account customer contract line fax mobile call reference id'
    .split(' ')
    .map(root),
);
/**
 * The entry on what a claim names, when its number is a code ("555-0187")
 * that the sources give for other things only: "Call Repairs on 555-0187",
 * the number of Billing.
 */
function otherCode(words, amount, giving, byWord) {
  if (!/\d{3}/.test(amount.value) || !/\d-\d/.test(amount.value)) {
    return undefined;
  }
  if (giving.length === 0) return undefined;
  const names = ({ statement }) =>
    specific(statement.sure).filter((w) => !CODE_LABELS.has(w));
  if (giving.some((s) => names(s).every((w) => words.includes(w)))) {
    return undefined;
  }
  return aboutMost(words, 1, byWord).find(
    (s) =>
      s.statement.amount &&
      /\d-\d/.test(s.statement.amount.value) &&
      s.statement.amount.value !== amount.value &&
      names(s).length > 0 &&
      names(s).every((w) => words.includes(w)),
  );
}

/**
 * The cell a claim is about, when its amount stands in another one with
 * another unit: "The weight of the HX-200 is 42 dB", which is its sound
 * level.
 */
function otherColumn(words, giving, about) {
  if (
    giving.length === 0 ||
    !giving.every(
      ({ statement }) =>
        statement.cell && words.some((w) => !statement.maybe.includes(w)),
    )
  ) {
    return undefined;
  }
  // Rows of one file can come as sources of their own, each with the header
  const sameTable = (a, b) =>
    a.index === b.index ||
    a.statement.title.join() === b.statement.title.join();
  return about.find(
    ({ statement, index }) =>
      statement.cell &&
      statement.amount &&
      giving.some((s) => sameTable(s, { statement, index })) &&
      words.every((w) => statement.sure.includes(w)),
  );
}

/**
 * The cell a claim is about by what it says, when its amount is another
 * column's: "Theft is covered up to 50 euros", with a limit of 500 and an
 * excess of 50; "A bike costs 40 euros", which is the deposit.
 */
function anotherKind(text, words, amount, giving) {
  // The entries on what the claim names, but for the column
  // or, in a table on its side, for the row
  const named = giving.map(({ statement: { sure, title = [] } }) => {
    const held = words.filter((w) => sure.includes(w));
    const inTitle = held.filter((w) => title.includes(w)).length;
    return Math.max(inTitle, held.length - inTitle);
  });
  const most = Math.max(0, ...named);
  if (most === 0) return undefined;
  const from = giving.filter((_, i) => named[i] === most);
  if (!from.every((s) => s.statement.cell)) return undefined;
  return cellSaid(text, from, amount, differs);
}

/**
 * The cell of the column that a claim names in full, when its amount stands
 * in one with a longer name: "The sound level is 35 dB", which is the "Night
 * sound level".
 */
function shorterColumn(words, amount, holding, about) {
  const longer = ({ statement }) =>
    statement.cell && specific(statement.title).some((w) => !words.includes(w));
  if (holding.length === 0 || !holding.every(longer)) return undefined;
  return about.find(
    ({ statement, index }) =>
      statement.cell &&
      statement.amount &&
      differs(statement.amount, amount) &&
      words.every((w) => statement.sure.includes(w)) &&
      specific(statement.title).length > 0 &&
      specific(statement.title).every((w) => words.includes(w)) &&
      holding.every(
        (s) =>
          s.index === index &&
          s.statement.own.join() === statement.own.join() &&
          statement.title.every((w) => s.statement.title.includes(w)),
      ),
  );
}

/** The sources as statements.js reads them, with their titles. */
const namedTexts = (sources) =>
  (sources || []).map((source) =>
    [...titlesOf(source), readable(sourceText(source))].join('\n'),
  );

// "The total daily dose": how a total is named
const DAILY = new Set(
  'total daily weekly monthly overall dose amount'.split(' ').map(root),
);
const TAKE = root('take');
const ADVERB = { day: 'daily', week: 'weekly', month: 'monthly' };

// "the most expensive", but not "the second highest" or "one of the longest"
const SUPERLATIVE =
  /(?<!\b(?:second|third|among|of|next)(?:\s+the|\s+our)?[\s-]+)\b(?:(most\s+expensive|dearest|priciest|costliest|highest|largest|biggest|greatest|longest|heaviest|tallest)|(cheapest|least\s+expensive|lowest|smallest|shortest|lightest))\b/i;

/**
 * The amount that shows another thing is the most or the least: "The city
 * bike is the most expensive for a day, at 18 euros", when the same column
 * says 45 euros for the e-bike. Only between cells of a column, entries of
 * a list, entries with the same label under other headings, and sentences
 * built alike.
 */
function outdone(text, words, amount, holding, index, sources) {
  const { all: peers, vocabulary } = index;
  const extreme = SUPERLATIVE.exec(text);
  if (!extreme || amount.unit === null || NEGATION.test(plain(text))) {
    return undefined;
  }
  // All the claim names, also away from the amount: "The Birk is 18 km, which
  // makes it the longest of the Northern routes"
  const named = specific(wordsOf(plain(text)));
  const said = named.filter((w) => vocabulary.has(w));
  // A heading that names the group, but that no statement took up
  const unread = named.filter((w) => !vocabulary.has(w));
  if (
    unread.length > 0 &&
    namedTexts(sources).some((source) => {
      const written = new Set(wordsOf(plain(source)));
      return unread.some((w) => written.has(w));
    })
  ) {
    return undefined;
  }
  const more = extreme[1] ? 1 : -1;
  const inherited = (s) => s.sure.filter((w) => !s.own.includes(w));
  const sameWords = (a, b) =>
    a.every((w) => b.includes(w)) && b.every((w) => a.includes(w));
  let better;
  for (const { statement } of holding) {
    const { own, sure, cell, text: sentence } = statement;
    // A "Highest" column: "The highest temperature in Oslo was 29 °C."
    if (wordsOf(extreme[0]).some((w) => sure.includes(w))) return undefined;
    const others = peers.filter(
      ({ statement: s }) =>
        s.amount &&
        s.amount.unit === amount.unit &&
        Boolean(s.cell) === Boolean(cell) &&
        !words.every((w) => s.sure.includes(w)),
    );
    const above = inherited(statement);
    // "Rental" under "Kayak" and under "Canoe"
    const byHeading = others.filter(
      ({ statement: s }) => !cell && above.length > 0 && sameWords(s.own, own),
    );
    let alike = byHeading;
    if (byHeading.length === 0) {
      alike = others.filter(({ statement: s }) =>
        cell || above.length > 0
          ? // Not a name that ends in the header: "Two-room flat" under "Flat"
            above.every((w) => s.sure.includes(w)) &&
            inherited(s).every((w) => sure.includes(w))
          : s.text === sentence ||
            (s.sure.length === sure.length &&
              s.sure.some((w) => sure.includes(w))),
      );
    }
    // "The city bike" is compared with the other bikes, if there are any
    const shared = ({ statement: s }) =>
      said.filter((w) => s.sure.includes(w)).length;
    const closest = Math.max(0, ...alike.map(shared));
    better = alike.find(
      (s) =>
        shared(s) === closest &&
        (Number(s.statement.amount.value) - Number(amount.value)) * more > 0,
    );
    if (!better) return undefined;
  }
  return better;
}

/** The words that follow one of a text's names in the sources' names. */
function longerBy(claim, sources) {
  const longer = new Set();
  const texts = namedTexts(sources);
  for (const [whole] of claim.matchAll(NAME)) {
    const name = whole.replace(/^(?:The|An?|For|In|On|With|Our|Your)[ ]/, '');
    if (name.length < 3 || STOPWORDS.has(name.toLowerCase())) continue;
    const start = new RegExp(
      `(?<![\\p{L}\\p{N}])${name}[ _-](\\p{Lu}[\\p{L}\\p{N}]*)`,
      'gu',
    );
    for (const text of texts) {
      for (const [, next] of text.matchAll(start)) {
        for (const word of wordsOf(plain(next))) longer.add(word);
        longer.add(`${next.toLowerCase()}variant`);
        // "Route 7 Night costs…"
        longer.add(`${next.toLowerCase()}no`);
        longer.add(root(`${next.toLowerCase()}name`));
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
function shorterName(claim, words, maybe, amount, given, index, sources) {
  const holding = given.filter((s) =>
    words.every((w) => s.statement.sure.includes(w)),
  );
  if (holding.length === 0) return undefined;
  const text = flat(claim);
  const rowIn = (s) =>
    s.code || (s.cell && /\p{L}{3}/u.test(s.label) ? flat(s.label) : null);
  const others = aboutMost(words, words.length, index.byWord).filter(
    ({ statement }) =>
      statement.amount &&
      differs(statement.amount, amount) &&
      words.every((w) => statement.sure.includes(w)) &&
      // Not the claim's own cell, counted in thousands, nor the row of "AHU#1"
      // for a claim that names "AHU#2"
      !holding.some(
        ({ statement: own }) =>
          (own.cell && own.text === statement.text) ||
          // Nor another reading of "AHU#2"
          (rowIn(own) &&
            text.includes(rowIn(own)) &&
            (rowIn(own) === rowIn(statement) ||
              !(rowIn(statement) && text.includes(rowIn(statement))))),
      ),
  );
  if (others.length === 0) return undefined;
  const longer = longerBy(claim, sources);
  // "Vela Plus 2" too, when "Vela Plus" is one
  const makesLonger = (w) =>
    longer.has(w) ||
    (/no\d+$/.test(w) && [...longer].some((l) => w.startsWith(l)));
  const isLonger = ({ statement }) =>
    statement.sure.some((w) => makesLonger(w) && !maybe.includes(w));
  // "The Route 9 and the Route 9 Night both cost…" is on both
  const alsoShort = ({ statement: { sure } }) =>
    words.some((w) => !longer.has(w) && sure.includes(`${w}twice`));
  return holding.every(isLonger)
    ? others.find((s) => !isLonger(s) || alsoShort(s))
    : undefined;
}

/**
 * The statement on the thing itself, when the claim's amount is only given
 * for the thing with a shorter name: "Route 7" for "Route 7 Night".
 */
function longerName(claim, words, amount, holding, giving, about) {
  if (holding.length > 0 || giving.length === 0) return undefined;
  const names = [...claim.matchAll(NAME)].map(([name]) => wordsOf(plain(name)));
  const shorter = giving.every(({ statement: { sure } }) =>
    words.every(
      (word) =>
        sure.includes(word) ||
        names.some((n) => n.includes(word) && n.some((w) => sure.includes(w))),
    ),
  );
  if (!shorter) return undefined;
  return about.find(
    ({ statement }) =>
      statement.amount &&
      differs(statement.amount, amount) &&
      words.every((w) => statement.sure.includes(w)),
  );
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
    (w) => !used.some((u) => u.amount.unit === w || (u.per && DAILY.has(w))),
  );
  const sourceSentences = used.map((u) => u.statement.text);
  if (sourceSentences.some((s) => boundsClash(text, s))) return null;
  if (
    conditionCheck &&
    !checkConditionConsistency(text, sourceSentences.join(' '), answerText)
      .consistent
  ) {
    return { supportedBy: null, dropsCondition: true };
  }
  const supportedBy = [...new Set(used.map((u) => u.index))];
  if (said.every((w) => held.has(w) || unnamed(w, vocabulary))) {
    return { supportedBy, score: 1 };
  }
  // Other words count as they do against a whole source
  const read = used.map(
    (u) => `${u.statement.sure.join(' ')} ${u.statement.text}`,
  );
  const all = [...new Set(wordsOf(plain(text)))].filter(
    (w) => !used.some((u) => u.per && (DAILY.has(w) || w === TAKE)),
  );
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

// Words of the denial, not of what is denied: "aren't eligible for", "isn't
// part of", "comes without", "offers no protection against"
const DENYING = new Set(
  (
    'eligible part protection protect come claim rule company right option use ' +
    'given against without trip something anything outside scope entitlement benefit'
  )
    .split(' ')
    .map(root),
);

/** A claim that something isn't covered, against what the sources cover. */
function compareDenial(text, read, { all, byWord, vocabulary }) {
  const said = [...new Set(specific(wordsOf(plain(text))))];
  // The heading or policy the answer named before
  const lead = specific(read.flatMap((s) => [...s.sure]));
  const words = [...new Set([...said, ...lead])].filter(
    (w) => !unnamed(w, vocabulary) && (vocabulary.has(w) || !DENYING.has(w)),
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
  const covering = aboutMost(words, words.length, byWord).filter(
    ({ statement }) =>
      statement.holds &&
      !statement.negated &&
      words.every((w) => statement.sure.includes(w)),
  );
  // "Care leave: none" is not about paid leave, when that is "5 days"
  const claimed = new Set(wordsOf(plain(text)));
  // …nor "roaming: none" for the Max tariff about the Go tariff
  const telling = wordsOf(plain(text.replace(DENIAL, ' '))).filter(
    (w) => GENERIC.has(w) && vocabulary.has(w),
  );
  const fits = ({ statement }) =>
    2 * telling.filter((w) => statement.sure.includes(w)).length +
    (statement.own.every((w) => claimed.has(w) || lead.includes(w)) ? 1 : 0);
  const best = (list) => Math.max(-1, ...list.map(fits));
  if (denial.length > 0 && best(denial) >= best(covering)) {
    const sure = denial.filter(
      ({ statement }) =>
        statement.denies && words.every((w) => statement.sure.includes(w)),
    );
    return sure.length > 0
      ? { supportedBy: [...new Set(sure.map((s) => s.index))], score: 1 }
      : {};
  }
  const found = covering.find((s) => fits(s) === best(covering));
  return found
    ? { contradicted: { sourceSentence: found.statement.text } }
    : {};
}

module.exports = { compareStatements, indexOf, aboutMost, unnamed };

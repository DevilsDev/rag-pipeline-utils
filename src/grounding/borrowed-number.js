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
const { compareStatements } = require('./compare-statements');
const { stem, root, subjectOf, sourceText } = require('./claim-words');

const NUMBER_WORD =
  '(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)';
const UNIT =
  '(?:days?|nights?|weeks?|months?|years?|hours?|minutes?|euros?|eur|dollars?|usd|pounds?|percent|km|kilomet(?:er|re)s?|kg|kilograms?)';

// A number, then its unit, with at most one word between ("ten working
// days"). Not inside a longer number or word.
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{N}.,])(\\d+(?:[.,]\\d+)*(?:\\s+(?:thousand|million|billion))?|${NUMBER_WORD}(?:[\\s-]+(?:and\\s+)?${NUMBER_WORD})*)[\\s-]+(?:(?!per\\b|a\\b|an\\b|and\\b|or\\b|to\\b)\\p{L}+(?:-\\p{L}+)?[\\s-]+)?(${UNIT})\\b(?!/)`,
  'giu',
);

const CURRENCY = { $: 'dollars', '€': 'euros', '£': 'pounds' };
const UNIT_NAMES = {
  eur: 'euro',
  usd: 'dollar',
  kilometer: 'km',
  kilometre: 'km',
  kilogram: 'kg',
};

/** The amounts a text states, each once: `{ value: "250", unit: "euro" }`. */
function amounts(text) {
  const spelled = String(text)
    .replace(
      /([$€£])\s?(\d+(?:[.,]\d+)*(?:\s+(?:thousand|million|billion)\b)?)/gi,
      (_, sign, number) => `${number} ${CURRENCY[sign]}`,
    )
    .replace(/(\d)\s?%/g, '$1 percent');
  const found = new Map();
  for (const [, number, word] of spelled.matchAll(AMOUNT)) {
    const { values } = extractNumbers(number);
    const name = stem(word.toLowerCase());
    const unit = UNIT_NAMES[name] || name;
    if (values.length === 1) {
      found.set(`${values[0]} ${unit}`, { value: values[0], unit });
    }
  }
  return [...found.values()];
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
  const seen = new Set(found.map((a) => a.value));
  for (const [, number, word] of String(text).matchAll(COUNT)) {
    const { values } = extractNumbers(number);
    const lower = word.toLowerCase();
    if (values.length !== 1 || STOPWORDS.has(lower) || lower === 'per')
      continue;
    if (seen.has(values[0])) continue;
    seen.add(values[0]);
    found.push({ value: values[0], unit: stem(lower), counted: true });
  }
  return found;
}

// Verbs a second clause leaves out
const PREDICATES = new Set(
  (
    'last cost pay paid take receive get limited reimbursed allowed covered ' +
    'borrow claim earn have run open valid due spend drive use weigh'
  )
    .split(' ')
    .map(root),
);
// A longer list of amounts is read as one
const MAX_PARTS = 50;
const AFTER_AUXILIARY =
  /\b(?:is|are|was|were|be|may|can|must)\s+(?:\p{L}+ly\s+)?(\p{L}+)/iu;
const FIRST_NUMBER = new RegExp(`[$€£]?\\d|\\b${NUMBER_WORD}\\b`, 'iu');

// Where a sentence breaks into statements that can each hold a number
const CLAUSE_BREAK =
  /(?<!\d),|,(?!\d{3}\b)|[;:–—]|\s-\s|\b(?:and|or|but|(?<!\b(?:the|a|an)\s)plus|while|whereas)\b/i;

// A number at the end of a clause, without its unit
const BARE_NUMBER = new RegExp(
  `\\b(?:most|least|to|for|only|than|over|under|get|gets)\\s+(\\d+(?:[.,]\\d+)*|${NUMBER_WORD}(?:[\\s-]+${NUMBER_WORD})*)\\s*[.!]?\\s*$`,
  'iu',
);
// A short phrase before the first comma
const OPENER = /^\s*(?:[^\s,;:()]+\s+){0,4}[^\s,;:()]+,/;
const HAS_VERB = /\b(?:is|are|was|were|be|costs?|has|have|gets?|receives?)\b/i;

/**
 * The statements of a sentence that hold an amount, each with its amounts
 * and what it is about. One with no subject of its own ("(up to ten days per
 * year)") is about what stands before it. `previous` is what the statement
 * before it is about. `known` says whether the sources have a word: "home
 * working, capped at ten days" is about home working when they never say
 * "capped".
 */
function statements(text, known) {
  const found = [];
  const read = (part, before) => {
    let subject = before;
    let previous = [];
    let unit = null;
    const clauses = part.split(CLAUSE_BREAK);
    // "In Switzerland, hotels cost up to 140 euros"
    if (
      clauses.length > 1 &&
      OPENER.test(part) &&
      counts(clauses[0]).length === 0
    ) {
      clauses.splice(0, 2, `${clauses[0]} ${clauses[1]}`);
    }
    for (const clause of clauses) {
      const own = counts(clause);
      // "…six nights a month, and doctors at most four": four nights
      const bare = own.length === 0 && unit && clause.match(BARE_NUMBER);
      if (bare) {
        const { values } = extractNumbers(bare[1]);
        if (values.length === 1) own.push({ ...unit, value: values[0] });
      }
      unit = own[own.length - 1] || unit;
      const units = new Set(own.map((a) => a.unit));
      const words = subjectOf(clause).filter((w) => known(root(w)));
      if (words.some((w) => !units.has(w))) {
        previous = subject === before ? [] : subject;
        subject = words;
      }
      if (own.length > 0) {
        // "meals are paid up to 30 euros" names its subject; "takes 2 weeks"
        // leaves it to the statement before
        const named = HAS_VERB.test(clause);
        found.push({ amounts: own, subject, previous: named ? [] : previous });
      }
    }
  };
  read(text.replace(/\([^()]*\)/g, ' , '), []);
  for (const { 1: inside, index } of text.matchAll(/\(([^()]*)\)/g)) {
    const before = text.slice(Math.max(0, index - 200), index);
    const head = subjectOf(before.split(/[(),;]/).pop());
    // "taxis (up to 40 euros per trip)" is about taxis, not only trips
    const weak =
      subjectOf(inside.slice(0, inside.search(FIRST_NUMBER))).length === 0 &&
      subjectOf(inside).length < 2;
    read(weak ? `${head.join(' ')} ${inside}` : inside, head);
  }
  return found;
}

/**
 * The amounts of a source sentence, each with the words that are about it:
 * "Hotels are limited to 140 euros in Germany and 190 euros in Switzerland"
 * gives 140 euros (hotel, limit, Germany) and 190 euros (hotel, limit,
 * Switzerland). A clause that opens with its amount takes the words before
 * the last one; words in clauses without an amount belong to every amount.
 * Null when the sentence has one amount, or the amounts can't be told apart.
 */
function readUnits(sentence) {
  // "…and 30 hours with it on" leaves out what "it" is
  if (
    /\brespectively\b|\b(?:with|for|of|in|on) (?:it|them|this|that)\b/i.test(
      sentence,
    )
  ) {
    return null;
  }
  const parts = [];
  const shared = [];
  let lead = [];
  let verbs = PREDICATES;
  const all = String(sentence)
    .split(/[()]/)
    .flatMap((p) => p.split(CLAUSE_BREAK));
  for (const clause of all) {
    const own = counts(clause);
    const words = tokenize(clause).map(root);
    if (own.length === 0) {
      shared.push(...words);
      continue;
    }
    const at = clause.search(FIRST_NUMBER);
    const front = subjectOf(clause.slice(0, at)).map(root);
    if (front.length > 0) {
      if (parts.length === 0) {
        // "Paper is collected every two weeks, glass every four": the verb
        // is the word after "is", or the last before the amount
        const after = clause.slice(0, at).match(AFTER_AUXILIARY);
        verbs = new Set([
          ...PREDICATES,
          ...(after ? [root(after[1].toLowerCase())] : []),
          ...(front.length > 2 ? front.slice(-1) : []),
        ]);
      }
      // "The early shift lasts eight hours and the night shift seven": the
      // night shift lasts seven
      // and "…session lasts 45 minutes and costs 60 euros" is about the
      // session twice
      lead = front.every((w) => verbs.has(w))
        ? [...front, ...lead.filter((w) => !verbs.has(w))]
        : [...front, ...lead.filter((w) => verbs.has(w))];
    }
    // "sixteen weeks, and secondary caregivers four weeks of paid leave":
    // what follows "of" can be what every amount is of
    const of = clause.slice(at).match(/\bof\b(.*)$/i);
    if (of) shared.push(...tokenize(of[1]).map(root));
    parts.push({ amounts: own, words: [...words, ...lead] });
  }
  if (parts.length < 2 || parts.length > MAX_PARTS) return null;
  return parts.map((part) => ({
    amounts: part.amounts,
    // The words it surely has, and those it may share
    roots: new Set(part.words),
    context: new Set([...part.words, ...shared]),
  }));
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
  let section = {};
  const sentences = splitSentences(text).map((sentence) => {
    const roots = tokenize(sentence).map(root);
    if (HEADING.test(sentence)) {
      heading = roots;
      section = {};
    }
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
      section,
      units: readUnits(sentence),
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
 * @param {Object} [options]
 * @param {string} [options.before] - The answer's text before the claim,
 *   which can hold the heading or the policy it is about
 * @returns {{value: string, unit: string, sourceSentence: string}|null}
 */
function borrowedNumber(claim, sources, options) {
  const { misplaced, possible } = compareStatements(claim, sources, options);
  if (misplaced) return misplaced;
  return possible ? null : borrowedByWords(claim, sources);
}

/**
 * What the sources say about one sentence of an answer, beyond the words and
 * numbers it shares with them.
 *
 * @param {string} claim
 * @param {Array<string|Object>} sources
 * @param {{before?: string, answerText?: string|Object, conditionCheck?: boolean}} [options]
 * @returns {{rejected: 'number'|'denial'|null, supportedBy: number[]|null, score?: number}}
 *   `rejected`: its amount belongs to something else, or it says something
 *   isn't covered that is. `supportedBy`: see compareStatements
 */
function checkPlacement(claim, sources, options) {
  const compared = compareStatements(claim, sources, options);
  const { misplaced, contradicted, possible, supportedBy, score } = compared;
  if (contradicted) return { rejected: 'denial', supportedBy: null };
  if (misplaced || (!possible && borrowedByWords(claim, sources))) {
    return { rejected: 'number', supportedBy: null };
  }
  return { rejected: null, supportedBy, score };
}

// How much of the answer before a sentence is read with it
const MAX_LEAD = 800;

/**
 * For each sentence of an answer, the text before it, which can hold the
 * heading or the policy it is about ("It covers…", "- Theft: 500 euros").
 * @param {string} answer
 * @param {string[]} sentences - splitSentences(answer)
 * @returns {string[]}
 */
function leadUps(answer, sentences) {
  let at = 0;
  return sentences.map((sentence) => {
    const start = answer.indexOf(sentence, at);
    if (start < 0) return '';
    at = start + sentence.length;
    const from = Math.max(0, start - MAX_LEAD);
    // From a line's start, so that a cut line isn't read as a heading
    const line = from === 0 ? 0 : answer.indexOf('\n', from) + 1;
    return from > 0 && (line === 0 || line > start)
      ? ''
      : answer.slice(line, start);
  });
}

/** borrowedNumber by the words of whole sentences and their parts. */
function borrowedByWords(claim, sources) {
  const text = withoutMarkers(String(claim || ''));
  if (counts(text).length === 0) return null;
  const sentences = (sources || []).flatMap(sentencesOf);
  const parts = statements(text, (word) =>
    sentences.some((s) => s.roots.has(word)),
  );
  const whole = borrowedInClaim(text, sentences);
  if (whole) return whole;
  // A long list repeats itself, so each statement is read once
  const read = new Set();
  for (const part of parts) {
    const key = JSON.stringify(part);
    if (read.has(key)) continue;
    read.add(key);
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
    'discuss handbook document source policy guide rule set out say state ' +
    'give list deal explain'
  )
    .split(' ')
    .map(root),
);

// Share of a statement's words a source sentence must have to be about it
const MOSTLY = 2 / 3;

const HOURS = {
  minute: 1 / 60,
  hour: 1,
  day: 24,
  week: 168,
  month: 730,
  year: 8760,
};

/** Whether an amount is another answer to the same "how much?". */
function differs(a, b) {
  if (a.unit === b.unit) return a.value !== b.value;
  if (a.counted || b.counted) return false;
  if (a.value === b.value) return true;
  if (!(a.unit in HOURS && b.unit in HOURS)) return false;
  // "30 days" is "one month", near enough
  const [x, y] = [a.value * HOURS[a.unit], b.value * HOURS[b.unit]];
  // Only neighbouring units: days and months seldom answer the same question
  const order = Object.keys(HOURS);
  if (Math.abs(order.indexOf(a.unit) - order.indexOf(b.unit)) > 1) return false;
  return Math.abs(x - y) > 0.05 * Math.max(x, y);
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
  if (words.length === 0) return null;
  const shared = (held) => words.filter((w) => held.has(w));
  // "…costs $60 and takes 2 weeks": one word says little of what takes 2
  // weeks, so a sentence on the previous statement's subject counts too
  const earlier = words.length === 1 ? previous.map(root) : [];
  for (const amount of stated) {
    const stating = sentences.flatMap((s) => statedIn(s, amount));
    for (const s of sentences) {
      if (!s.counts.some((a) => differs(a, amount))) continue;
      // Each amount of the sentence on its own, when they can be told apart
      const parts = s.units || [{ ...s, amounts: s.counts }];
      const other = parts.some((part) => {
        if (s.units ? holds(part.amounts, amount) : states(s, amount)) {
          return false;
        }
        if (!part.amounts.some((a) => differs(a, amount))) return false;
        const common = shared(part.roots);
        return (
          common.length > 0 &&
          common.length >= words.length * MOSTLY &&
          stating.every((held) => {
            const own = shared(held.roots);
            // A heading doesn't make "Phones are replaced…" about laptops
            // when the same section has a sentence on laptops
            const also =
              own.length > 0 && held.section === s.section
                ? own
                : shared(held.context);
            return (
              also.length < common.length &&
              also.every((w) => common.includes(w)) &&
              !earlier.some((w) => held.context.has(w) && !part.roots.has(w))
            );
          })
        );
      });
      if (other) {
        return {
          value: amount.value,
          unit: amount.unit,
          sourceSentence: s.text,
        };
      }
    }
  }
  return null;
}

/** Whether a list of amounts has this one, in the same unit. */
function holds(list, { value, unit }) {
  return list.some((a) => a.value === value && a.unit === unit);
}

/** Whether a source sentence gives an amount, in its unit or without one. */
function states(sentence, amount) {
  if (!sentence.numbers.has(amount.value)) return false;
  const same = sentence.counts.filter((a) => a.value === amount.value);
  return same.length > 0 && !amount.counted && !same.some((a) => a.counted)
    ? same.some((a) => a.unit === amount.unit)
    : sentence.numbers.has(amount.value);
}

/** What gives an amount in a source sentence: a part of it, or all of it. */
function statedIn(sentence, amount) {
  if (!states(sentence, amount)) return [];
  const parts = (sentence.units || []).filter((part) =>
    holds(part.amounts, amount),
  );
  return parts.length > 0
    ? parts.map((part) => ({ ...part, section: null }))
    : [sentence];
}

module.exports = { borrowedNumber, checkPlacement, leadUps, amounts };

'use strict';

/**
 * A claim that repeats a sentence of the sources with another detail: "Water
 * is billed yearly" against "Heating is billed yearly, water monthly." The
 * sentence must hold every other word of the claim, and give a detail of the
 * same kind (a day, a name, a place after the same preposition) where the
 * claim has its own. A claim in other words is left to the word check.
 */

const { tokenize, extractNumbers } = require('../evaluate/scoring');
const { clausesIn, wordsOf, form } = require('./asked-answer');
const { saysGap } = require('./gap-sentence');

const list = (text) => text.split(' ');
const group = (...lists) =>
  new Map(lists.flatMap((words, i) => list(words).map((w) => [w, i])));

const DAYS = group(
  'monday mondays',
  'tuesday tuesdays',
  'wednesday wednesdays',
  'thursday thursdays',
  'friday fridays',
  'saturday saturdays',
  'sunday sundays',
);
const MONTHS = group(
  ...list(
    'january february march april june july august september october november december',
  ),
);
const SEASONS = group(
  'spring',
  'summer summers',
  'autumn fall',
  'winter winters',
);
const PARTS = group(
  'morning mornings',
  'afternoon afternoons',
  'evening evenings',
  'night nights',
  'noon',
  'midnight',
);
const SIDES = group(
  'north northern',
  'south southern',
  'east eastern',
  'west western',
);
const COLOURS = group(
  ...list('red green blue yellow orange purple white black grey brown pink'),
);
const WORD_KINDS = [DAYS, MONTHS, SEASONS, PARTS, SIDES, COLOURS];

// Words that say the opposite of each other
const OPPOSITES = [
  ['left', 'right'],
  ['upper', 'lower'],
  ['older', 'newer'],
  ['full', 'empty'],
  ['opened', 'unopened'],
  ['always', 'never'],
  ['first', 'last'],
  ['excluded', 'included'],
  [
    'rose risen grew grown increased climbed gained',
    'fell fallen dropped slipped decreased declined shrank lost',
  ],
].map((pair) => pair.map(list));
// …and those that do before the same word: "with flash", "without flash"
const OPPOSITE_BEFORE = [
  ['with', 'without'],
  ['before', 'after'],
  ['over', 'under'],
  ['above', 'below'],
];

const UNIT = '(hour|day|week|month|quarter|year)';
const ORDINAL = new RegExp(
  `\\b(first|second|third|fourth|last)\\s+${UNIT}\\b`,
  'gi',
);
const OFTEN = [
  [new RegExp(`\\bevery\\s+(?:other|second)\\s+${UNIT}\\b`, 'gi'), 2],
  [new RegExp(`\\bevery\\s+(?:two|2)\\s+${UNIT}s\\b`, 'gi'), 2],
  [new RegExp(`\\bevery\\s+(?:three|3)\\s+${UNIT}s\\b`, 'gi'), 3],
  [new RegExp(`\\btwice\\s+(?:an?|per|each|every)\\s+${UNIT}\\b`, 'gi'), 0.5],
  [
    new RegExp(
      `\\b(?:each|every|once\\s+(?:an?|per|every))\\s+${UNIT}\\b`,
      'gi',
    ),
    1,
  ],
  [/\b(dai|week|month|quarter|year)ly\b/gi, 1],
  [/\b(annual)ly\b/gi, 1],
];
const TIMES = /\b(once|twice|three\s+times)\b(?!\s+(?:an?|per|each|every)\b)/gi;
// "from Monday to Thursday" holds other days than those it names
const RANGE =
  /\b(?:from|between)\b.*\b(?:to|until|till|and|through)\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\s*(?:to|until|through|[-–])\s*\p{L}+day\b|\b(?:weekdays?|daily|every\s+day|all\s+year|except|apart\s+from|other\s+than|unless)\b/iu;
const NEGATED =
  /\b(?:not|no|never|none|nobody|nothing|without|cannot|only|except|neither|nor|unlike)\b|n['’]t\b/i;
// What a sentence says of each, a claim can say of one
const EVERYONE =
  /^\W*(?:\S+\s+){0,3}?(?:both|all|each|every|any|either|everyone|anyone)\b/i;
const POINTS_BACK =
  /^\W*(?:it|its|they|their|he|she|his|her|this|that|these|those|there|here|both|such|you|your|we|our|i)\b/i;
const TITLES = /^(?:Dr|Mr|Mrs|Ms|Prof|Professor|Sir|St|The|A|An)$/;
const PREPOSITIONS =
  /\b(in|at|on|from|by|with|to|under|near)\s+((?:(?:the|a|an|its|their|our)\s+)?)([\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*)?)/giu;
const VERB =
  /^(?:is|are|was|were|has|have|had|can|may|must|will|should|does|did|\p{Ll}{2,}(?:s|ed)|led|built|ran|took|made|won|wrote|sold|paid|held|met)$/u;
const COMMON =
  /(?:s|ment|tion|sion|ing|ness|ity|ance|ence|one|body|staff|people|children|men|women)$/i;

/** The proper names in a text, each as its words. */
function namesIn(text, isName) {
  const names = [];
  let run = [];
  // "U.S." is "US"
  const joined = text.replace(/\b(?:\p{Lu}\.){2,}/gu, (m) =>
    m.replace(/\./g, ''),
  );
  const tokens = [
    ...joined.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*|[^\s\p{L}\p{N}]/gu),
  ].map(([t]) => t.replace(/['’]s?$/, ''));
  const close = (next) => {
    if (run.length > 0) {
      const opens = run[0].at === 0;
      const words = run.map((r) => r.word).filter((w) => !TITLES.test(w));
      const titled =
        words.length < run.length && !/^(?:The|An?)$/.test(run[0].word);
      if (
        words.length > 0 &&
        (!opens || titled || words.length > 1 || isName(words[0], next))
      ) {
        names.push(words.map((w) => form(w.toLowerCase())));
      }
    }
    run = [];
  };
  tokens.forEach((word, at) => {
    if (
      /^\p{Lu}[\p{L}\p{N}'’-]*$/u.test(word) &&
      !(word.toLowerCase() === 'i')
    ) {
      run.push({ word, at: at === 0 ? 0 : 1 });
      // "The Friday concert", "In June"
      const lower = word.toLowerCase();
      if (WORD_KINDS.some((kind) => kind.has(lower))) run.pop();
    } else if (!(word === '.' && run.length > 0)) close(word);
  });
  close('');
  return names;
}

/**
 * The details of a text by kind: `{ kind, value, words }`, with the words
 * that stand for it.
 */
function detailsOf(text, isName) {
  const found = [];
  const lower = tokenize(text);
  WORD_KINDS.forEach((kind, i) => {
    for (const word of lower) {
      // "The march took…"
      if (!kind.has(word)) continue;
      if (
        kind === MONTHS &&
        !new RegExp(`\\b${word[0].toUpperCase()}${word.slice(1)}\\b`).test(text)
      )
        continue;
      found.push({
        kind: `word${i}`,
        value: String(kind.get(word)),
        words: [form(word)],
      });
    }
  });
  OPPOSITES.forEach((pair, i) => {
    pair.forEach((words, side) => {
      for (const word of lower) {
        if (words.includes(word)) {
          found.push({
            kind: `opposite${i}`,
            value: String(side),
            words: [form(word)],
          });
        }
      }
    });
  });
  OPPOSITE_BEFORE.forEach((pair, i) => {
    pair.forEach((word, side) => {
      if (!lower.includes(word)) return;
      for (const [, next] of text.matchAll(
        new RegExp(`\\b${word}\\s+(?:the\\s+|an?\\s+)?([\\p{L}\\d]+)`, 'giu'),
      )) {
        found.push({
          kind: `before${i} ${form(next.toLowerCase())}`,
          value: String(side),
          words: [form(word)],
        });
      }
    });
  });
  // "All antibiotics", for "Some antibiotics"
  for (const [, much, next] of text.matchAll(
    /\b(all|every|some|most|many|few)\s+(\p{L}+)/giu,
  )) {
    found.push({
      kind: `quantity ${form(next.toLowerCase())}`,
      value: /^(?:all|every)$/i.test(much) ? 'all' : 'some',
      words: [form(much.toLowerCase())],
    });
  }
  // "each Friday" is every week, "every second Friday" every other week
  for (const [, other, day] of text.matchAll(
    /\b(?:each|every)\s+(second\s+|other\s+)?(\p{L}+day)\b/giu,
  )) {
    if (DAYS.has(day.toLowerCase())) {
      found.push({ kind: 'often', value: `${other ? 2 : 1} week`, words: [] });
    }
  }
  let rest = text;
  for (const [pattern, times] of OFTEN) {
    rest = rest.replace(pattern, (whole, unit) => {
      const name = unit
        .toLowerCase()
        .replace('dai', 'day')
        .replace('annual', 'year');
      found.push({
        kind: 'often',
        value: `${times} ${name}`,
        words: wordsOf(whole),
      });
      return ' ';
    });
  }
  for (const [whole] of rest.matchAll(ORDINAL)) {
    found.push({
      kind: 'ordinal',
      value: whole.toLowerCase().replace(/\s+/g, ' '),
      words: wordsOf(whole),
    });
  }
  for (const [whole] of rest.matchAll(TIMES)) {
    found.push({
      kind: 'times',
      value: whole.toLowerCase(),
      words: wordsOf(whole),
    });
  }
  for (const words of namesIn(text, isName)) {
    found.push({ kind: 'name', value: words.join(' '), words });
  }
  return found;
}

/** The places and means of a text: "at the depot", "by the company". */
const phrasesOf = (text) =>
  [...text.matchAll(PREPOSITIONS)].map(([, prep, , noun]) => ({
    prep: prep.toLowerCase(),
    words: wordsOf(noun),
  }));

/** The clauses that hold all these words. */
function unitsWith(words, byWord) {
  const lists = words.map((w) => byWord.get(w) || []);
  const shortest = lists.reduce((a, b) => (b.length < a.length ? b : a));
  return shortest.filter((u) => words.every((w) => u.words.has(w)));
}

/** What stands before the first verb. */
function subjectOf(text) {
  const tokens = text.match(/[\p{L}\p{N}'’-]+/gu) || [];
  const at = tokens.findIndex((t, i) => i > 0 && VERB.test(t));
  return at > 0 && at <= 4 && !/^\W*\S+\s+\d*:/.test(text)
    ? wordsOf(tokens.slice(0, at).join(' '))
    : [];
}

const readOnce = new WeakMap();
/** The clauses of the sources, with those that leave out their verb. */
function unitsOf(sources) {
  const cached = readOnce.get(sources);
  if (cached) return cached;
  const texts = [];
  const clauses = sources.flatMap((source) => clausesIn(source));
  for (const { sentence } of clauses) texts.push(sentence);
  const whole = [...new Set(texts)];
  const vocabulary = new Set(whole.flatMap(wordsOf));
  // "Marta" at the start of a sentence is a name when it is one elsewhere, or
  // when it is never written small
  const middle = new Set();
  const small = new Set();
  for (const text of whole) {
    for (const [word] of text.matchAll(
      /(?<=[\p{L}\p{N},;]\s)\p{Lu}[\p{L}\p{N}-]+/gu,
    )) {
      middle.add(word);
    }
    for (const [word] of text.matchAll(
      /(?<![\p{L}\p{N}-])\p{Ll}[\p{L}\p{N}-]+/gu,
    )) {
      small.add(word);
    }
  }
  const isName = (word, next) =>
    middle.has(word) ||
    (!small.has(word.toLowerCase()) &&
      word.length > 2 &&
      VERB.test(next) &&
      !COMMON.test(word));
  const units = [];
  const seen = new Set();
  for (const clause of clauses) {
    if (!seen.has(clause.sentence)) {
      seen.add(clause.sentence);
      units.push(...gappedUnits(clause.sentence, isName));
    }
    units.push({
      text: clause.text,
      sentence: clause.sentence,
      own: clause.own,
      words: clause.words,
      // Read only when a claim is compared with this clause
      get details() {
        this.read ??= detailsOf(clause.text, isName);
        return this.read;
      },
      get phrases() {
        return phrasesOf(clause.text);
      },
      get subject() {
        return subjectOf(clause.text);
      },
    });
  }
  const byWord = new Map();
  for (const unit of units) {
    // A long sentence puts several facts together
    if (!unit.gapped && unit.own.size > MAX_SOURCE_WORDS) continue;
    for (const word of unit.words) {
      const held = byWord.get(word);
      if (held) held.push(unit);
      else byWord.set(word, [unit]);
    }
  }
  const read = {
    units,
    byWord,
    vocabulary,
    isName,
    sentences: whole.map((text) => new Set(wordsOf(text))),
  };
  readOnce.set(sources, read);
  return read;
}

const MAX_WORDS = 9;
const MAX_SOURCE_WORDS = 14;
const SPLIT =
  /\s*[,;]\s*(?:(?:and|but|while|whereas)\s+)?|\s+(?:and|but|while|whereas)\s+/i;
/**
 * "Dr Osei leads the heart unit and Dr Lindqvist the lung unit": each part
 * with a detail of the kind that the first has. A later part takes from the
 * first what it leaves out.
 */
function gappedUnits(sentence, isName) {
  const parts = sentence.split(SPLIT).filter(Boolean);
  if (parts.length < 2) return [];
  const read = parts.map((text) => ({
    text,
    own: new Set(wordsOf(text)),
    details: detailsOf(`x ${text}`, isName).concat(
      text === parts[0] ? detailsOf(text, isName) : [],
    ),
  }));
  const [first, ...rest] = read;
  const units = [];
  for (const part of rest) {
    const shared = part.details.filter((d) =>
      first.details.some((o) => o.kind === d.kind && o.value !== d.value),
    );
    const news = [...part.own].filter((w) => !first.own.has(w));
    if (shared.length === 0 || news.length < 2) continue;
    units.push({
      ...part,
      sentence,
      gapped: true,
      kinds: new Set(shared.map((d) => d.kind)),
      needs: news,
      words: new Set([...part.own, ...first.own]),
    });
  }
  if (units.length === 0) return [];
  units.push({
    ...first,
    sentence,
    gapped: true,
    kinds: new Set(units.flatMap((u) => [...u.kinds])),
    words: first.own,
  });
  return units;
}

/** "Holm" is "Sara Holm"; "Lake Orrin" isn't "Lake Vessel". */
const sameName = (a, b) =>
  a.every((w) => b.includes(w)) || b.every((w) => a.includes(w));

/**
 * Whether a clause names somebody else in the place of a claim's name: it has
 * as many names, and one of them isn't the claim's.
 */
function swapsName(unit, details, all, subject) {
  const names = (list) => list.filter((d) => d.kind === 'name');
  const theirs = names(unit.details);
  const ours = names(details);
  // "Peter took over the bakery", for "Marta took over the bakery"
  if (
    ours.length === 1 &&
    subject.some((w) => ours[0].words.includes(w)) &&
    unit.subject &&
    theirs.some(
      (d) =>
        d.words.every((w) => unit.subject.includes(w)) &&
        !d.words.some((w) => all.includes(w)),
    )
  ) {
    return true;
  }
  return (
    theirs.length === ours.length &&
    theirs.some((d) => !d.words.every((w) => all.includes(w)))
  );
}

/**
 * The sentence of the sources that a claim repeats with another detail, or
 * null.
 * @param {string} claim
 * @param {Array<string|Object>} sources
 * @returns {string|null}
 */
function otherDetail(claim, sources) {
  const text = String(claim).trim();
  if (
    text.length > 200 ||
    !Array.isArray(sources) ||
    sources.length === 0 ||
    NEGATED.test(text.replace(/\bwithout\b/i, '')) ||
    POINTS_BACK.test(text) ||
    /[?:]\s*$/.test(text) ||
    /[;:]/.test(text) ||
    saysGap(text)
  ) {
    return null;
  }
  const { units, byWord, vocabulary, isName, sentences } = unitsOf(sources);
  const all = wordsOf(text);
  // A long sentence puts several facts together
  if (units.length === 0 || all.length > MAX_WORDS) return null;
  const details = detailsOf(text, isName);
  const ranged = RANGE.test(text);

  // Amounts have their own check (compare-statements.js), which knows more
  // about names that share one
  const counted =
    extractNumbers(text.replace(/\b(?:1[5-9]|20)\d\d\b/g, '')).values.length >
    0;
  for (const detail of details) {
    if (counted && detail.kind === 'name') continue;
    // What holds for all holds for some
    if (detail.kind.startsWith('quantity') && detail.value === 'some') continue;
    if (ranged && detail.kind !== 'name') continue;
    const others = all.filter((w) => !detail.words.includes(w));
    if (others.length < 2) continue;
    const has = (unit) =>
      unit.details.some(
        (d) =>
          d.kind === detail.kind &&
          (d.value === detail.value ||
            (detail.kind === 'name' && sameName(d.words, detail.words))),
      ) ||
      (detail.kind === 'name' && detail.words.every((w) => unit.words.has(w)));
    const about = unitsWith(others, byWord);
    const [gapped, plain] = [true, false].map((g) =>
      about.filter((u) => Boolean(u.gapped) === g),
    );
    const pick = gapped.filter(
      (u) =>
        u.kinds.has(detail.kind) &&
        (!u.needs || others.some((w) => u.needs.includes(w))),
    );
    const chosen = pick.length > 0 ? pick : plain;
    if (chosen.length === 0) continue;
    if (
      pick.length > 0
        ? chosen.some((u) =>
            u.details.some(
              (d) => d.kind === detail.kind && d.value === detail.value,
            ),
          )
        : chosen.some(has)
    ) {
      continue;
    }
    const told = chosen.find(
      (u) =>
        !(detail.kind !== 'name' && RANGE.test(u.sentence)) &&
        !NEGATED.test(
          detail.kind.startsWith('before')
            ? u.text.replace(/\bwithout\b/i, '')
            : u.text,
        ) &&
        !(detail.kind === 'name' && EVERYONE.test(u.text)) &&
        u.details.some((d) => d.kind === detail.kind),
    );
    if (
      told &&
      (detail.kind !== 'name' || swapsName(told, details, all, subjectOf(text)))
    ) {
      return told.sentence;
    }
  }

  if (counted) return null;
  // "Bicycles belong in the stairwell", which the sources speak of elsewhere
  const isPlain = (u) =>
    !u.gapped && !NEGATED.test(u.text) && !EVERYONE.test(u.text);
  const slots = [...phrasesOf(text), { prep: null, words: subjectOf(text) }];
  for (const { prep, words } of slots) {
    const other = words.filter((w) => !extractNumbers(w).values.length);
    if (other.length === 0 || !other.every((w) => vocabulary.has(w))) continue;
    const others = all.filter((w) => !other.includes(w));
    if (others.length < 2) continue;
    const about = unitsWith(others, byWord).filter(
      (u) =>
        isPlain(u) &&
        !other.some((w) => u.words.has(w)) &&
        !wordsOf(u.sentence).some((w) => other.includes(w)),
    );
    if (about.length === 0) continue;
    // Another sentence can say it
    const half = others.length / 2;
    if (
      sentences.some(
        (s) =>
          other.every((w) => s.has(w)) &&
          others.filter((w) => s.has(w)).length >= half,
      )
    ) {
      continue;
    }
    const told = about.find((u) =>
      prep
        ? u.phrases.some(
            (p) =>
              p.prep === prep &&
              p.words.length > 0 &&
              !p.words.some((w) => all.includes(w)),
          )
        : u.subject.length > 0 && !u.subject.some((w) => all.includes(w)),
    );
    if (told) return told.sentence;
  }
  return null;
}

module.exports = { otherDetail };

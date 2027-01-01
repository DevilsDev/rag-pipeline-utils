'use strict';

/**
 * Rows named by a date or a time of day: "On August 14 at 0830" against the
 * rows "8/14/2003 | 08:30" and "8/14/2003 | 14:15".
 */

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const MONTH =
  '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\\b\\.?';
const DAY = '([0-3]?\\d)(?:st|nd|rd|th)?';
const YEAR = "['’]?(\\d{2}|(?:19|20)\\d{2})";
const monthOf = (name) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const yearOf = (text) => {
  if (!text) return null;
  const n = Number(text);
  return n < 100 ? n + (n < 50 ? 2000 : 1900) : n;
};
const ON = '(?:\\b(?:[Oo]n|[Oo]f)\\s+(?:the\\s+)?)?';

/** The days "8/14" can be: "4/5" is in April or in May. */
const eitherWay = (a, b) => [
  [Number(a), Number(b)],
  [Number(b), Number(a)],
];
// Each with how to read its match: the [month, day] it can be, and its year
const DATES = [
  [
    `(?<![\\d/.-])((?:19|20)\\d{2})[-/.](\\d{1,2})[-/.](\\d{1,2})(?![\\d/-])`,
    (m) => [[[Number(m[2]), Number(m[3])]], m[1]],
  ],
  [
    `(?<![\\d/.-])(\\d{1,2})([-/.])(\\d{1,2})\\2((?:19|20)\\d{2}|\\d{2})(?![\\d/-])`,
    (m) => [eitherWay(m[1], m[3]), m[4]],
  ],
  [
    `\\b${MONTH}\\s*${DAY}(?![\\d:.]\\d|\\d)(?:,?\\s+((?:19|20)\\d{2})\\b)?`,
    (m) => [[[monthOf(m[1]), Number(m[2])]], m[3]],
  ],
  [
    `(?<![\\d:.,/-])${DAY}[\\s-]+(?:of\\s+)?${MONTH}(?:[,\\s-]+${YEAR}(?![\\d:]))?`,
    (m) => [[[monthOf(m[2]), Number(m[1])]], m[3]],
  ],
].map(([pattern, read]) => [new RegExp(ON + pattern, 'g'), read]);
// "8/14", which can be a fraction: in a table, or after "on"
const SHORT_DATE = '(?<![\\d/.-])(\\d{1,2})/(\\d{1,2})(?![\\d/])';
const SHORT_IN_ROW = new RegExp(SHORT_DATE, 'g');
const SHORT_SAID = new RegExp(
  `\\b(?:[Oo]n|[Ee]nd(?:ing|ed)|[Oo]f)\\s+${SHORT_DATE}`,
  'g',
);

const AT =
  '(?:\\b(?:at|At|around|about|taken\\s+at|by)\\s+(?:about\\s+|around\\s+)?)?';
const CLOCK = new RegExp(
  `${AT}(?<![\\d:.])([01]?\\d|2[0-3])(?::([0-5]\\d)(?::[0-5]\\d)?(?!\\d|:\\d))?(?:\\s*([ap])\\.?\\s?m\\b\\.?|\\s*(?:h|hrs?|hours)\\b)?`,
  'gi',
);
const MILITARY = '([01]\\d|2[0-3])([0-5]\\d)';
const MILITARY_SAID = new RegExp(
  `(?:\\b[Aa]t\\s+(?:about\\s+)?${MILITARY}|(?<![\\d.,:$€£])${MILITARY}(?=\\s*(?:h|hrs?|hours)\\b)|(?<![\\d.,:$€£])(0[1-9])([0-5]\\d))(?![\\d.,:]\\d|\\d)(?:\\s*(?:h|hrs?|hours)\\b)?`,
  'g',
);
const MILITARY_IN_ROW = new RegExp(
  `(?<![\\d.,:-])${MILITARY}(?![\\d.,:-]\\d|\\d)`,
  'g',
);

// "14 / 1200" and "14/06:00": a day of the month in the table's title, and a
// time. Not "3/2004", a month and a year
const DAY_AND_TIME =
  /(?<![\d/.:-])([0-3]?\d)\s*\/\s*(?:([01]\d|2[0-3]):([0-5]\d)|(0\d|1[0-8]|2[1-3])([0-5]\d))(?![\d/:])(?:\s*(?:UTC|GMT|Z)\b)?/g;
const MONTH_NAMED = new RegExp(`\\b${MONTH}`, 'g');
/** The months that a table's title names, or all when it names none. */
function monthsIn(title) {
  const named = [...title.matchAll(MONTH_NAMED)].map((m) => monthOf(m[1]));
  return named.length > 0 ? [...new Set(named)] : MONTHS.map((_, i) => i + 1);
}

/**
 * The dates and times of day in a text.
 *
 * @param {string} text
 * @param {{row?: boolean, timed?: boolean, months?: number[]}} [options] - `row` for the name of
 *   a table row, `timed` when its header says that it is a time, `months` for
 *   those of a row with a day only
 * @returns {{dates: Array, times: number[][], rest: string}|null} `rest` is
 *   the text without them
 */
function whenOf(text, { row = false, timed = false, months = [] } = {}) {
  if (!/\d/.test(text)) return null;
  const dates = [];
  const times = [];
  let rest = text;
  const take = (pattern, read) => {
    rest = rest.replace(pattern, (...m) => (read(m) ? ' ' : m[0]));
  };
  const addDate = (days, year) => {
    const real = days.filter(([m, d]) => m >= 1 && m <= 12 && d >= 1 && d < 32);
    if (real.length === 0) return false;
    dates.push({ days: real.map((d) => d.join('-')), year: yearOf(year) });
    return true;
  };
  if (row && months.length > 0) {
    take(DAY_AND_TIME, (m) => {
      const isDay = addDate(
        months.map((month) => [month, Number(m[1])]),
        null,
      );
      if (isDay) times.push([Number(m[2] || m[4]) * 60 + Number(m[3] || m[5])]);
      return isDay;
    });
  }
  for (const [pattern, read] of DATES)
    take(pattern, (m) => addDate(...read(m)));
  take(row ? SHORT_IN_ROW : SHORT_SAID, (m) => addDate(eitherWay(m[1], m[2])));
  take(CLOCK, (m) => {
    const [whole, h, min, half] = m;
    // "at 8" and "8 hours" are no times of day
    if (min === undefined && !half) return false;
    const hour = Number(h);
    if (half && (hour > 12 || hour === 0)) return false;
    const at = (n) => n * 60 + Number(min || 0);
    if (half) times.push([at((hour % 12) + (/p/i.test(half) ? 12 : 0))]);
    // "8:30" can be in the evening, "08:30" and "14:15" can't
    else if (hour > 12 || h.length > 1 || /h/i.test(whole)) {
      times.push(hour === 12 ? [at(12), at(0)] : [at(hour)]);
    } else times.push([at(hour), at(hour + 12)]);
    return true;
  });
  if (!row || timed || dates.length > 0) {
    take(row ? MILITARY_IN_ROW : MILITARY_SAID, (m) => {
      const [h, min] = m.slice(1, row ? 3 : 7).filter((x) => x !== undefined);
      times.push([Number(h) * 60 + Number(min)]);
      return true;
    });
  }
  return dates.length + times.length > 0 ? { dates, times, rest } : null;
}

const sameDate = (a, b) =>
  a.days.some((d) => b.days.includes(d)) &&
  (a.year === null || b.year === null || a.year === b.year);
const sameTime = (a, b) => a.some((t) => b.includes(t));
const PARTS = [
  ['dates', sameDate],
  ['times', sameTime],
];

/** Whether a row is of another day, or time of day, than all a claim names. */
const isOtherTime = (claim, row) =>
  PARTS.some(
    ([part, same]) =>
      claim[part].length > 0 &&
      row[part].length > 0 &&
      !claim[part].some((a) => row[part].some((b) => same(a, b))),
  );

/** Whether a row has all the dates and times of day that a claim names. */
const isThen = (claim, row) =>
  PARTS.every(([part, same]) =>
    claim[part].every((a) => row[part].some((b) => same(a, b))),
  );

const wordFor = (days, year) =>
  `datedno${year}${days[0]
    .split('-')
    .map((n) => n.padStart(2, '0'))
    .join('')}`;
/**
 * The day that names a column of a table: "March 31, 2003 (unaudited)".
 *
 * @returns {{days: string[], year: number, word: string, name: string}|null}
 *   `word` stands for the day, and `name` is the column's name with it
 */
function dayColumn(header) {
  const when = whenOf(header, { row: true });
  if (!when || when.dates.length !== 1 || when.times.length > 0) return null;
  const [{ days, year }] = when.dates;
  if (year === null || /\d/.test(when.rest)) return null;
  const word = wordFor(days, year);
  return {
    days,
    year,
    word,
    name: `${when.rest.trim()} ${year} ${word}`.trim(),
  };
}

/**
 * A claim with the word of a column for the day it names, when such columns
 * give one of its amounts, and no sentence or row gives it for that day.
 */
function withDayColumns(claim, all) {
  const columns = new Map();
  for (const { statement: s } of all) if (s.day) columns.set(s.day.word, s.day);
  if (columns.size === 0 || !/\d/.test(claim)) return claim;
  const when = whenOf(claim);
  if (!when || when.dates.length === 0) return claim;
  const numbers = when.rest.match(/\d[\d,.]*\d|\d/g) || [];
  // "$33.572 billion" is "33,572" in millions
  const digits = (text) => text.replace(/(?<=\d)[.,](?=\d)/g, '');
  const gives = (s) => numbers.some((n) => digits(s.text).includes(digits(n)));
  if (!all.some(({ statement: s }) => s.day && gives(s))) return claim;
  const saidThere = all.some(({ statement: s }) => {
    if (s.day || !gives(s)) return false;
    const there = s.when || whenOf(s.text);
    return (
      there !== null &&
      there.dates.some((d) => when.dates.some((e) => sameDate(d, e)))
    );
  });
  if (saidThere) return claim;
  let text = claim;
  for (const [pattern, read] of DATES) {
    text = text.replace(pattern, (...m) => {
      const [days, year] = read(m);
      const said = { days: days.map((d) => d.join('-')), year: yearOf(year) };
      const named = [...columns.values()].filter((c) => sameDate(said, c));
      if (named.length === 0) return m[0];
      // "On March 31", with a column for that day of two years
      return named.length === 1 ? ` ${named[0].word}` : ' ';
    });
  }
  return text;
}

module.exports = {
  whenOf,
  monthsIn,
  isOtherTime,
  isThen,
  dayColumn,
  withDayColumns,
};

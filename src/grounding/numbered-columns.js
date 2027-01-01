'use strict';

/**
 * Columns named by plain numbers: "Model | 12 | 24 | 36", for the hours ahead
 * of a forecast. "88 km at 24 hours" is about the column 24.
 */

const NUMBER = /^\s*(\d{1,4})\s*$/;
const TIME =
  '(?:h|hrs?|hours?|days?|weeks?|months?|years?|yrs?|min(?:ute)?s?|mos?)';

const TIMED_NUMBER = new RegExp(`^\\s*(\\d{1,4})[\\s-]?${TIME}\\s*$`, 'i');
const HAS_TIME = new RegExp(`\\d\\s?${TIME}\\b`, 'i');

/** Whether a unit is a time, as the numbers of such columns often are. */
const isTime = (unit) => /^(?:minute|hour|day|week|month|year)$/.test(unit);
const withoutTime = (text) =>
  text.replace(new RegExp(`\\b${TIME}\\b`, 'gi'), ' ');

/**
 * The names of a header whose columns are numbers in steps, or null: three or
 * more, each larger than the one before and a multiple of the first. Not
 * years, nor a first row of amounts such as "Bolts | 5 | 3 | 8". Two are
 * enough for "12 months | 24 months" above other amounts than times.
 *
 * @param {string[]} header
 * @param {string[][]} body - the rows below it
 * @returns {Array<{word: string, name: string, text: string}|null>|null}
 */
function numberedColumns(header, body) {
  const over = header.slice(1);
  if (body.length === 0 || NUMBER.test(header[0] || '')) return null;
  const timed =
    over.length > 1 &&
    over.every((h) => TIMED_NUMBER.test(h)) &&
    !body.some((row) => row.slice(1).some((cell) => HAS_TIME.test(cell)));
  if (!timed && (over.length < 3 || body.length < 2)) return null;
  const numbers = over.map(
    (h) => ((timed ? TIMED_NUMBER : NUMBER).exec(h) || [])[1],
  );
  const values = numbers.map(Number);
  const inSteps = values.every(
    (n, i) =>
      n > 0 && (timed || n % values[0] === 0) && (i === 0 || n > values[i - 1]),
  );
  if (!inSteps || values[0] >= 1900) return null;
  return [
    null,
    ...values.map((number, i) => {
      const word = `columnno${number}`;
      return { word, name: word, number: String(number), text: over[i] };
    }),
  ];
}

/**
 * A claim with the name of such a column for the number it gives as a time or
 * after "at", when another of its numbers is in one of those columns.
 */
function withNumberedColumns(claim, all) {
  const columns = new Map();
  const cells = new Set();
  for (const { statement: s } of all) {
    if (!s.numbered || !s.amount) continue;
    columns.set(s.numbered.number, s.numbered.word);
    cells.add(s.amount.value);
  }
  if (columns.size === 0) return claim;
  const names = [...columns.keys()].join('|');
  const said = new RegExp(
    `(?:\\b(?:at|after|for|in|within)\\s+)?(?<![\\p{L}\\d.,$€£-])(${names})[\\s-]?${TIME}\\b(?:\\s+(?:ahead|out|forecasts?))?|\\b(?:[Aa]t|[Aa]fter)\\s+(${names})(?=\\s*(?:[,;]|\\.?$|\\.\\s))`,
    'gu',
  );
  const rest = claim.replace(said, ' ').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const others = rest.match(/\d+(?:\.\d+)?/g) || [];
  const inCells = others.filter((n) => cells.has(String(Number(n))));
  if (inCells.length === 0) return claim;
  // "For 24 months, Basic costs 20 euros", in a sentence beside the table
  const saidThere = all.some(({ statement: s }) => {
    if (s.cell) return false;
    const there = s.text.replace(said, ' ');
    if (there === s.text) return false;
    const given =
      there.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) || [];
    return inCells.every((n) => given.includes(n));
  });
  if (saidThere) return claim;
  return claim.replace(said, (_, a, b) => ` ${columns.get(a || b)} `);
}

module.exports = {
  numberedColumns,
  withNumberedColumns,
  isTime,
  withoutTime,
};

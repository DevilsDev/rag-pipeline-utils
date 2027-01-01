'use strict';

/**
 * Tables that share their rows and columns, where only the title says which
 * is which: "Italy: total tobacco" and "Italy: flue-cured tobacco", or a
 * table of water samples for each place along a river.
 */

const { root } = require('./claim-words');
const { flat } = require('./exact-rows');

const SPLIT = /\s*(?:[:;,|()[\]\n]|\s[-–—]\s)\s*/;
const wordsIn = (text) =>
  new Set(text.trim().split(' ').filter(Boolean).map(root));

/**
 * What the lines above a table call it: each part of them, and their words.
 * @param {string[]} titles
 */
function placeOf(titles) {
  // Each line with its parts
  const lines = new Map(
    titles.map((title) => [
      flat(title),
      [title, ...title.split(SPLIT)]
        .map(flat)
        .filter((part) => /\p{L}{3}/u.test(part)),
    ]),
  );
  const parts = [...lines.values()].flat();
  return { lines, parts: new Set(parts), words: wordsIn(parts.join(' ')) };
}

const known = new WeakMap();
/** The cells of the sources by a part of their title, and by row and column. */
function read(all) {
  if (!known.has(all)) {
    const byPart = new Map();
    const byCell = new Map();
    const add = (map, key, item) => {
      if (map.has(key)) map.get(key).push(item);
      else map.set(key, [item]);
    };
    const places = new Set();
    for (const item of all) {
      const { cell, place, amount, label, header } = item.statement;
      if (!cell || !place || !amount) continue;
      places.add(place);
      for (const part of place.parts) add(byPart, part, item);
      add(byCell, keyOf(label, header), item);
    }
    known.set(all, { byPart, byCell, many: places.size > 1 });
  }
  return known.get(all);
}
const keyOf = (label, header) => `${flat(label)}|${flat(header)}`;

/**
 * The cell that a claim is about, when its amount stands only in tables with
 * another title than the claim names. Or undefined.
 */
function siblingCell(claim, words, from, all, differs) {
  if (from.length === 0 || !from.every((s) => s.statement.place)) {
    return undefined;
  }
  // Of "AHU#3" and "AHU#1", the row that the claim names
  const rows = from.filter((s) =>
    flat(claim).includes(flat(s.statement.label)),
  );
  const giving = rows.length > 0 ? rows : from;
  const { byPart, byCell, many } = read(all);
  if (!many) return undefined;
  const held = ({ statement: s }) =>
    words.filter((w) => s.sure.includes(w)).length;
  // The cells of the claim's own row in a table it names. Without that row,
  // the table can go on in a part of the file that lacks its title
  const closest = (inTable) => {
    const cells = inTable.filter(({ statement: s }) =>
      giving.some((g) => flat(g.statement.label) === flat(s.label)),
    );
    if (cells.length === 0) return undefined;
    const most = Math.max(0, ...cells.map(held));
    const best = cells.filter((s) => held(s) === most);
    return most >= Math.max(...giving.map(held)) &&
      best.every(({ statement: s }) =>
        giving.every((g) => differs(s.amount, g.statement.amount)),
      )
      ? best[0]
      : undefined;
  };
  const twinsOf = ({ statement: g }) =>
    (byCell.get(keyOf(g.label, g.header)) || []).filter(
      ({ statement: s }) => s.place !== g.place,
    );
  const twins = giving.flatMap(twinsOf);
  if (twins.length === 0) return undefined;

  // Under the page heading "Sheep", only their own titles tell "Animal
  // Numbers, Sheep" from "Meat, Lamb and Mutton"
  const places = [...giving, ...twins].map((s) => s.statement.place);
  const isShared = (line) => places.every((p) => p.lines.has(line));
  const has = ({ statement: { place } }, part) =>
    [...place.lines].some(
      ([line, parts]) => parts.includes(part) && !isShared(line),
    );
  const text = flat(claim);
  const said = [...byPart.keys()].filter(
    (part) => text.includes(part) && byPart.get(part).some((s) => has(s, part)),
  );
  // "Kijik Lake" isn't named by "below Kijik Lake"
  const named = said.filter(
    (part) =>
      !said.some((other) => other !== part && other.includes(part)) &&
      giving.every((g) => !has(g, part)),
  );
  const own = said.filter((part) => giving.some((g) => has(g, part)));
  // Of parts that both have, none tells them apart
  const apart = own.filter((part) =>
    named.every((n) => byPart.get(n).some((s) => has(s, n) && !has(s, part))),
  );
  if (named.length === 1) {
    const inside = apart.every((part) => named[0].includes(part));
    return inside
      ? closest(byPart.get(named[0]).filter((s) => has(s, named[0])))
      : undefined;
  }
  if (named.length > 1) return undefined;

  // "In the afternoon", for "First readings in the afternoon"
  const claimed = wordsIn(text);
  const meant = giving.map((g) =>
    twinsOf(g).filter(({ statement: s }) => {
      const here = [...g.statement.place.words].filter(
        (w) => !s.place.words.has(w),
      );
      const there = [...s.place.words].filter(
        (w) => !g.statement.place.words.has(w),
      );
      return (
        here.length > 0 &&
        there.length > 0 &&
        there.every((w) => claimed.has(w)) &&
        !here.some((w) => claimed.has(w))
      );
    }),
  );
  if (meant.some((cells) => cells.length === 0)) return undefined;
  const { place } = meant[0][0].statement;
  return closest(
    all.filter((s) => s.statement.place === place && s.statement.amount),
  );
}

// "On March 31, 2003"
const DAY =
  /\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}),?\s+((?:19|20)\d\d)\b/g;
/**
 * A claim without the day that the title of a table already gives, when its
 * columns or rows are years: "Position on March 31" above "2003 | 2002".
 */
function withoutTitleDay(claim, all) {
  if (!/\d{1,2},?\s+(?:19|20)\d\d\b/.test(claim)) return claim;
  return claim.replace(DAY, (whole, day, year) =>
    all.some(
      ({ statement: { place, header, label } }) =>
        place &&
        (yearOnly(header) === year || yearOnly(label) === year) &&
        [...place.parts].some((part) => part.includes(flat(day))),
    )
      ? year
      : whole,
  );
}
// plain() writes "yearno2003"
const yearOnly = (name) =>
  (/^\s*(?:yearno)?((?:19|20)\d\d)\s*$/.exec(name || '') || [])[1];

/** The titles a claim names that hold a number: "2.5 km above the mouth". */
function numbersInTitles(claim, all) {
  const text = flat(claim);
  const numbers = new Set();
  let rest = text;
  for (const part of read(all).byPart.keys()) {
    if (!/\d/.test(part) || !text.includes(part)) continue;
    rest = rest.replace(part, ' ');
    for (const [n] of part.matchAll(/\d+(?: \d+)*/g)) numbers.add(n);
  }
  return [...numbers].filter((n) => !rest.includes(` ${n} `));
}

module.exports = { placeOf, siblingCell, withoutTitleDay, numbersInTitles };

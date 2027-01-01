'use strict';

/**
 * Rows named by a code ("AHU#7", "station 14"), rows under a group ("Morning",
 * "Afternoon") and negative amounts: what the words of a claim don't tell
 * apart, but its characters do.
 */

const MINUS = /^\s*(?:[-−–]\s*[$€£]?\s*\d|\(\s*[$€£]?\s*\d[\d.,\s]*\)\s*$)/;
/** Whether the amount in a cell is negative. */
const isNegative = (cell) => MINUS.test(cell);

const flat = (text) =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** The code that names a row, as a claim writes it, or null. */
function codeOf(label, header) {
  const name = flat(label);
  // "14" under "Station #"
  if (/^ \d+ $/.test(name)) {
    const kind = flat(header).replace(/ (?:number|no|nr) $/, ' ');
    return /^ \p{L}{3,} $/u.test(kind) ? kind + name.trimStart() : null;
  }
  // "AHU#7", "Nova 8 Max". Not "10 kg" or "Up to 5 kg"
  return /^ \p{L}+(?: \p{L}+)? ?\d+(?: \p{L}+)? $/u.test(name) &&
    /\p{Lu}/u.test(label) &&
    !/\b(?:up to|over|under|from|above|below|after|before|within|until|to|per|than|least|most)\b/i.test(
      label,
    )
    ? name
    : null;
}

/** Whether a claim gives an amount with a minus: "-65". */
const saysMinus = (claim, amount) =>
  [
    ...claim.matchAll(/(?<![\p{L}\d]|\d\s)[-−]\s?[$€£]?(\d[\d,]*(?:\.\d+)?)/gu),
  ].some(([, n]) => Number(n.replace(/,/g, '')) === Number(amount.value));

const known = new WeakMap();
/** The cells of the sources by the code of their row, and the groups. */
function rowsOf(all) {
  if (!known.has(all)) {
    const codes = new Map();
    const groups = new Set();
    for (const item of all) {
      const { cell, code, group } = item.statement;
      if (!cell) continue;
      if (group) groups.add(group);
      if (!code) continue;
      if (codes.has(code)) codes.get(code).push(item);
      else codes.set(code, [item]);
    }
    known.set(all, { codes, groups: [...groups] });
  }
  return known.get(all);
}

// "It fell by 5 percent", for a cell with -5
const DOWN =
  /\b(?:f[ae]ll(?:en|s|ing)?|dropp?(?:s|ed|ing)?|decreas\w*|declin\w*|reduc\w*|los[st]\w*|los(?:e|es|ing)|shr[aiu]nk\w*|down|below|under|less|fewer|lower|minus|negative|deficit|shortfall|in\s+the\s+red|cut|sank|owe[sd]?|net\s+(?:imports?|outflow))\b/i;

/**
 * The cell that a claim is about when its amount stands in another row, in
 * another group, or with the other sign.
 */
function exactCell(claim, words, amount, giving, all, differs) {
  if (giving.length === 0 || !giving.every((s) => s.statement.cell)) {
    return undefined;
  }
  const { codes, groups } = rowsOf(all);
  const text = flat(claim);
  const says = (name) => text.includes(name);

  const said = [...codes.keys()].filter(says);
  // "Nova 8 Max" isn't "Nova 8"
  const named = said.filter(
    (c) => !said.some((other) => other !== c && other.includes(c)),
  );
  // "Kijik Lake" isn't named by "below Kijik Lake"
  const under = groups
    .filter(says)
    .filter((g, _, all) => !all.some((o) => o !== g && o.includes(g)));
  const group = under.length === 1 ? under[0] : undefined;
  // The rows of the claim; without a code, those named in full
  const isRow = (s) =>
    named.length > 0 ? named.includes(s.code) : says(flat(s.label));
  const inGroup = (s) => !group || s.group === group;
  if (
    (named.length > 0 || (group && giving.some((s) => isRow(s.statement)))) &&
    giving.every(
      ({ statement: s }) =>
        (named.length === 0 || s.code) &&
        (!group || s.group) &&
        !(isRow(s) && inGroup(s)),
    )
  ) {
    const own = (
      named.length > 0 ? named.flatMap((c) => codes.get(c)) : all
    ).find(
      ({ statement: s }) =>
        s.cell &&
        s.amount &&
        isRow(s) &&
        inGroup(s) &&
        giving.some(
          ({ statement: g }) =>
            g.header === s.header && differs(s.amount, g.amount),
        ),
    );
    if (own) return own;
  }

  const minus = saysMinus(claim, amount);
  if (!minus && DOWN.test(claim)) return undefined;
  // The cells closest to what the claim names
  const shared = giving.map(
    ({ statement: s }) => words.filter((w) => s.sure.includes(w)).length,
  );
  const most = Math.max(...shared);
  const closest = giving.filter((_, i) => shared[i] === most);
  return closest.every((s) => Boolean(s.statement.minus) !== minus)
    ? closest[0]
    : undefined;
}

/** The numbers in the groups a claim names: "2.5 kilometers above mouth". */
function numbersInGroups(claim, all) {
  const text = flat(claim);
  return rowsOf(all)
    .groups.filter((g) => /\d/.test(g) && text.includes(g))
    .flatMap((g) => g.match(/\d+(?: \d+)*/g));
}

module.exports = {
  codeOf,
  exactCell,
  flat,
  isNegative,
  numbersInGroups,
  saysMinus,
};

'use strict';

/**
 * The codes in a list of things: "41026 | Aldmoor | QA". A code is no amount,
 * so an answer that gives a thing the code of another row has to be found by
 * the row itself.
 */

const { normalizeText } = require('../evaluate/normalize-text');
const { sourceText } = require('./claim-words');
const { flat } = require('./exact-rows');

// A header that says that its numbers are codes. Not "Number of rooms"
const CODE_HEADER =
  /\b(?:codes?|ids?|identifiers?|nos?|nr|numbers?|ref(?:erence)?s?|sku|zip|post(?:al\s?)?code|serial|accounts?|ext(?:ension)?|phone|tel(?:ephone)?|fax|isbn|wmo|room|gate|flight)\b(?!\.?\s+of\b)|#/i;
const TOKEN = '[\\p{L}\\p{N}]+(?:[-./][\\p{L}\\p{N}]+)*';
const WHOLE = new RegExp(`^${TOKEN}$`, 'u');
const NO_CODE = /^(?:yes|no|n\/?a|tbd|tba|nil|none|ok|total|all)$/i;
// "EUR 80" is no code like "BA 117"
const MONEY =
  /^(?:eur|usd|gbp|chf|sek|nok|dkk|isk|pln|czk|huf|ron|bgn|try|aed|sar|qar|kwd|egp|ils|zar|ngn|kes|inr|pkr|bdt|cny|rmb|jpy|krw|hkd|twd|sgd|myr|thb|idr|php|vnd|aud|nzd|cad|mxn|brl|ars|clp|cop|us|rs|kr|fr) ?\d/i;
const YEAR = /^(?:19|20)\d\d$/;

/** Whether a cell can be a code, under a header that says so or not. */
function isCode(cell, underCode) {
  // "BA 117"
  if (MONEY.test(cell)) return false;
  if (underCode && /^\p{Lu}{1,4} \d{1,5}$/u.test(cell)) return true;
  if (cell.length < 2 || cell.length > 20 || !WHOLE.test(cell)) return false;
  if (NO_CODE.test(cell) || /\p{Ll}{2}/u.test(cell)) return false;
  // "QALD"
  if (!/\d/.test(cell)) return /^\p{Lu}{2,6}$/u.test(cell);
  // "3.5", "5/18", "2004-06-09", "10-12", "5GB" are amounts and dates
  if (/^\d+(?:[./]\d+)+$|^\d{4}-\d\d-\d\d$|^\d{1,3}-\d{1,3}$/.test(cell)) {
    return false;
  }
  return underCode || !/^\d+(?:\p{L}{1,3})?$/u.test(cell);
}

const cellsIn = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.replace(/[*_`]+/g, ' ').trim());
const isRule = (line) => /^\s*\|?\s*:?-{2,}/.test(line);

/** The Markdown tables of a text, and what stands around them. */
function blocksOf(text) {
  const tables = [];
  const around = [];
  let rows = [];
  let paragraph = [];
  const flush = () => {
    if (rows.length > 1) tables.push(rows);
    if (paragraph.length > 0) around.push(paragraph.join(' '));
    rows = [];
    paragraph = [];
  };
  for (const line of text.split('\n')) {
    if (/^\s*\|/.test(line)) {
      if (paragraph.length > 0) flush();
      if (!isRule(line)) rows.push({ line, cells: cellsIn(line) });
    } else {
      if (rows.length > 0 || line.trim() === '') flush();
      if (line.trim() !== '') paragraph.push(line);
    }
  }
  flush();
  return { tables, around };
}

/** The rows of a table by name, with their codes; null without codes. */
function listOf([header, ...body]) {
  if (body.length < 2) return null;
  const columns = header.cells.map((title, c) => {
    const cells = body.map((r) => r.cells[c] || '').filter(Boolean);
    const underCode = CODE_HEADER.test(title);
    return {
      codes: cells.length > 1 && cells.every((cell) => isCode(cell, underCode)),
      names:
        cells.filter((cell) => /\p{L}{3}/u.test(cell) && !/^\d/.test(cell))
          .length *
          2 >
        cells.length,
      header: title,
    };
  });
  // The first column of names, or else the first of codes: "A-26 | QALD"
  const at = columns.findIndex((c) => c.names && !c.codes);
  const name = at >= 0 ? at : 0;
  if (at < 0 && !columns[0].codes) return null;
  const codes = columns.flatMap((c, i) => (i !== name && c.codes ? [i] : []));
  if (codes.length === 0) return null;
  const rows = body
    .filter((r) => r.cells[name])
    .map((r) => ({ name: flat(r.cells[name]), cells: r.cells, line: r.line }))
    .filter((r) => r.name.trim().length > 1);
  return { rows, codes, headers: header.cells };
}

const read = new Map();
function partsOf(source) {
  const text = normalizeText(sourceText(source));
  if (!read.has(text)) {
    if (read.size > 500) read.clear();
    const { tables, around } = blocksOf(text);
    const lists = tables.map(listOf).filter(Boolean);
    const lines = tables.flatMap((rows) => rows.map((r) => r.line));
    read.set(text, { tables, lists, units: [...around, ...lines] });
  }
  return read.get(text);
}

let last = { parts: [], lists: [] };
/** The lists of all parts, also those that go on in another one. */
function listsOf(parts) {
  if (
    last.parts.length === parts.length &&
    last.parts.every((p, i) => p === parts[i])
  ) {
    return last.lists;
  }
  const byHeader = new Map();
  for (const [header, ...body] of parts.flatMap((p) => p.tables)) {
    const key = header.cells.map(flat).join('|');
    if (byHeader.has(key)) byHeader.get(key).push(body);
    else byHeader.set(key, [header, body]);
  }
  const joined = [...byHeader.values()]
    .filter((table) => table.length > 2)
    .map(([header, ...bodies]) => listOf([header, ...bodies.flat()]))
    .filter(Boolean);
  const lists = [...parts.flatMap((p) => p.lists), ...joined];
  last = { parts, lists };
  return lists;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Where a code stands in a claim as a word of its own, or -1. */
const placeIn = (claim, code) =>
  !claim.includes(code)
    ? -1
    : claim.search(
        new RegExp(
          `(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}][-./])${escape(code)}(?![\\p{L}\\p{N}]|[-./][\\p{L}\\p{N}])`,
          'u',
        ),
      );

/** Whether a short number, or a year, is said to be a code: "room 12". */
function isSaidAsCode(claim, code, header) {
  if (!/^\d+$/.test(code) || (code.length > 3 && !YEAR.test(code))) return true;
  const words = flat(header).trim().split(' ');
  const text = flat(claim);
  return words.some((w) => w.length > 1 && text.includes(` ${w} `));
}

/** The pairs of "Aldmoor is 41026 and Brinford 41071", or null. */
function pairsOf(names, codes) {
  if (names.length !== codes.length || names.length < 2) return null;
  const all = [
    ...names.map((n) => ({ ...n, isName: true })),
    ...codes.map((c) => ({ ...c, isName: false })),
  ].sort((a, b) => a.at - b.at);
  if (
    !all.every(
      (x, i) => x.isName === (i % 2 === 0 ? all[0].isName : !all[0].isName),
    )
  ) {
    return null;
  }
  return names.map((_, i) => {
    const two = all.slice(i * 2, i * 2 + 2);
    return [two.find((x) => x.isName), two.find((x) => !x.isName)];
  });
}

/**
 * The row of the thing that a claim names, when the claim gives it the code
 * of another row, and nothing in the sources has the two together. Or null.
 *
 * @param {string} claim
 * @param {Array<string|Object>} sources
 * @returns {{code: string, sentence: string}|null}
 */
function otherRowsCode(claim, sources) {
  const parts = sources.map(partsOf);
  const lists = listsOf(parts);
  if (lists.length === 0) return null;
  const text = normalizeText(String(claim));
  const said = flat(text);
  // "Cape Lorn | 41098" doesn't have "Lorn" and its code together
  const together = (name, code, longer) =>
    parts.some(({ units }) =>
      units.some(
        (u) =>
          placeIn(u, code) >= 0 &&
          longer
            .reduce((rest, n) => rest.replaceAll(n, ' | '), flat(u))
            .includes(name),
      ),
    );

  for (const { rows, codes, headers } of lists) {
    const found = [...new Set(rows.map((r) => r.name))].filter((n) =>
      said.includes(n),
    );
    // "Farrow Hill" isn't "Farrow"
    const names = found
      .filter((n) => !found.some((o) => o !== n && o.includes(n)))
      .map((name) => ({ name, at: said.indexOf(name) }));
    if (names.length === 0) continue;
    for (const c of codes) {
      const given = [...new Set(rows.map((r) => r.cells[c]).filter(Boolean))]
        // "A-26" as the name of a row that the claim names
        .filter((code) => !names.some((n) => n.name === flat(code)))
        .filter((code) => isSaidAsCode(text, code, headers[c]))
        .map((code) => ({ code, at: placeIn(text, code) }))
        .filter(({ at }) => at >= 0)
        .map(({ code }) => ({ code, at: said.indexOf(flat(code)) }));
      if (given.length === 0) continue;
      const rowOf = ({ name }) =>
        rows.find((r) => r.name === name && r.cells[c]);
      const has = ({ name }, { code }) =>
        rows.some((r) => r.name === name && r.cells.includes(code)) ||
        together(
          name,
          code,
          rows.map((r) => r.name).filter((n) => n !== name && n.includes(name)),
        );
      const pairs =
        pairsOf(names, given) ||
        (names.length === 1 && given.length === 1
          ? [[names[0], given[0]]]
          : []);
      for (const [name, code] of pairs) {
        const own = rowOf(name);
        if (own && !has(name, code)) {
          return { code: code.code, sentence: own.line.trim() };
        }
      }
    }
  }
  return null;
}

module.exports = { otherRowsCode };

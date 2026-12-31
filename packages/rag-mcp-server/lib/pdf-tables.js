'use strict';

/**
 * Finds tables in the text of a PDF page. A PDF has no tables, only pieces
 * of text with a position, so a table is read from how its cells line up:
 * rows on one height, columns with clear space between them. What doesn't
 * line up without doubt stays plain text, as a wrong column name is worse
 * than none.
 *
 * packages/rag-mcp-server/lib/pdf-tables.js is a copy of this file; a test
 * checks that the two are the same.
 */

// All in font sizes
const SAME_LINE = 0.3;
const CELL_GAP = 0.35; // a space is about 0.25, and mostly inside a piece
const TIGHT = 1.4; // the distance between two lines of one paragraph
const MAX_ROW_GAP = 4;

const collapse = (text) => text.replace(/\s+/g, ' ').trim();
const words = (text) => text.split(' ').length;
const median = (numbers) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

// "15 euros", "€ 15", "-3", "< 5 %"; not "2025", a year above a column
const isAmount = (text) =>
  /^[^\p{L}\d]{0,4}(?:(?:EUR|USD|GBP|CHF)\s?)?\d/u.test(text) &&
  !/^(?:19|20)\d\d$/.test(text);
const isValue = (text) =>
  /\d/.test(text) || /^(?:yes|no|none|[-–—✓✔✗✘×]|n\/?a)$/i.test(text);

/** The page's lines, top to bottom, each with its cells, left to right. */
function linesOf(items) {
  const pieces = [];
  items.forEach(({ str, transform, width }, index) => {
    if (!str.trim()) return;
    const [a, b, c, d, x, y] = transform;
    const size = Math.hypot(c, d);
    const level = a > 0 && Math.abs(b) < 0.01 * a && size > 0;
    pieces.push({ str, index, x, y, end: x + width, size, level });
  });
  pieces.sort((p, q) => q.y - p.y);
  const lines = [];
  for (const piece of pieces) {
    const line = lines[lines.length - 1];
    if (line && line.y - piece.y <= SAME_LINE * Math.min(line.size, piece.size))
      line.pieces.push(piece);
    else lines.push({ y: piece.y, size: piece.size, pieces: [piece] });
  }
  for (const line of lines) {
    line.pieces.sort((p, q) => p.x - q.x);
    line.level = line.pieces.every((p) => p.level);
    line.cells = [];
    for (const piece of line.pieces) {
      const cell = line.cells[line.cells.length - 1];
      const gap = cell ? piece.x - cell.end : Infinity;
      if (gap > CELL_GAP * line.size) {
        line.cells.push({ x: piece.x, end: piece.end, text: piece.str });
      } else {
        cell.text += (gap > 0.15 * line.size ? ' ' : '') + piece.str;
        cell.end = Math.max(cell.end, piece.end);
      }
    }
    for (const cell of line.cells) cell.text = collapse(cell.text);
  }
  return lines;
}

/** Whether a line is one cell that starts at the left of a table. */
const atLeft = (line, left) =>
  line.cells.length === 1 && Math.abs(line.cells[0].x - left) < 2;

/** The left and right edge of each column, or null when they overlap. */
function columnsOf(lines) {
  const rows = lines.filter((line) => line.cells.length > 1);
  if (rows.length === 0) return null;
  const left = Math.min(...rows.map((line) => line.cells[0].x));
  // A name over the rows under it may be wider than its column
  const cells = lines
    .filter((line) => line.cells.length > 1 || !atLeft(line, left))
    .flatMap((line) => line.cells)
    .sort((p, q) => p.x - q.x);
  const columns = [];
  for (const { x, end } of cells) {
    const last = columns[columns.length - 1];
    if (last && x < last.end) last.end = Math.max(last.end, end);
    else columns.push({ x, end });
  }
  const clear = rows.every((line) => {
    const used = line.cells.map((cell) =>
      columns.findIndex((column) => cell.x < column.end),
    );
    return new Set(used).size === used.length;
  });
  return clear && columns.length > 1 ? columns : null;
}

/** Each line's text by column, "" where it has none. */
function byColumn(line, columns) {
  if (atLeft(line, columns[0].x)) {
    return columns.map((_, c) => (c === 0 ? line.cells[0].text : ''));
  }
  return columns.map(
    ({ x, end }) =>
      line.cells.find((cell) => cell.x < end && cell.end > x)?.text || '',
  );
}

const gapsOf = (lines) => {
  const size = median(lines.map((line) => line.size));
  return lines.slice(1).map((line, i) => (lines[i].y - line.y) / size);
};

/** Whether the rows under the header have more space than lines have. */
const isSpaced = (lines) =>
  gapsOf(lines)
    .slice(1)
    .some((gap) => gap > TIGHT);

/**
 * The rows of a table. A cell can take several lines, set closer together
 * than the rows are. Null when the rows can't be told apart.
 */
function rowsOf(lines, columns, spaced = isSpaced(lines)) {
  const cells = lines.map((line) => byColumn(line, columns));
  const gaps = gapsOf(lines);
  if (gaps.some((gap) => gap < 0.9)) return null; // cells centred in a row
  const tight = gaps.map((gap) => gap <= TIGHT);
  // Rows as close as lines, with or without more space under the header
  if (!spaced) {
    const whole = (row, i) => row.slice(1).some(Boolean) || !tight[i];
    return cells.slice(1).every(whole) ? cells : null;
  }
  const rows = [[cells[0]]];
  for (let i = 1; i < cells.length; i++) {
    if (tight[i - 1]) rows[rows.length - 1].push(cells[i]);
    else rows.push([cells[i]]);
  }
  // Two values above each other in one cell are two rows
  const mixed = rows.some((row) =>
    columns.some((_, c) => row.filter((l) => isValue(l[c])).length > 1),
  );
  if (mixed) return null;
  return rows.map((row) =>
    columns.map((_, c) => collapse(row.map((l) => l[c]).join(' '))),
  );
}

const sameText = (a, b) =>
  a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '');

/** Whether a row repeats the column names: "Coverage (continued) | Limit". */
const repeats = (row, header) =>
  row.slice(1).every((cell, c) => sameText(cell, header[c + 1])) &&
  row.slice(1).some(Boolean) &&
  (sameText(row[0], header[0]) || /\(?cont/i.test(row[0]));

/** Whether a row is one name for the rows under it: "Premium policy | | ". */
const isGroup = (row) => row[0] !== '' && !row.slice(1).some(Boolean);

/**
 * Whether the first row of a page is the rest of the last row before it:
 * "mirrors | | " after "Glass and | 150 euros | 400 euros", or
 * " | 150 euros | 400 euros" after "Glass | | ".
 */
function endsRow(row, before) {
  if (row[0] === '') return true;
  return (
    isGroup(row) &&
    !isGroup(before) &&
    (/^\p{Ll}/u.test(row[0]) ||
      /(?:\b(?:and|or|of|the)|[-,&/])$/.test(before[0]))
  );
}

/**
 * A table as its rows on each page, or null when it isn't clearly one. A
 * table that goes on over a page is read as a whole, so the rows of every
 * page have the same column names.
 * @param {object[][]} parts - Its lines, from linesOf, on each page
 * @returns {{header: string[], pages: string[][][], groups: string[]}|null}
 *   `pages` has the rows on each page, without the column names, and
 *   `groups` the name in the table that the first of them come under, or ""
 */
function readTable(parts) {
  const lines = parts.flat();
  const columns = columnsOf(lines);
  if (!columns) return null;
  const spaced = parts.some(isSpaced);
  const pages = parts.map((part) => rowsOf(part, columns, spaced));
  if (pages.includes(null)) return null;
  if (pages.flat().length < 3) return null;

  let header = pages[0][0];
  if (!header.slice(1).some(isAmount)) {
    if (header.slice(1).some((cell) => !cell)) return null;
    pages[0] = pages[0].slice(1);
  } else if (columns.length === 2) {
    // Without column names, only "name, value" pairs say what a value is
    header = columns.map(() => '');
  } else return null;

  const groups = [''];
  let group = '';
  let before = null;
  for (const [i, rows] of pages.entries()) {
    if (i > 0) {
      if (rows.length > 0 && repeats(rows[0], header)) rows.shift();
      // Other column names: another table
      else if (rows.length > 1 && !isGroup(rows[0]) && rows[0][0] !== '') {
        if (!rows[0].slice(1).some((cell) => isValue(cell) || !cell))
          return null;
      }
      if (before && rows.length > 0 && endsRow(rows[0], before)) {
        const rest = rows.shift();
        rest.forEach(
          (cell, c) => (before[c] = collapse(`${before[c]} ${cell}`)),
        );
      }
      groups[i] = rows.length > 0 && isGroup(rows[0]) ? '' : group;
    }
    for (const row of rows) {
      if (row[0] === '') return null;
      if (isGroup(row)) group = row[0];
      before = row;
    }
  }

  // Two columns of prose line up too: a table has short cells, with values
  const body = pages.flat();
  const all = [header, ...body].flat().filter(Boolean);
  if (median(all.map(words)) > 5 || all.some((cell) => words(cell) > 20)) {
    return null;
  }
  const values = body.flatMap((row) => row.slice(1)).filter(Boolean);
  if (values.length === 0) return null;
  if (values.filter(isValue).length < values.length / 2) return null;
  return { header, pages, groups };
}

/** "Standard policy" above a table: a short line that isn't a sentence. */
const isTitle = (line) =>
  line.cells.length === 1 &&
  words(line.cells[0].text) <= 8 &&
  !/[.!?,;]$/.test(line.cells[0].text);

/** Whether a line is a piece of one cell: over or under one cell per line. */
const inOneCell = (line, run) =>
  line.level &&
  line.cells.length === 1 &&
  run.every(
    ({ cells }) =>
      cells.filter(
        (cell) => cell.x < line.cells[0].end && line.cells[0].x < cell.end,
      ).length < 2,
  );

/**
 * Whether a line names the rows under it: "Premium policy", at the left of
 * the table, above a row with values. Above column names it is the title of
 * another table.
 */
const namesGroup = (line, next, run) =>
  isTitle(line) &&
  atLeft(line, Math.min(...run.map((l) => l.cells[0].x))) &&
  next !== undefined &&
  next.level &&
  line.y - next.y <= MAX_ROW_GAP * line.size &&
  next.cells.slice(1).some((cell) => isValue(cell.text));

/** The runs of lines with two or more cells, and the lines of those cells. */
function runsOf(lines) {
  const runs = [];
  let run = null;
  for (const [i, line] of lines.entries()) {
    const above = lines[i - 1];
    const gap = above ? (above.y - line.y) / line.size : Infinity;
    const several = line.level && line.cells.length > 1;
    if (run && several && gap <= MAX_ROW_GAP) run.push(line);
    else if (run && gap <= TIGHT && inOneCell(line, run)) run.push(line);
    else if (run && gap <= MAX_ROW_GAP && namesGroup(line, lines[i + 1], run)) {
      run.push(line);
    } else if (several) {
      run = [line];
      // "Night sound" above "Model | Weight | level"
      if (gap <= TIGHT && inOneCell(above, run)) run.unshift(above);
      runs.push(run);
    } else run = null;
  }
  return runs;
}

module.exports = {
  linesOf,
  runsOf,
  readTable,
  isTitle,
  atLeft,
  MAX_ROW_GAP,
  collapse,
  words,
};

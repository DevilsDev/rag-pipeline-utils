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

const { markdownTable } = require('./tables');

// All in font sizes
const SAME_LINE = 0.3;
const CELL_GAP = 0.35; // a space is about 0.25, and mostly inside a piece
const TIGHT = 1.4; // the distance between two lines of one paragraph
const MAX_ROW_GAP = 4;

// Lines of a header or footer that a table over two pages may have around it
const MARGIN_LINES = 2;
const MAX_ITEMS = 20_000;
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

/** The left and right edge of each column, or null when they overlap. */
function columnsOf(lines) {
  const cells = lines.flatMap((line) => line.cells).sort((p, q) => p.x - q.x);
  const columns = [];
  for (const { x, end } of cells) {
    const last = columns[columns.length - 1];
    if (last && x < last.end) last.end = Math.max(last.end, end);
    else columns.push({ x, end });
  }
  const clear = lines.every((line) => {
    const used = line.cells.map((cell) =>
      columns.findIndex((column) => cell.x < column.end),
    );
    return new Set(used).size === used.length;
  });
  return clear && columns.length > 1 ? columns : null;
}

/** Each line's text by column, "" where it has none. */
const byColumn = (line, columns) =>
  columns.map(
    ({ x, end }) =>
      line.cells.find((cell) => cell.x < end && cell.end > x)?.text || '',
  );

/**
 * The rows of a table. A cell can take several lines, set closer together
 * than the rows are. Null when the rows can't be told apart.
 */
function rowsOf(lines, columns) {
  const cells = lines.map((line) => byColumn(line, columns));
  const size = median(lines.map((line) => line.size));
  const gaps = lines.slice(1).map((line, i) => (lines[i].y - line.y) / size);
  if (gaps.some((gap) => gap < 0.9)) return null; // cells centred in a row
  const tight = gaps.map((gap) => gap <= TIGHT);
  // Rows as close as lines, with or without more space under the header
  if (tight.slice(1).every(Boolean)) {
    return cells.slice(1).every((row) => row.slice(1).some(Boolean))
      ? cells
      : null;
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

/** Whether a table's columns are at the same place as another's. */
const sameColumns = (columns, others) =>
  columns.length === others.length &&
  Math.abs(columns[0].x - others[0].x) < 2 &&
  columns.every(({ x, end }, c) =>
    others.every((o, i) => i === c || end <= o.x || o.end <= x),
  );

/**
 * A run of lines as a table, or null when it isn't clearly one.
 * @param {object[]} lines
 * @param {{header: string[], columns: object[]}} [before] - The table that
 *   ends the page before, which this one may continue
 * @returns {{header: string[], columns: object[], markdown: string}|null}
 */
function tableOf(lines, before) {
  if (lines.length < 3) return null;
  const columns = columnsOf(lines);
  const rows = columns && rowsOf(lines, columns);
  if (!rows || rows.length < 3) return null;

  let header = rows[0];
  let body = rows.slice(1);
  if (rows[0].slice(1).some(isAmount)) {
    body = rows;
    if (before && sameColumns(columns, before.columns)) header = before.header;
    // Without column names, only "name, value" pairs say what a value is
    else if (columns.length === 2) header = ['', ''];
    else return null;
  } else if (header.slice(1).some((cell) => !cell)) return null;
  if (body.some((row) => !row[0])) return null;

  // Two columns of prose line up too: a table has short cells, with values
  const all = rows.flat().filter(Boolean);
  if (median(all.map(words)) > 5 || all.some((cell) => words(cell) > 20)) {
    return null;
  }
  const values = body.flatMap((row) => row.slice(1)).filter(Boolean);
  if (values.filter(isValue).length < values.length / 2) return null;
  return { header, columns, markdown: markdownTable(header, body) };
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
  inOneCell(line, run) &&
  Math.abs(line.cells[0].x - Math.min(...run.map((l) => l.cells[0].x))) < 2 &&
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

/**
 * A page's text with its tables as Markdown, or null when it has none that
 * line up clearly.
 * @param {Array<{str: string, transform: number[], width: number, hasEOL?: boolean}>} items -
 *   The text items of the page, from pdf.js's getTextContent
 * @param {object} [before] - `last` of the page before
 * @returns {{text: string, last?: object}|null} `last` is the table that
 *   ends the page: it may go on at the top of the next one
 */
function textWithTables(items, before) {
  if (items.length > MAX_ITEMS || !items.every((i) => i.transform)) return null;
  const lines = linesOf(items);
  const runs = runsOf(lines);

  // Where each table is among the items. One that other text runs through
  // has no place of its own in the page's text.
  const found = [];
  let last;
  for (let run of runs) {
    const at = (line) => lines.indexOf(line);
    const goesOn = at(run[0]) <= MARGIN_LINES ? before : undefined;
    let table = tableOf(run, goesOn);
    if (!table && isTitle(run[0]) && run[0].cells[0].x <= run[1].cells[0].x) {
      // The first line may be a title close above the table
      run = run.slice(1);
      table = tableOf(run);
    }
    if (!table) continue;
    const under = lines.length - 1 - at(run[run.length - 1]);
    if (under <= MARGIN_LINES) last = table;
    const span = (some) => {
      const at = new Set(some.flatMap((l) => l.pieces.map((p) => p.index)));
      const from = Math.min(...at);
      const to = Math.max(...at) + 1;
      const whole = items
        .slice(from, to)
        .every(({ str }, i) => at.has(from + i) || !str.trim());
      return whole ? { from, to } : null;
    };
    const place = span(run);
    if (!place) continue;
    const above = lines[at(run[0]) - 1];
    if (above && isTitle(above)) {
      const both = span([above, ...run]);
      const title = span([above]);
      if (both && title && title.to <= place.from) {
        found.push({
          ...both,
          text: `${above.cells[0].text}\n\n${table.markdown}`,
        });
        continue;
      }
    }
    found.push({ ...place, text: table.markdown });
  }
  if (found.length === 0) return null;

  found.sort((p, q) => p.from - q.from);
  const text = (from, to) =>
    collapse(
      items
        .slice(from, to)
        .map((item) => item.str + (item.hasEOL ? '\n' : ''))
        .join(''),
    );
  const blocks = [];
  let at = 0;
  for (const table of found) {
    blocks.push(text(at, table.from), table.text);
    at = table.to;
  }
  blocks.push(text(at));
  return { text: blocks.filter(Boolean).join('\n\n'), last };
}

module.exports = { textWithTables };

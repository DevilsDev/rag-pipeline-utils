'use strict';

/**
 * Tables read from CSV, HTML, Word and PDF files, as Markdown tables, so
 * that every amount keeps its row and its column's name.
 *
 * packages/rag-mcp-server/lib/tables.js is a copy of this file (the server
 * is a package of its own); a test checks that the two are the same.
 */

const MAX_COLUMNS = 100;

const collapse = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether a cell holds sentences, not a name or an amount. */
function isProse(text) {
  return (
    text.split(' ').length > 3 &&
    (/[.!?]["'”’)]?$/.test(text) || /[.!?]\s+\p{Lu}/u.test(text))
  );
}

/**
 * Whether a table only sets out text: in every row, all it says after the
 * first column is sentences. "question, answer" has no amounts to mix up,
 * and sentences read better outside a table.
 * @param {string[][]} body - The rows under the header
 */
function isTextOnly(body) {
  return body.every((row) => {
    const rest = row.slice(1).filter(Boolean);
    return rest.length > 0 && rest.every(isProse);
  });
}

/**
 * A cell with each `|` as `\|`, and the backslashes right before it doubled.
 * Other backslashes stay, so "C:\temp" can still be found.
 */
const escapeCell = (text) =>
  text.replace(/(?<!\\)\\*\|/g, (run) => `${'\\'.repeat(2 * run.length - 1)}|`);

const line = (cells) => `| ${cells.map(escapeCell).join(' | ')} |`;

/**
 * A Markdown table.
 * @param {string[]} header
 * @param {string[][]} body
 * @returns {string}
 */
function markdownTable(header, body) {
  return [line(header), line(header.map(() => '---')), ...body.map(line)].join(
    '\n',
  );
}

/**
 * The passages of a CSV file, one per row. Each is a small table of the
 * column names and the row, so it says on its own which column a value is
 * from. A file with one column gives its values, and a file whose other
 * columns are all sentences gives "column: value" lines.
 * @param {string[][]} records - The rows, the column names first
 * @returns {string[]}
 */
function csvPassages(records) {
  const [header = [], ...body] = records.map((row) => row.map(collapse));
  const rows = body.filter((row) => row.some(Boolean));
  if (header.length < 2) return rows.map((row) => row[0]);
  if (isTextOnly(rows)) {
    return rows.map((row) =>
      row
        .map((cell, c) => (header[c] ? `${header[c]}: ${cell}` : cell))
        .filter((_, c) => row[c])
        .join('\n'),
    );
  }
  return rows.map((row) => markdownTable(header, [row]));
}

/** What separates a CSV file's columns: a comma, or `;` or a tab without one. */
function csvDelimiter(text) {
  const first = text.slice(0, (text.indexOf('\n') + 1 || text.length + 1) - 1);
  const names = first.replace(/"[^"]*"/g, '');
  if (names.includes(',')) return ',';
  return [';', '\t'].find((d) => names.includes(d)) || ',';
}

/**
 * The rows with each merged cell's text in every row and column it spans.
 * A row that is one cell across the whole table ("Coastal fares") keeps
 * its text in the first column only. Null for more than 100 columns.
 */
function expand(rows) {
  const grid = rows.map(() => []);
  for (const [r, cells] of rows.entries()) {
    let c = 0;
    for (const cell of cells) {
      while (grid[r][c]) c += 1;
      const width = Math.max(1, cell.colSpan || 1);
      if (c + width > MAX_COLUMNS) return null;
      const height = Math.min(Math.max(1, cell.rowSpan || 1), rows.length - r);
      const entry = { text: collapse(cell.text), header: cell.header === true };
      for (let y = r; y < r + height; y++) {
        for (let x = c; x < c + width; x++) grid[y][x] ??= entry;
      }
      c += width;
    }
  }
  const columns = Math.max(0, ...grid.map((row) => row.length));
  const none = { text: '', header: false };
  return grid.map((row) => {
    const full = Array.from({ length: columns }, (_, c) => row[c] || none);
    const across = columns > 1 && full.every((cell) => cell === full[0]);
    return { cells: full, across };
  });
}

/**
 * A table as Markdown, or null when it isn't a table of data: fewer than
 * two rows or columns, or nothing but text.
 *
 * Its first rows whose cells are all header cells are the column names,
 * joined when there are several ("Price", "Weekend": "Price Weekend"). A
 * table with header cells only at the start of its rows has no column names,
 * and one with no header cells has them in its first row, and in the next
 * one when a cell of the first spans several columns.
 *
 * @param {Array<Array<{text: string, header?: boolean, colSpan?: number, rowSpan?: number}>>} rows
 * @param {string} [caption] - Written above the table
 * @returns {string|null}
 */
function tableMarkdown(rows, caption) {
  let grid = expand(rows.filter((row) => row.length > 0));
  if (!grid) return null;
  grid = grid.filter((row) => row.cells.some((cell) => cell.text));
  const titles = [collapse(caption)];
  // "Fares 2026" across the top is the table's title
  while (grid.length > 0 && grid[0].across) {
    titles.push(grid.shift().cells[0].text);
  }
  if (grid.length < 2 || grid[0].cells.length < 2) return null;

  const isHeader = (row) =>
    !row.across && row.cells.every((cell) => cell.header || !cell.text);
  let heads = 0;
  while (heads < grid.length - 1 && isHeader(grid[heads])) heads += 1;
  const marked = grid.some((row) => row.cells.some((cell) => cell.header));
  if (!marked) {
    // "Price" across two columns, with "Weekday" and "Weekend" under it
    const spans = (row) =>
      row.cells.some(
        (cell, c) => c > 0 && cell.text && cell === row.cells[c - 1],
      );
    const named = (row) =>
      !row.across && !row.cells.some((cell) => /\d/.test(cell.text));
    heads = 1;
    while (
      heads < grid.length - 1 &&
      spans(grid[heads - 1]) &&
      named(grid[heads])
    ) {
      heads += 1;
    }
  }

  const header = grid[0].cells.map((_, c) => {
    const names = grid.slice(0, heads).map((row) => row.cells[c].text);
    return [...new Set(names)].filter(Boolean).join(' ');
  });
  const body = grid
    .slice(heads)
    .map(({ cells, across }) =>
      cells.map((cell, c) => (across && c > 0 ? '' : cell.text)),
    );
  if (isTextOnly(body)) return null;
  return [...titles.filter(Boolean), markdownTable(header, body)].join('\n\n');
}

module.exports = { csvPassages, csvDelimiter, tableMarkdown, markdownTable };

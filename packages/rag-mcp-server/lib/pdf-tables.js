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
const WORD = /\p{L}{2}/u;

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

/** Whether a text is a line drawn with characters: "-----", "|", "+----+". */
const isDrawn = (str) =>
  /^[-=_.*~—–─|+\s]+$/.test(str) &&
  (/[-=_.*~—–─]{4}/.test(str) || !/[^|\s]/.test(str));

// "Theft ..... 500", "Theft……… 500", "Theft | 500"
const DRAWN = /\.{4,}|(?:\. ){4,}|…[….]+|\|/g;

/** The texts in a piece without what is drawn between them, and their place. */
function drawnCells(str) {
  if (isDrawn(str)) return [];
  const text = str.trimEnd();
  // "500    $" ends in the sign of the next amount
  const sign = /\s[$€£¥]$/.test(text) ? text.length - 1 : text.length;
  if (sign === text.length && !/\.{4}|(?:\. ){4}|…[….]|\|/.test(str)) {
    return [{ from: 0, text: str }];
  }
  const cells = [];
  const add = (from, to) => {
    const part = text.slice(from, to);
    const cell = part.trim();
    if (cell && !isDrawn(cell)) {
      cells.push({ from: from + part.indexOf(cell), text: cell });
    }
  };
  let from = 0;
  for (const { index, 0: drawn } of text.matchAll(DRAWN)) {
    add(from, index);
    from = index + drawn.length;
  }
  add(from, sign);
  if (sign < text.length) add(sign);
  return cells;
}

/** Whether a piece is in a typewriter font: all characters 0.6 wide. */
const isTyped = ({ str, x, end, size }, line) =>
  size === line.size &&
  str.trim().length > 1 &&
  Math.abs((end - x) / str.length / size - 0.6) < 0.01;

/** The page's lines, top to bottom, each with its cells, left to right. */
function linesOf(items) {
  const pieces = [];
  items.forEach(({ str, transform, width }, index) => {
    if (!str.trim()) return;
    const [a, b, c, d, x, y] = transform;
    const size = Math.hypot(c, d);
    const level = a > 0 && Math.abs(b) < 0.01 * a && size > 0;
    // A table can be drawn with characters: "-----", "Theft ..... 500"
    const wide = width / str.length;
    for (const { from, text } of drawnCells(str)) {
      const at = x + from * wide;
      const end = text === str ? x + width : at + text.length * wide;
      pieces.push({ str: text, index, x: at, y, end, size, level });
    }
  });
  pieces.sort((p, q) => q.y - p.y);
  const lines = [];
  for (const piece of pieces) {
    const line = lines[lines.length - 1];
    const small = line && Math.min(line.size, piece.size);
    const large = line && Math.max(line.size, piece.size);
    // The "o" of "(°F)" set small above its line, or a small "2" under it
    const raised = small < 0.75 * large && line.y - piece.y <= 0.6 * large;
    if (line && (line.y - piece.y <= SAME_LINE * small || raised)) {
      line.pieces.push(piece);
      if (piece.size > line.size) {
        line.y = piece.y;
        line.size = piece.size;
      }
    } else lines.push({ y: piece.y, size: piece.size, pieces: [piece] });
  }
  for (const line of lines) {
    line.pieces.sort((p, q) => p.x - q.x);
    line.level = line.pieces.every((p) => p.level);
    line.cells = [];
    for (const piece of line.pieces) {
      const cell = line.cells[line.cells.length - 1];
      const gap = cell ? piece.x - cell.end : Infinity;
      const sign = cell && /^[$€£¥]$/.test(cell.text.trim()); // "$    79"
      // All characters 0.6 wide: so is a space
      const typed = cell && isTyped(piece, line) && isTyped(cell.last, line);
      if (gap > (typed ? 0.75 : CELL_GAP) * line.size && !sign) {
        line.cells.push({ x: piece.x, end: piece.end, text: piece.str });
        line.cells.at(-1).last = piece;
      } else {
        cell.text += (gap > 0.15 * line.size && !sign ? ' ' : '') + piece.str;
        cell.end = Math.max(cell.end, piece.end);
        cell.last = piece;
      }
    }
    line.cells = line.cells.map(({ x, end, text }) => ({
      x,
      end,
      text: collapse(text),
    }));
  }
  return lines;
}

/** Whether a line is one cell that starts at the left of a table. */
const atLeft = (line, left) =>
  line.cells.length === 1 && Math.abs(line.cells[0].x - left) < 2;

/**
 * Whether a line is a name across the table, for the rows under it: at the
 * left, or in the middle with more space above than a cell's lines have.
 */
function isAcross(line, i, lines) {
  if (line.cells.length > 1) return false;
  const others = lines.filter((other) => other.cells.length > 1);
  if (others.length === 0) return false;
  const left = Math.min(...others.map((other) => other.cells[0].x));
  if (atLeft(line, left)) return true;
  const right = Math.max(...others.map((other) => other.cells.at(-1).end));
  const [{ x, end }] = line.cells;
  const next = lines[i + 1];
  return (
    isTitle(line) &&
    Math.abs(x + end - left - right) < 0.05 * (right - left) &&
    (i === 0 || (lines[i - 1].y - line.y) / line.size > TIGHT) &&
    next?.cells.length > 1 &&
    next.cells.slice(1).some((cell) => isValue(cell.text))
  );
}

/** The left and right edge of each column, or null when they overlap. */
function columnsOf(lines) {
  const rows = lines.filter((line) => line.cells.length > 1);
  if (rows.length === 0) return null;
  // A name over the rows under it may be wider than its column
  const cells = lines
    .filter((line, i) => !isAcross(line, i, lines))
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
function byColumn(line, columns, across = atLeft(line, columns[0].x)) {
  if (across) {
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
 * Whether a line with only a first cell is a row of its own, not the rest
 * of the cell above: that one had room for its first word.
 */
const startsNew = (line, above, next, column) =>
  next !== undefined &&
  next.cells.length > 1 &&
  isTitle(line) &&
  !/^\p{Ll}/u.test(line.cells[0].text) &&
  above.cells[0].end +
    0.6 * line.size * (line.cells[0].text.split(' ')[0].length + 1) <
    column.end;

/**
 * Whether the same rows come again under other names: "Theft" and "Fire"
 * under "Standard policy", then under "Premium policy".
 */
function hasSections(cells) {
  const under = new Map(); // a row's name to the section it is in
  let section = 0;
  return cells.slice(1).some((row) => {
    if (!row.slice(1).some(Boolean)) {
      section += 1;
      return false;
    }
    const before = under.get(row[0]);
    under.set(row[0], section);
    return row[0] !== '' && before > 0 && before < section;
  });
}

/** Whether a line is a row of its own: a name and mostly amounts. */
const hasAmounts = ([name, ...values]) => {
  const filled = values.filter(Boolean);
  return (
    Boolean(name) &&
    filled.length > 1 &&
    filled.filter(isAmount).length > filled.length / 2
  );
};

/** The lines of a run without those under its last row: a source, a footer. */
function withoutFoot(run) {
  const last = run.findLastIndex(
    ({ cells }) =>
      cells.length > 1 &&
      cells.slice(1).filter((cell) => isValue(cell.text)).length >=
        (cells.length - 1) / 2 &&
      words(cells[0].text) <= 8 &&
      !/^page\b/i.test(cells[1].text),
  );
  return last === -1 ? run : run.slice(0, last + 1);
}

/**
 * The rows of a table. A cell can take several lines, set closer together
 * than the rows are. Null when the rows can't be told apart.
 */
function rowsOf(lines, columns, spaced = isSpaced(lines)) {
  const cells = lines.map((line, i) =>
    byColumn(line, columns, isAcross(line, i, lines)),
  );
  const gaps = gapsOf(lines);
  if (gaps.some((gap) => gap < 0.9)) return null; // cells centred in a row
  const tight = gaps.map((gap) => gap <= TIGHT);
  // Rows as close as lines, with or without more space under the header
  if (!spaced) {
    const sections = hasSections(cells);
    // "Consumption" closer under "Human Dom." than rows are: one name
    const usual = median(gaps);
    const isRest = (i) =>
      i > 1 && !cells[i].slice(1).some(Boolean) && gaps[i - 1] < 0.95 * usual;
    const whole = (row, i) =>
      isRest(i + 1) ||
      row.slice(1).some(Boolean) ||
      !tight[i] ||
      startsNew(lines[i + 1], lines[i], lines[i + 2], columns[0]) ||
      (sections && lines[i + 2]?.cells.length > 1);
    if (!cells.slice(1).every(whole)) return null;
    return cells.reduce((rows, row, i) => {
      if (isRest(i)) rows[rows.length - 1][0] += ` ${row[0]}`;
      else rows.push(row);
      return rows;
    }, []);
  }
  const rows = [[cells[0]]];
  for (let i = 1; i < cells.length; i++) {
    // The first row can be as close to the column names as their lines are
    const starts =
      rows.length === 1 && hasAmounts(cells[i]) && !cells[0].some(isAmount);
    if (tight[i - 1] && !starts) rows[rows.length - 1].push(cells[i]);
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
  (sameText(row[0], header[0]) ||
    /\(?cont/i.test(row[0]) ||
    // "(in US$ 000s) Country", then "Country"
    (row[0] !== '' && sameText(row[0], header[0].slice(-row[0].length))));

/** Whether a row is one name for the rows under it: "Premium policy | | ". */
const isGroup = (row) => row[0] !== '' && !row.slice(1).some(Boolean);

/**
 * Whether the first row of a page is the rest of the last row before it:
 * "mirrors | | " after "Glass and | 150 euros | 400 euros", or
 * " | 150 euros | 400 euros" after "Glass | | ".
 */
function endsRow(row, before) {
  if (row[0] === '') return isGroup(before) || !row.slice(1).every(Boolean);
  return (
    isGroup(row) &&
    !isGroup(before) &&
    (/^\p{Ll}/u.test(row[0]) ||
      /(?:\b(?:and|or|of|the)|[-,&/])$/.test(before[0]))
  );
}

/**
 * Reads a table that goes on without its column names and with a column
 * more, which has no name, among or after those of the first page.
 */
function readWider([first, ...rest], columns) {
  const header = byColumn(first[0], columns);
  const [, ...body] = first;
  const cells = body.map((line) => byColumn(line, columns));
  const others = rest.flat().map((line) => byColumn(line, columns));
  const has = (rows, c) => rows.some((row) => row[c] !== '');
  const fits = columns.every((_, c) =>
    header[c]
      ? has(cells, c) && has(others, c)
      : c > 0 && !has(cells, c) && has(others, c),
  );
  if (!fits || header.some(isAmount) || body.length === 0) return null;
  return readRows([body, ...rest], columns, null, header);
}

/** Whether a line is a row: a name, then mostly amounts. */
const isRow = ({ cells }) =>
  cells.length > 2 &&
  /\p{L}/u.test(cells[0].text) &&
  cells.slice(1).filter((cell) => isAmount(cell.text)).length >
    (cells.length - 1) / 2;

/**
 * Reads a table in which some cells don't stay in their column: a long name
 * reaches under the next one, or is in pieces. The columns are where most
 * rows have them.
 */
function readLoose([first, ...rest]) {
  const isRow = ({ cells }) =>
    cells.length > 2 &&
    /\p{L}/u.test(cells[0].text) &&
    cells.slice(1).filter((cell) => isAmount(cell.text)).length > 1;
  let start = first.findIndex(isRow);
  // "Limit for 1 claim" above "500" is a name
  const named = ({ cells }) => {
    const amounts = cells.slice(1).filter(({ text }) => isAmount(text));
    return amounts.every(({ text }) => WORD.test(text));
  };
  const next = first.findIndex((line, i) => i > start && isRow(line));
  if (start !== -1 && named(first[start]) && next !== -1) {
    if (!first.slice(next).some((line) => isRow(line) && named(line)))
      start = next;
  }
  if (start < 1) return null;
  const parts = [first.slice(start), ...rest];
  const rows = parts.flat().filter(isRow);
  const counts = rows.map(({ cells }) => cells.length);
  const often = (n) => counts.filter((count) => count === n).length;
  const most = Math.max(...counts.map(often));
  const count = Math.max(...counts.filter((n) => often(n) === most));
  const full = rows.filter(({ cells }) => cells.length === count);
  if (full.length < 3 || full.length < rows.length / 2) return null;
  // "Premium | Theft", then only "Glass": the first column names the policy
  const longer = rows.filter(({ cells }) => cells.length === count + 1);
  const lefts = new Set(longer.map(({ cells }) => Math.round(cells[0].x)));
  if (longer.length > 1 && lefts.size === 1) return null;
  const columns = full[0].cells.map((_, c) => ({
    x: median(full.map(({ cells }) => cells[c].x)),
    end: median(full.map(({ cells }) => cells[c].end)),
  }));
  if (columns.some(({ x }, c) => c > 0 && x <= columns[c - 1].end)) return null;
  const columnOf = (cell) => {
    const over = columns.map(
      ({ x, end }) => Math.min(cell.end, end) - Math.max(cell.x, x),
    );
    // Over two columns: a name that reaches under the next one
    const first = over.findIndex(
      (width, c) => width >= (columns[c].end - columns[c].x) / 2,
    );
    return first === -1 ? over.indexOf(Math.max(...over)) : first;
  };
  const inPlace = full.filter(({ cells }) =>
    cells.every((cell, c) => columnOf(cell) === c),
  );
  if (inPlace.length < 0.9 * full.length) return null;
  const fitted = parts.map((lines) =>
    lines.map((line, i) => {
      const texts = new Map();
      for (const cell of line.cells) {
        const at = isAcross(line, i, lines) ? 0 : columnOf(cell);
        texts.set(at, [...(texts.get(at) || []), cell.text]);
      }
      const clash = [...texts.values()].some(
        (text) => text.filter(isAmount).length > 1,
      );
      const cells = [...texts].map(([c, text]) => ({
        ...columns[c],
        text: text.join(' '),
      }));
      return clash ? null : { ...line, cells };
    }),
  );
  if (fitted.flat().includes(null)) return null;
  const { names, skipped } = namesAbove(first.slice(0, start), columns);
  const table = readRows(fitted, columns, null, names);
  return table && { ...table, skipped };
}

/** How wide one list is when a header has the same names again: 2 of 4. */
function widthOfOne(header) {
  for (let width = 2; width <= header.length / 2; width++) {
    if (header.length % width > 0) continue;
    if (header.every((name, c) => name && name === header[c % width])) {
      return width;
    }
  }
  return null;
}

/**
 * The same for lists with other names for their first column, "Exporter |
 * Value | Importer | Value", or without names: a name and its amounts, twice.
 */
function widthOfLists({ header, pages }) {
  const isName = (c) => {
    const cells = pages.flatMap((rows) => rows.map((row) => row[c]));
    const texts = cells.filter((cell) => WORD.test(cell) && !isAmount(cell));
    const amounts = cells.filter(isAmount);
    const filled = cells.filter(Boolean).length;
    if (texts.length > 0.8 * filled) return true;
    return amounts.length > 0.8 * filled ? false : null;
  };
  const names = header.map((_, c) => isName(c));
  const width = names.indexOf(true, 1);
  if (names[0] !== true || width < 2 || header.length % width > 0) return null;
  const again = header.every(
    (name, c) =>
      names[c] === (c % width === 0) &&
      (c % width === 0 || name === header[c % width]),
  );
  return again ? width : null;
}

/**
 * "Item | Limit | Item | Limit": lists side by side are read as one, the
 * left one first.
 */
function stacked(table) {
  const { header, pages } = table;
  if (header.length < 4 || pages.flat().some(isGroup)) return table;
  const width = widthOfOne(header) || widthOfLists(table);
  if (!width) return table;
  const lists = header.flatMap((_, c) => (c % width === 0 ? [c] : []));
  const named = lists.some((c) => header[c] !== header[0]);
  const blank = Array(width - 1).fill('');
  return {
    ...table,
    header: header.slice(0, width),
    pages: pages.map((rows) =>
      lists.flatMap((from) => [
        ...(named ? [[header[from], ...blank]] : []),
        ...rows
          .map((row) => row.slice(from, from + width))
          .filter((row) => row.some(Boolean)),
      ]),
    ),
  };
}

/**
 * A table as its rows on each page, or null when it isn't clearly one. A
 * table that goes on over a page is read as a whole, so the rows of every
 * page have the same column names.
 * @param {object[][]} parts - Its lines, from linesOf, on each page
 * @returns {{header: string[], pages: string[][][], groups: string[], repeated: boolean[]}|null}
 *   `pages` has the rows on each page, without the column names, and
 *   `groups` the name in the table that the first of them come under, or ""
 *   `repeated` says whether the page has the column names
 */
function readTable(parts) {
  const above = titleAbove(parts[0]);
  const table = readParts([parts[0].slice(above), ...parts.slice(1)]);
  if (!table) return above > 0 ? readParts(parts) : null;
  const skipped = above + (table.skipped || 0);
  return skipped > 0 ? { ...table, skipped } : table;
}

/**
 * How many of the first lines are a title right above the column names:
 * at the left, and wider than any name in the first column.
 */
function titleAbove(lines) {
  const [first, second] = lines;
  if (first.cells.length > 1 || !(second?.cells.length > 1)) return 0;
  const rows = lines.filter(({ cells }) => cells.length > 1);
  const [cell] = first.cells;
  const left = Math.min(...rows.map(({ cells }) => cells[0].x));
  const names = rows.map(({ cells }) => cells[0]);
  const widest = Math.max(
    ...names.filter(({ x }) => x < left + first.size).map(({ end }) => end),
  );
  const isWide = cell.end > widest + first.size && words(cell.text) > 2;
  return isWide && Math.abs(cell.x - left) < 2 ? 1 : 0;
}

/** Whether only the column names have a column: "2004" above two columns. */
const hasPhantom = ({ header, pages }, [first]) =>
  first[0].cells.length < header.length &&
  header.some((_, c) => c > 0 && pages.flat().every((row) => row[c] === ''));

function readParts(parts) {
  const columns = columnsOf(parts.flat());
  const strict =
    (columns && readRows(parts, columns)) ||
    (parts.length > 1 && readMoved(parts)) ||
    (parts.length > 1 && columns && readWider(parts, columns));
  const table =
    strict && !hasPhantom(strict, parts)
      ? strict
      : readTall(parts) || readLoose(parts) || strict;
  return table && stacked(table);
}

// A table set again on the next page can have its columns elsewhere
function readMoved(parts) {
  const own = parts.map(columnsOf);
  if (own.some((c) => !c || c.length !== own[0]?.length)) return null;
  const moved = readRows(parts, own[0], own);
  return moved && sameKinds(moved.pages) ? moved : null;
}

/**
 * The names of the columns in the lines above their rows, or empty names
 * when they can't be told apart. `skipped` lines are no names: a title, or
 * the page's header.
 */
function namesAbove(lines, columns) {
  let names = null;
  let skipped = 0;
  while (!names && skipped < lines.length) {
    names = columnNames(lines.slice(skipped), columns);
    if (!names) skipped += 1;
  }
  return { names: names || columns.map(() => ''), skipped };
}

/**
 * A table with several lines of column names, some over more than one
 * column: "2007" over "Limit | Excess". When it isn't clear what a name is
 * over, the rows are read without column names, and `skipped` is how many
 * lines above them stay text.
 */
function readTall(parts) {
  const [first, ...rest] = parts;
  const start = first.findIndex(isRow);
  if (start < 1) return null;
  const body = first.slice(start);
  const columns = columnsOf([...body, ...rest.flat()]);
  if (!columns || columns.length < 3) return null;
  const { names, skipped } = namesAbove(first.slice(0, start), columns);
  const table = readRows([body, ...rest], columns, null, names);
  return table && { ...table, skipped };
}

const centre = ({ x, end }) => (x + end) / 2;

/**
 * The columns that each name of a line is over, or null when they are not
 * names over several columns. Such a name is at the `way` of its columns,
 * and the names of a line are over all of the group's columns together.
 */
function spansOf(cells, group, way, { columns, wider, pitch }) {
  if (cells.length === 0 || cells.length > group.to - group.from) return null;
  const off = (cell, from, to) => {
    if (way === 'left') return Math.abs(cell.x - wider[from].x);
    if (way === 'right') return Math.abs(cell.end - wider[to].end);
    const span = { x: columns[from].x, end: columns[to].end };
    return Math.abs(centre(cell) - centre(span));
  };
  // The best way to divide the columns up to `to` among the names so far
  let best = new Map([[group.from - 1, { sum: 0, spans: [] }]]);
  for (const cell of cells) {
    const longer = new Map();
    for (const [end, { sum, spans }] of best) {
      for (let to = end + 1; to <= group.to; to++) {
        const total = sum + off(cell, end + 1, to);
        if (total >= (longer.get(to)?.sum ?? Infinity)) continue;
        const span = { cell, from: end + 1, to };
        longer.set(to, { sum: total, spans: [...spans, span] });
      }
    }
    best = longer;
  }
  const most = pitch * (way === 'middle' ? 0.5 : 0.25);
  const spans = best.get(group.to)?.spans;
  return spans?.every(({ cell, from, to }) => off(cell, from, to) < most)
    ? spans
    : null;
}

/** The names over each column, or null when that isn't clear. */
function columnNames(lines, columns) {
  // Staggered names, each over its own column, or names over several
  for (const way of [null, 'middle', 'left', 'right']) {
    const names = namesOver(lines, columns, way);
    if (names) return names;
  }
  return null;
}

function namesOver(lines, columns, way) {
  const names = columns.map(() => []);
  // A name is often wider than the amounts under it
  const full = lines.find((line) => line.cells.length === columns.length);
  const wider = columns.map(({ x, end }, c) =>
    full && full.cells[c].x < end && full.cells[c].end > x
      ? {
          x: Math.min(x, full.cells[c].x),
          end: Math.max(end, full.cells[c].end),
        }
      : { x, end },
  );
  const pitch = (columns.at(-1).end - columns[1].x) / (columns.length - 1);
  // The columns that one name is over: "2007" and, under it, "Limit"
  let groups = [{ from: 1, to: columns.length - 1 }];
  const size = median(lines.map((line) => line.size));
  for (const line of lines) {
    let { cells } = line;
    // The number of a footnote
    const isMark = ({ text }) => /^(?:\d|[a-z*†‡§])$/.test(text);
    if (line.size < 0.8 * size && cells.every(isMark)) continue;
    if (cells[0].end < columns[1].x && cells[0].x < columns[0].end) {
      names[0].push(cells[0].text);
      cells = cells.slice(1);
    }
    const inside = groups.map(() => []);
    for (const cell of cells) {
      const away = groups.map(({ from, to }) =>
        Math.abs(
          centre(cell) - centre({ x: columns[from].x, end: columns[to].end }),
        ),
      );
      const near = groups.findIndex(
        ({ from, to }) =>
          centre(cell) >= wider[from].x && centre(cell) <= wider[to].end,
      );
      const at = near === -1 ? away.indexOf(Math.min(...away)) : near;
      inside[at].push(cell);
    }
    const next = [];
    for (const [g, group] of groups.entries()) {
      const over =
        way && spansOf(inside[g], group, way, { columns, wider, pitch });
      if (over) {
        for (const { cell, from, to } of over) {
          for (let c = from; c <= to; c++) names[c].push(cell.text);
          next.push({ from, to });
        }
        continue;
      }
      next.push(group);
      for (const cell of inside[g]) {
        // Over most of one column, and at most a little of the next
        const share = ({ x, end }) =>
          (Math.min(cell.end, end) - Math.max(cell.x, x)) / (end - x);
        const most = Math.max(0, ...wider.map(share));
        const under = wider.flatMap((c, n) => (share(c) > most / 2 ? [n] : []));
        if (under.length !== 1) return null;
        names[under[0]].push(cell.text);
      }
    }
    groups = next;
  }
  const header = names.map((texts) => collapse(texts.join(' ')));
  const own = header.slice(1);
  // Each column has a name of its own
  const distinct = new Set(own).size === own.length;
  return own.every(Boolean) && (distinct || widthOfOne(header)) ? header : null;
}

/** "euros" for "1,500 euros": what a value has besides its number. */
const kindOf = (cell) => cell.replace(/[\d.,\s]+/g, '').toLowerCase();

/** Whether each page starts with full rows of the kinds that went before. */
const sameKinds = (pages) =>
  pages.slice(1).every((rows, i) => {
    const before = pages[i].findLast((row) => row.every(Boolean));
    const first = rows.find((row) => !isGroup(row));
    return (
      before &&
      first?.every(Boolean) &&
      first.every(
        (cell, c) =>
          isValue(cell) === isValue(before[c]) &&
          (!isValue(cell) || kindOf(cell) === kindOf(before[c])),
      )
    );
  });

function readRows(parts, columns, own, known) {
  // Rows as close as lines can still have space above a total
  const read = (spaced) => readLines(parts, columns, own, known, spaced);
  return (parts.some(isSpaced) && read(true)) || read(false);
}

function readLines(parts, columns, own, known, spaced) {
  const pages = parts.map((part, i) =>
    rowsOf(part, own ? own[i] : columns, spaced),
  );
  if (pages.includes(null)) return null;
  if (pages.flat().length < 3) return null;

  let header = known || pages[0][0];
  if (known) {
    if (!pages[0][0].slice(1).some(Boolean)) return null;
  } else if (!header.slice(1).some(isAmount)) {
    if (header.slice(1).some((cell) => !cell)) return null;
    // "Percent 67.6": the first row is close under the names
    const joined = /\p{L}.*\s(?!(?:19|20)\d\d$)\d*(?:\d{3}|[.,]\d+)%?$/u;
    const merged = header.filter((cell) => joined.test(cell)).length;
    if (columns.length > 2 && merged >= columns.length / 2) {
      return null;
    }
    pages[0] = pages[0].slice(1);
  } else if (
    columns.length === 2 ||
    widthOfLists({ header: columns.map(() => ''), pages }) === 2
  ) {
    // Without column names, only "name, value" pairs say what a value is
    header = columns.map(() => '');
  } else return null;

  const groups = [''];
  const repeated = [false];
  let group = '';
  let before = null;
  let name = '';
  for (const [i, rows] of pages.entries()) {
    if (i > 0) {
      repeated[i] = rows.length > 0 && repeats(rows[0], header);
      if (repeated[i]) rows.shift();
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
    // "Premium | Theft | 500 euros" and then " | Fire | 900 euros": a name
    // given once holds for the full rows under it
    for (const row of rows) {
      if (row[0] !== '') name = isGroup(row) ? '' : row[0];
      else if (name && row.slice(1).every(Boolean)) row[0] = name;
    }
    pages[i] = [];
    for (const row of rows) {
      if (row[0] === '') {
        // The second line of a text in another column
        const rest = before && pages[i].length > 0 && !row.some(isValue);
        if (!rest || row.some((cell, c) => cell && !before[c])) return null;
        row.forEach(
          (cell, c) => (before[c] = collapse(`${before[c]} ${cell}`)),
        );
        continue;
      }
      if (isGroup(row)) group = row[0];
      before = row;
      pages[i].push(row);
    }
  }

  // A row of the same values again and again is no header
  const titles = header.slice(1).filter(Boolean);
  if (
    titles.length > 2 &&
    new Set(titles).size < titles.length / 2 &&
    !widthOfOne(header)
  ) {
    return null;
  }

  // Two columns of prose line up too: a table has short cells, with values
  const body = pages.flat();
  // The items of a list
  const bullets = body.filter(([name]) => /^[^\p{L}\d]$/u.test(name));
  if (bullets.length > body.length / 2) return null;
  const all = [header, ...body].flat().filter(Boolean);
  if (median(all.map(words)) > 5 || all.some((cell) => words(cell) > 20)) {
    return null;
  }
  const values = body.flatMap((row) => row.slice(1)).filter(Boolean);
  if (values.length === 0) return null;
  // Many columns that line up are no paragraphs, with fewer values too
  const least = columns.length > 4 && body.length > 4 ? 0.25 : 0.5;
  if (values.filter(isValue).length < values.length * least) return null;
  return { header, pages, groups, repeated };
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
  isAcross(line, run.length, [...run, line, next].filter(Boolean)) &&
  next !== undefined &&
  next.level &&
  line.y - next.y <= MAX_ROW_GAP * line.size &&
  next.cells.slice(1).some((cell) => isValue(cell.text));

/** Whether a line is the first of a cell with the rest on the next line. */
const leads = (line, next) =>
  next?.level &&
  next.cells.length > 1 &&
  line.cells[0].x > next.cells[0].end && // at the left it is a group's name
  (line.y - next.y) / line.size <= TIGHT;

// The title of another table, or what comes under one
const BETWEEN = /^(?:(?:table|schedule|exhibit)\s+\d|(?:sources?|notes?):)/i;

/** The runs of lines with two or more cells, and the lines of those cells. */
function runsOf(lines) {
  const runs = [];
  let run = null;
  for (const [i, line] of lines.entries()) {
    const above = lines[i - 1];
    const gap = above ? (above.y - line.y) / line.size : Infinity;
    const several = line.level && line.cells.length > 1;
    if (BETWEEN.test(line.cells[0].text)) run = null;
    else if (run && several && gap <= MAX_ROW_GAP) run.push(line);
    else if (run && gap <= TIGHT && inOneCell(line, run)) run.push(line);
    else if (
      run &&
      gap <= 2 &&
      inOneCell(line, run) &&
      leads(line, lines[i + 1])
    )
      run.push(line);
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
  isDrawn,
  runsOf,
  readTable,
  isTitle,
  isAcross,
  withoutFoot,
  hasAmounts,
  atLeft,
  MAX_ROW_GAP,
  collapse,
  words,
};

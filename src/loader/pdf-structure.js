'use strict';

/**
 * Reads the pages of a PDF as Markdown, so that every amount keeps its
 * owner: the headings above it, its table's name and column names, the
 * line that introduces its list and the rest of its sentence. What a page
 * goes on with is repeated from the page before, as each page is read and
 * cited on its own.
 *
 * A PDF has none of these, only pieces of text with a position and a font.
 * Headings are lines in a larger or another font than the text.
 *
 * packages/rag-mcp-server/lib/pdf-structure.js is a copy of this file; a
 * test checks that the two are the same.
 */

const { markdownTable } = require('./tables');
const {
  colonLines,
  linesOf,
  sidesApart,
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
} = require('./pdf-tables');

const MAX_ITEMS = 20_000;
const LARGER = 1.12; // a heading's size, in sizes of the text
const EDGE_LINES = 3; // where headers and footers are, at the top and bottom
const MAX_CARRIED = 400; // characters of a sentence taken over a page

const LIST_ITEM = /^(?:[•‣◦▪●○■–—*-]|\(?(?:\d{1,2}|[a-z])[.)])\s+\S/;
// "Table 2. Limits of the Premium policy, in euros."
const CAPTION =
  /^(?:table|tab\.|schedule|exhibit|annex|appendix)\s+[\dA-Z][\w.-]*[.:)]?(?:\s+\S|$)/i;
const NOTE = /^(?:[*†‡§¹²³]|\(?[\da-z]\)\s|\d\s+\p{L}|(?:notes?|source)\b)/iu;
const MAX_ABOVE = 3; // lines above a table that can be taken for its rows
const MAX_NOTES = 4; // lines of notes under a table at the end of a page
const MAX_PIECES = 6; // times that lines close together are taken apart
const MAX_BETWEEN = 2; // pages put between the two parts of a table
const KEYED = /^[^:.!?]{1,60}:\s+\S/;
const ENDS = /[.!?:;…]["'”’)\]]*$/;

/** The most frequent key, by the number of characters. */
function mostChars(lines, keyOf) {
  const chars = new Map();
  for (const line of lines) {
    const key = keyOf(line);
    chars.set(key, (chars.get(key) || 0) + line.text.length);
  }
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The lines of a page in the order of its text, as a reader meets them. */
function textLines(items) {
  const lines = [];
  let line = null;
  items.forEach(({ str, transform, width, fontName, hasEOL }, index) => {
    if (str.trim()) {
      const [, , c, d, x, y] = transform;
      const size = Math.hypot(c, d);
      const same =
        line &&
        Math.abs(line.y - y) <= 0.5 * Math.max(line.size, size) &&
        x >= line.end - size;
      if (!same) {
        line = { y, x, size, end: x, raw: '', fonts: new Set(), items: [] };
        line.sizes = new Map();
        lines.push(line);
      } else if (x - line.end > 0.15 * size) line.raw += ' ';
      line.fonts.add(fontName);
      line.sizes.set(size, (line.sizes.get(size) || 0) + str.length);
      line.size = Math.max(line.size, size);
      line.end = x + width;
      line.items.push(index);
    }
    if (line) line.raw += str + (hasEOL ? ' ' : '');
  });
  for (const l of lines) {
    l.text = collapse(l.raw);
    // One large symbol doesn't make a line large
    l.size = [...l.sizes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  }
  return lines.filter((l) => !isDrawn(l.text));
}

const sizeOf = (line) => Math.round(line.size * 2) / 2;
const fontOf = (line) => (line.fonts.size === 1 ? [...line.fonts][0] : null);
const isPageNumber = (row) =>
  row.cells.some(({ text }) =>
    /^page\s+\d+(?:\s*(?:\/|of)\s*\d+)?$/i.test(text),
  );
const masked = (text) => text.toLowerCase().replace(/\d+/g, '#');

/**
 * The lines from the edge of a page inwards that `isRunning` holds for, as
 * far as the last one with more space after it than the text has.
 */
function apart(edge, rows, isRunning) {
  const end = edge.findIndex((line) => !isRunning(line));
  const found = end === -1 ? [...edge] : edge.slice(0, end);
  const step = edge[0]?.top ? 1 : -1;
  while (found.length > 0) {
    const { row } = found[found.length - 1];
    const next = rows[rows.indexOf(row) + step];
    const after = rows[rows.indexOf(row) + 2 * step];
    if (!next || isPageNumber(row)) break;
    const gap = Math.abs(row.y - next.y) / Math.max(row.size, next.size);
    const inside = after
      ? Math.abs(next.y - after.y) / Math.max(next.size, after.size)
      : 0;
    // The last row of a table isn't on two pages without an amount
    const footer = !edge[0].top && !/\d/.test(row.cells.at(-1).text);
    if (gap > 1.3 && gap > (footer ? 1.1 : 1.3) * inside) break;
    found.pop();
  }
  return found;
}

/**
 * The headers and footers: lines at the edge of a page that are at the same
 * height on another page, with the same words. One that differs between
 * parts of the document names the part, so it is kept above the text.
 */
function findRunning(pages) {
  const seen = new Map();
  const edges = pages.map(({ rows }) => {
    const top = rows.slice(0, EDGE_LINES);
    const bottom = rows.slice(-EDGE_LINES).filter((row) => !top.includes(row));
    return [...top, ...bottom].map((row) => ({
      row,
      top: top.includes(row),
      at: Math.round(row.y / 3),
      key: masked(row.cells.map((cell) => cell.text).join(' ')),
    }));
  });
  for (const [page, edge] of edges.entries()) {
    for (const { at, key } of edge) {
      const heights = seen.get(key) || new Map();
      seen.set(key, heights);
      for (const y of [at - 1, at, at + 1]) {
        heights.set(y, (heights.get(y) || new Set()).add(page));
      }
    }
  }
  const alone = /^(?:page\s+)?#(?:\s*(?:\/|of)\s*#)?$/;
  const repeated = ({ key, at }) => seen.get(key).get(at).size > 1;
  // A short line at the top, at one height on most pages, is a header too
  // when each part of the document has only one page
  const firsts = edges.map(([line]) => line);
  const isHeader = (line) =>
    firsts.includes(line) &&
    isTitle(line.row) &&
    !/:$/.test(line.key) &&
    !LIST_ITEM.test(line.key) &&
    /\p{L}{2}/u.test(line.key) &&
    firsts.filter((l) => l && isTitle(l.row) && Math.abs(l.at - line.at) < 2)
      .length >= Math.max(2, pages.length / 2);
  // Only what stands apart from the text: the same first row of a table on
  // two pages, or the same first line, is part of the text
  const running = edges.map((edge, page) => {
    const { rows } = pages[page];
    const isRunning = (line) =>
      repeated(line) ||
      alone.test(line.key) ||
      isPageNumber(line.row) ||
      isHeader(line);
    const top = edge.filter((line) => line.top);
    const bottom = edge.filter((line) => !line.top).reverse();
    return [...apart(top, rows, isRunning), ...apart(bottom, rows, isRunning)];
  });
  const tops = new Map();
  for (const line of running.flat()) {
    if (line.top && !alone.test(line.key) && /\p{L}/u.test(line.key)) {
      const keys = tops.get(line.at) || [];
      tops.set(line.at, keys);
      if (keys[keys.length - 1] !== line.key) keys.push(line.key);
    }
  }
  // Parts follow each other; a title and an author take turns
  const isParts = (keys) =>
    keys?.length > 1 && new Set(keys).size === keys.length;
  pages.forEach((page, i) => {
    page.running = new Map();
    for (const line of running[i]) {
      const names = line.top && isParts(tops.get(line.at));
      page.running.set(line.row, names ? 'names' : 'plain');
    }
  });
}

/** "HOW BIG SHOULD THE SAMPLE BE?", not "SAYGIN, Ö" or "HX-200". */
const isCaps = (text) =>
  !/\p{Ll}|\d|,/u.test(text) && (text.match(/\p{Lu}/gu) || []).length >= 8;

/**
 * Whether a line has its row to itself, or shares it only with another
 * column of the page. The cells of a table come one after the other.
 */
const isAlone = (line, row, beside) =>
  row !== undefined &&
  !beside.includes(row) &&
  row.cells.filter((cell) => cell.end > line.x && cell.x < line.end).length ===
    1;

/**
 * Finds the headings: short lines, on their own, larger than the text or in
 * another font with space above. Their level is by size.
 */
function findHeadings(pages) {
  const all = pages.flatMap((page) => page.lines);
  if (all.length === 0) return;
  const body = mostChars(all, sizeOf);
  const bodyFont = mostChars(
    all.filter((line) => sizeOf(line) === body),
    fontOf,
  );
  const candidates = [];
  for (const { lines, rowOf } of pages) {
    lines.forEach((line, i) => {
      const { text } = line;
      const row = rowOf(line);
      const beside = [lines[i - 1], lines[i + 1]].map((l) => l && rowOf(l));
      const own = isAlone(line, row, beside);
      const larger = line.size >= LARGER * body && own;
      const above = lines[i - 1];
      const below = lines[i + 1];
      const gap = above ? (above.y - line.y) / line.size : Infinity;
      const apart = gap > 1.5 || gap < 0; // below 0: the top of a column
      const other = fontOf(line) !== null && fontOf(line) !== bodyFont;
      const caps = isCaps(text);
      const styled =
        (other || caps) &&
        line.size >= 0.95 * body &&
        own &&
        (apart || candidates.includes(above)) &&
        (!below ||
          (other ? fontOf(below) !== fontOf(line) : !isCaps(below.text)) ||
          candidates.includes(above));
      if (
        !row?.level ||
        !(larger || styled) ||
        !/\p{L}{2}/u.test(text) ||
        words(text) > 14 ||
        text.length > 120 ||
        /[.;,。；，]$/.test(text) ||
        // The rest of a sentence, with a symbol or a word in another font
        (/^\p{Ll}/u.test(text) && line.size < 1.3 * body) ||
        KEYED.test(text) ||
        /^[•●▪◦-]/.test(text) ||
        /^[^\p{L}\d]{0,3}\d[\d.,]*\s*(?:%|€|\$|£|euros?\b|eur\b)/iu.test(text)
      ) {
        return;
      }
      candidates.push(line);
    });
  }
  // A document set in many fonts and sizes gives no headings away
  const chars = (lines) => lines.reduce((n, line) => n + line.text.length, 0);
  if (chars(candidates) > 0.4 * chars(all)) return;
  const sizes = [
    ...new Set(candidates.map(sizeOf).filter((s) => s >= LARGER * body)),
  ].sort((a, b) => b - a);
  for (const line of candidates) {
    const at = sizes.indexOf(sizeOf(line));
    line.level = Math.min(6, (at === -1 ? sizes.length : at) + 1);
  }
}

/** The part of a table that a page ends or starts with, with its lines. */
function edgeRun(page, atEnd) {
  const rows = page.rows.filter((row) => !page.running.has(row));
  if (atEnd) {
    let last = rows.length - 1;
    const run = page.runs.find((r) => r.includes(rows[last]));
    if (run) return run;
    // "Premium policy" as the last line, with its rows on the next page
    last -= 1;
    const above = page.runs.find((r) => r.includes(rows[last]));
    const line = rows[last + 1];
    const names =
      above &&
      isTitle(line) &&
      atLeft(line, Math.min(...above.map((l) => l.cells[0].x))) &&
      rows[last].y - line.y <= MAX_ROW_GAP * line.size;
    return names ? [...above, line] : null;
  }
  const run = page.runs.find((r) => r.includes(rows[0]));
  if (run) return run;
  const next = page.runs.find((r) => r[0] === rows[1]);
  // A name for the rows, in a heading's font too when no column names follow
  const styled = page.lines.some(
    (line) => line.level && page.rowOf(line) === rows[0],
  );
  const lead =
    next &&
    rows[0].level &&
    isTitle(rows[0]) &&
    !NOTE.test(rows[0].cells[0].text) &&
    rows[0].y - rows[1].y <= MAX_ROW_GAP * rows[0].size &&
    (!styled ||
      (isAcross(rows[0], 0, [rows[0], ...next]) &&
        hasAmounts(next[0].cells.map((cell) => cell.text))));
  return lead ? [rows[0], ...next] : null;
}

const textRows = (page) => page.rows.filter((row) => !page.running.has(row));

/**
 * The last or first table of a page with only a few lines of text between
 * it and the page break: `{ run, notes }`, where `notes` says that they look
 * like footnotes. None of them may name another table.
 */
function runPastText(page, atEnd) {
  const run = page.runs[atEnd ? page.runs.length - 1 : 0];
  if (!run) return null;
  const rows = textRows(page);
  const between = atEnd
    ? rows.slice(rows.indexOf(run[run.length - 1]) + 1)
    : rows.slice(0, rows.indexOf(run[0]));
  if (between.length === 0 || between.length > MAX_NOTES) return null;
  const { cells, size } = between[0];
  const last = between[between.length - 1].cells.at(-1).text;
  const notes = size < 0.95 * run[0].size || NOTE.test(cells[0].text);
  const names =
    between.some((row) => CAPTION.test(row.cells[0].text)) ||
    page.lines.some(
      (line) => line.level && between.includes(page.rowOf(line)),
    ) ||
    /:$/.test(last) ||
    (!notes && isTitle(between[between.length - 1]));
  return names ? null : { run, notes };
}

/** Whether a page ends in a line that may name the table on the next one. */
function endsInTitle(page) {
  const rows = textRows(page);
  const last = rows[rows.length - 1];
  if (!last) return false;
  // Far under the text: the footer of a page put in from elsewhere
  const above = rows[rows.length - 2];
  if (above && above.y - last.y > 2 * MAX_ROW_GAP * above.size) return false;
  return (
    /:$/.test(last.cells.at(-1).text) ||
    isTitle(last) ||
    CAPTION.test(last.cells[0].text) ||
    page.lines.some((line) => line.level && page.rowOf(line) === last)
  );
}

/**
 * Whether part `i` of a table, with notes or a page between, goes on with
 * it. Column names again may start another policy's table: that one has the
 * same rows, and a part that goes on has others.
 */
function goesOn({ pages, repeated }, i, text) {
  if (!repeated[i]) return true;
  if (text) return false;
  const all = pages.slice(0, i).flat();
  // The names under "Premium policy" can be those under "Standard policy"
  const isGroup = (row) => row[0] && !row.slice(1).some(Boolean);
  const rows = all.slice(all.findLastIndex(isGroup) + 1);
  // "Premium | Theft": the first column names the policy of several rows
  const firsts = rows.map((row) => row[0]);
  const both = new Set(firsts).size < firsts.length;
  const nameOf = (row) =>
    (both ? row.slice(0, 2).join('|') : row[0]).toLowerCase();
  const before = new Set(rows.map(nameOf));
  return !pages[i].some((row) => before.has(nameOf(row)));
}

/**
 * Whether a table with column names of its own at the top of a page is the
 * rest of the one that ended the page before: other rows, with a column more
 * or less, or the same rows, with their other columns.
 */
function isRestOf(table, before) {
  // Column names that an earlier part has start a table of someone else
  const again = (part) => part.header.join() === table.header.join();
  for (let part = before; part; part = part.first) {
    if (again(part)) return false;
  }
  const [first, ...names] = table.header.map((name) => name.toLowerCase());
  const [same, ...known] = before.header.map((name) => name.toLowerCase());
  if (!first || first !== same || names.join() === known.join()) return false;
  const shared = names.filter((name) => name && known.includes(name)).length;
  const rowsOf = ({ rows }) => rows.map((row) => row[0].toLowerCase());
  const rows = rowsOf(before);
  const both = rowsOf(table).filter((name) => rows.includes(name)).length;
  return shared > 0 ? both === 0 : both === table.rows.length;
}

/**
 * Where some lines are among a page's items, or null when more of the page
 * than those lines is there.
 */
function placeOf(page, rows) {
  const indexes = (lines) =>
    lines.flatMap((row) => row.pieces.map((p) => p.index));
  const at = new Set(indexes(rows));
  // A page's footer can be anywhere in the order of its text
  const running = new Set(indexes([...page.running.keys()]));
  let from = Math.min(...at);
  let to = Math.max(...at) + 1;
  // The bars before its first cell and after its last one
  const isBar = (i) => /^[\s:|]*$/.test(page.items[i]?.str ?? 'end');
  while (isBar(from - 1)) from--;
  while (isBar(to)) to++;
  let others = 0;
  for (let i = from; i < to; i++) {
    const { str } = page.items[i];
    const isText = /[^:\s]/.test(str) && !isDrawn(str);
    if (!at.has(i) && !running.has(i) && isText) {
      others += 1;
    }
  }
  return others <= at.size / 4 ? { from, to } : null;
}

const middle = (numbers) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

const hasValue = (cell) => /\d/.test(cell.text) && !/^\d{4}$/.test(cell.text);

/**
 * Two tables right under each other, apart: with more space above them than
 * rows have, lines without amounts are the second one's title and column
 * names. As one table, its amounts would get the first one's column names.
 */
function apartAtNames(run) {
  const gaps = run.slice(1).map((row, i) => run[i].y - row.y);
  const amounts = run.map((row) => row.cells.slice(1).some(hasValue));
  const wide = 1.3 * middle(gaps);
  for (let at = 2; at < run.length - 2; at++) {
    if (gaps[at - 1] < wide || !amounts[at - 1] || !amounts[at - 2]) continue;
    // A title can have an amount too: "Lake Ann | at the start: | 6.0 tons"
    const next = run[at + 1];
    const isTitle =
      gaps[at] >= wide &&
      run[at].cells.length <= next.cells.length / 2 &&
      !next.cells.some(hasValue);
    let end = isTitle ? at + 1 : at;
    while (end < run.length && !run[end].cells.some(hasValue)) end++;
    const names = end > at && end - at <= MAX_ABOVE && run[end - 1];
    if (!names || names.cells.length < 3) continue;
    if (!amounts[end] || !amounts[end + 1]) continue;
    return [run.slice(0, at), ...apartAtNames(run.slice(at))];
  }
  return [run];
}

/** Finds the tables, those that go on over pages first, as a whole. */
function findTables(pages) {
  for (const page of pages) {
    page.tables = [];
    page.runs = page.runs.flatMap(apartAtNames);
  }
  const done = new Set();
  // `dry`: only whether it reads; `least`: columns that it must have
  const add = (parts, { dry = false, least = 2 } = {}) => {
    const addAll = (some, cut) => addTable(some, { cut, dry, least });
    if (addAll(parts)) return true;
    // Lines close to a table are in its run: a title or the end of a
    // paragraph above it, a source or a page's footer under it
    const ended = parts.map((part) => ({
      ...part,
      run: withoutFoot(part.run),
    }));
    if (addAll(ended)) return true;
    const usual = middle(ended[0].run.map((line) => line.cells.length));
    const odd = (line) => line && line.cells.length < usual;
    for (let above = 0; above <= MAX_ABOVE; above++) {
      if (above > 0 && !odd(ended[0].run[above - 1])) break;
      for (let under = above === 0 ? 1 : 0; under <= MAX_ABOVE; under++) {
        const cut = ended.map((part, i) => {
          const to = part.run.length - (i === ended.length - 1 ? under : 0);
          return { ...part, run: part.run.slice(i === 0 ? above : 0, to) };
        });
        const { run } = ended[ended.length - 1];
        if (under > 0 && !odd(run[run.length - under])) break;
        if (cut.some((part) => part.run.length === 0)) break;
        if (addAll(cut, above > 0)) return true;
      }
    }
    return false;
  };
  const reads = (parts) => add(parts, { dry: true });
  const addTable = (parts, { cut = false, dry, least }) => {
    const table = readTable(parts.map(({ run }) => run));
    if (!table || table.header.length < least) return false;
    // A piece without column names may be cut off from them
    if (least > 2 && !table.header.some(Boolean)) return false;
    // "Limit | Excess | Limit | Excess": the lines above say whose they are
    const names = table.header.filter(Boolean);
    if (cut && new Set(names).size < names.length) return false;
    if (table.skipped) {
      const [{ run, ...first }, ...rest] = parts;
      parts = [{ ...first, run: run.slice(table.skipped) }, ...rest];
    }
    // Lines with units stay text, under the table
    if (table.under?.length > 0) {
      const [{ run, ...first }, ...rest] = parts;
      const rows = run.filter((row) => !table.under.includes(row));
      parts = [{ ...first, run: rows }, ...rest];
    }
    if (parts.some((p, i) => p.apart && !goesOn(table, i, p.text)))
      return false;
    const places = parts.map(({ page, run }) => placeOf(page, run));
    if (places.includes(null)) return false;
    if (dry) return true;
    let whole = null; // the table on its first page
    parts.forEach(({ page, run }, i) => {
      for (const row of run) done.add(row);
      page.tables.push({
        ...places[i],
        run,
        header: table.header,
        unnamed: table.header.every((name) => name === '') && table.skipped > 0,
        rows: table.pages[i],
        group: table.groups[i],
        first: whole,
      });
      whole ??= page.tables[page.tables.length - 1];
    });
    return true;
  };
  // Tables right under each other: apart where the most space is
  const addPieces = (page, run, depth = 0) => {
    // A piece in two columns can be any list
    const least = depth === 0 ? 2 : 3;
    if (run.length < 3 || add([{ page, run }], { least })) return;
    if (depth === MAX_PIECES) return;
    const gaps = run.slice(1).map((row, i) => run[i].y - row.y);
    const widest = Math.max(...gaps);
    if (widest < 1.3 * middle(gaps)) return;
    const at = gaps.indexOf(widest) + 1;
    addPieces(page, run.slice(0, at), depth + 1);
    addPieces(page, run.slice(at), depth + 1);
  };
  for (let i = 0; i < pages.length - 1; i++) {
    const edge = edgeRun(pages[i], true);
    const noted = edge ? null : runPastText(pages[i], true)?.run;
    const start = edge || noted;
    if (!start || start.some((row) => done.has(row))) continue;
    const parts = [{ page: pages[i], run: start }];
    for (let n = i + 1; n < pages.length; n++) {
      let next = edgeRun(pages[n], false);
      const under = next ? null : runPastText(pages[n], false);
      // After a sentence, column names start a table of their own
      const text = under !== null && !under.notes;
      if (under && parts.length === 1) next = under.run;
      if (!next) {
        // A page put between the two parts, without a table of its own
        const between = n - i <= MAX_BETWEEN && parts.length === 1;
        if (
          between &&
          pages[n].rows.length > 0 &&
          pages[n].runs.length === 0 &&
          !endsInTitle(pages[n])
        ) {
          continue;
        }
        break;
      }
      // "Report | Page 2" alone is no row
      const { cells } = next[0];
      if (next.length === 1 && !cells.slice(1).some(hasValue)) break;
      const apart = parts.length === 1 && Boolean(noted || under || n > i + 1);
      parts.push({ page: pages[n], run: next, apart, text });
      const rows = pages[n].rows.filter((row) => !pages[n].running.has(row));
      if (!next.includes(rows[rows.length - 1])) break;
    }
    // The longest part of it that reads as one table, found by halving: in
    // a long document, most pages can end and start in lines like a table's
    if (parts.length === 1 || !reads(parts.slice(0, 2))) continue;
    let good = 2;
    let bad = parts.length + 1;
    let half = parts.length;
    while (bad - good > 1) {
      if (reads(parts.slice(0, half))) good = half;
      else bad = half;
      half = Math.floor((good + bad) / 2);
    }
    add(parts.slice(0, good));
  }
  for (const page of pages) {
    for (const run of page.runs) {
      if (run.some((row) => done.has(row))) continue;
      addPieces(page, run);
    }
    page.tables.sort((a, b) => a.from - b.from);
  }
}

/**
 * The lines at the end of a paragraph that name the table under it, with
 * more space above them than lines have: "Standard policy", or "Table 2.
 * Limits of the Premium policy." on a few lines.
 */
function titleLines(block, table, page) {
  if (block?.type !== 'text' || block.named) return [];
  const { lines } = block;
  let from = lines.length - 1;
  // A caption on several lines, down to its date
  for (let i = from; i >= 0 && from - i < 8; i--) {
    if (CAPTION.test(lines[i].text)) return lines.slice(i);
    if (i === 0 || (lines[i - 1].y - lines[i].y) / lines[i].size > 1.5) break;
  }
  const row = page.rowOf(lines[from]);
  const near =
    row?.level && row.y - table.run[0].y <= 2 * MAX_ROW_GAP * row.size;
  if (!near) return [];
  // "HEAD)" under the second text of a line, "Lamb and Mutton | (1000"
  const over = from > 0 && page.rowOf(lines[from - 1]);
  const isRest =
    over &&
    over.y - row.y <= 1.5 * row.size &&
    over.cells
      .slice(1)
      .some(({ x }) => Math.abs(x - row.cells[0].x) < 0.2 * row.size);
  if (!isRest && isTitle(row) && row.cells[0].text === lines[from].text) {
    return lines.slice(from);
  }
  while (
    from > 0 &&
    !CAPTION.test(lines[from].text) &&
    (lines[from - 1].y - lines[from].y) / lines[from].size <= 1.5
  ) {
    from -= 1;
  }
  const title = lines.slice(from);
  const text = title.map((line) => line.text).join(' ');
  if (title.length > (words(text) <= 14 ? 8 : 3)) return [];
  if (CAPTION.test(text)) return title;
  return words(text) <= 14 && !/[.!?,;:]$/.test(text) ? title : [];
}

/**
 * A title's lines as one text. A narrow cell can cut a word in two without
 * a hyphen: "Fl" and "ue Cured", when the page has "Flue" elsewhere.
 */
function titleOf(title, lines) {
  const known = new Set(
    lines
      .filter((line) => !title.includes(line))
      .flatMap((line) => line.text.match(/\p{L}+/gu) || []),
  );
  return title
    .reduce((text, { text: next }) => {
      const [end] = text.match(/\p{L}+$/u) || [];
      const [start] = next.match(/^\p{Ll}+/u) || [];
      const isCut =
        end &&
        start &&
        known.has(end + start) &&
        !(known.has(end) && known.has(start));
      return isCut ? text + next : `${text} ${next}`;
    }, '')
    .trim();
}

/** The lines right above a table whose text is among that of the table. */
function labelsOver({ from, to, run }, page) {
  const [{ y, size, cells }] = run;
  return page.lines.filter((line) => {
    const [first] = line.items;
    const row = page.rowOf(line);
    return (
      from <= first &&
      first < to &&
      row?.cells.length === 1 &&
      !run.includes(row) &&
      !page.running.has(row) &&
      row.y > y &&
      row.y - y <= 1.5 * size &&
      row.cells[0].x > cells[0].end
    );
  });
}

/** The blocks of a page, in the order of its text. */
function blocksOf(page) {
  const blocks = [];
  const late = [];
  const labels = new Set();
  let paragraph = null;
  let above = null;
  for (const line of page.lines) {
    const first = line.items[0];
    const running = page.running.get(page.rowOf(line));
    // A line that isn't the table's can be among its text
    const row = page.rowOf(line);
    const table = page.tables.find(
      (t) => t.from <= first && first < t.to && (!row || t.run.includes(row)),
    );
    if (table && !running) {
      if (!table.placed) {
        table.placed = true;
        const title = blocks[blocks.length - 1];
        // Lines right above rows without column names may be those names
        const named = table.unnamed ? [] : titleLines(title, table, page);
        if (named.length > 0) {
          title.lines.splice(-named.length);
          if (title.lines.length === 0) blocks.pop();
          // A name says nothing of its table, with or without a full stop
          const text = titleOf(named, page.lines);
          table.title = text.replace(/\.$/, '');
          // "Hours ahead" over the column names, drawn with the table
          for (const label of labelsOver(table, page)) {
            table.title += ` ${label.text}`;
            labels.add(label);
          }
        }
        blocks.push({ type: 'table', table });
      }
      paragraph = null;
      above = null;
      continue;
    }
    if (labels.has(line)) continue;
    if (running && !line.level) {
      if (running === 'plain') late.push(line.text);
      else blocks.push({ type: 'text', lines: [line], named: true });
      continue;
    }
    if (line.level) {
      const last = blocks[blocks.length - 1];
      // A heading on two lines
      if (
        last?.type === 'heading' &&
        above?.level === line.level &&
        fontOf(above) === fontOf(line) &&
        above.y > line.y &&
        above.y - line.y <= 1.5 * line.size
      ) {
        last.text += ` ${line.text}`;
      } else {
        blocks.push({ type: 'heading', level: line.level, text: line.text });
      }
      paragraph = null;
    } else {
      const gap = above ? (above.y - line.y) / line.size : 0;
      if (!paragraph || gap > 2) {
        paragraph = { type: 'text', lines: [] };
        blocks.push(paragraph);
      }
      paragraph.lines.push(line);
    }
    above = line;
  }
  return { blocks, late };
}

/** "cover-" and "age" as "coverage", other lines with a space. */
const joined = (a, b) =>
  /\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`;

/** A block's text, with each item of a list or "label: value" on its line. */
function textOf(block, right) {
  const texts = block.lines.map((line) => line.text);
  // Under a list, a line that had room for the next word was its last
  const ended = (i) => {
    const line = block.lines[i - 1];
    const next = texts[i].split(' ')[0].length + 1;
    return (
      /^\p{Lu}/u.test(texts[i]) && line.end + 0.6 * line.size * next < right
    );
  };
  const keyed = texts.filter((text) => KEYED.test(text)).length > 1;
  const starts = (text) => LIST_ITEM.test(text) || (keyed && KEYED.test(text));
  const out = [];
  for (const [i, text] of texts.entries()) {
    const list = out.length > 0 && LIST_ITEM.test(out[out.length - 1]);
    if (out.length === 0 || starts(text) || (list && ended(i))) out.push(text);
    else out[out.length - 1] = `${out[out.length - 1]} ${text}`;
  }
  return out.map((text) => text.replace(/^[•‣◦▪●○■]\s+/, '- '));
}

const isList = (lines) => lines.length > 0 && LIST_ITEM.test(lines[0]);

/**
 * The pages of a PDF as Markdown.
 * @param {Array<Array<{str: string, transform: number[], width: number, fontName?: string, hasEOL?: boolean}>|null>} pageItems -
 *   The text items of each page, from pdf.js's getTextContent, or null for an
 *   empty page. A page without text that isn't empty may be a scan
 * @returns {Array<{markdown: string, headings: boolean, continuesTable?: true}|null>}
 *   Null for a page with nothing to keep: its plain text says as much.
 *   `continuesTable` when it goes on with the table of the page before
 */
function pagesAsMarkdown(pageItems) {
  // An empty page has nothing between the pages around it
  const read = readPages(pageItems.filter(Boolean));
  return pageItems.map((items) => (items ? read.shift() : null));
}

function readPages(pageItems) {
  const isKnown = (items) =>
    items.length <= MAX_ITEMS && items.every((item) => item.transform);
  const colons = new Set(pageItems.filter(isKnown).flatMap(colonLines));
  const pages = pageItems.map((items) => {
    const known = isKnown(items);
    const rows = known ? sidesApart(linesOf(items, colons)) : [];
    const byItem = new Map();
    for (const row of rows) {
      for (const { index } of row.pieces) byItem.set(index, row);
    }
    return {
      items,
      rows,
      runs: runsOf(rows),
      lines: known ? textLines(items) : [],
      rowOf: (line) => byItem.get(line.items[0]),
    };
  });
  findRunning(pages);
  // Headers and footers are in no table, however close
  for (const page of pages) {
    page.runs = page.runs
      .map((run) => run.filter((row) => !page.running.has(row)))
      .filter((run) => run.length > 0);
  }
  findHeadings(pages);
  findTables(pages);

  const right = pages
    .flatMap((page) => page.lines)
    .reduce((most, line) => Math.max(most, line.end), 0);
  const inParts = pages.some((page) =>
    [...page.running.values()].includes('names'),
  );
  // The part named in the header is above the headings of the page
  if (inParts) {
    for (const line of pages.flatMap((page) => page.lines)) {
      if (line.level) line.level = Math.min(6, line.level + 1);
    }
  }
  let path = [];
  let ended = null; // the table that the page before ended with
  let before = null; // how the page before ended: { lead, tail }
  const out = pages.map((page) => {
    // What a page without text holds is not known, so nothing goes on over it
    if (page.lines.length === 0) {
      path = [];
      before = null;
      ended = null;
      return null;
    }
    const { blocks, late } = blocksOf(page);
    // The rest of a table comes under the headings of its first part
    const start = blocks.find((block) => block.type !== 'text');
    if (
      ended &&
      start === blocks[0] &&
      start?.type === 'table' &&
      !start.table.first &&
      !start.table.title &&
      isRestOf(start.table, ended)
    ) {
      start.table.first = ended;
      start.table.group ||= ended.lastGroup;
    }
    const bottom = blocks[blocks.length - 1];
    ended = bottom?.type === 'table' ? bottom.table : null;
    if (ended) {
      const isGroup = (row) => !row.slice(1).some(Boolean);
      ended.lastGroup = ended.rows.findLast(isGroup)?.[0] || ended.group;
    }
    if (start?.type === 'table' && start.table.first?.path) {
      path = start.table.first.path;
    }
    const headings = path.map((h) => ({ ...h }));
    const result = { headings, parts: [], plain: true };
    if (path.length > 0) result.plain = false;
    const add = (text) => result.parts.push(text);
    let lead = null;
    let last = null;
    let empty = null; // a heading with nothing under it yet
    blocks.forEach((block, i) => {
      if (block.type === 'heading') {
        const at = path.findIndex((h) => h.text === block.text);
        lead = null;
        last = null;
        // The title of the document or part, again at the top of a page
        if (at !== -1 && i <= 1 && path[at].level === block.level) return;
        if (empty && empty.level >= block.level) add(empty.text);
        path = path.filter((h) => h.level < block.level);
        path.push({ level: block.level, text: block.text });
        empty = block;
        add(`${'#'.repeat(block.level)} ${block.text}`);
        result.plain = false;
        return;
      }
      empty = null;
      if (block.type === 'table') {
        const { table } = block;
        const from = table.first;
        table.path = path;
        if (from) result.continuesTable = true;
        const title = table.title || from?.title;
        table.title = title;
        const rows = table.group
          ? [
              [table.group, ...table.header.slice(1).map(() => '')],
              ...table.rows,
            ]
          : table.rows;
        // A long title without "Table 1" looks like a sentence: mark it
        const marked =
          title &&
          words(title) > 7 &&
          !CAPTION.test(title) &&
          !/[*_|:]/.test(title);
        if (title) add(marked ? `**${title}**` : title);
        if (rows.length > 0) add(markdownTable(table.header, rows));
        result.plain = false;
        lead = null;
        last = null;
        return;
      }
      const lines = textOf(block, right);
      if (block.named) {
        const name = lines.join(' ').replace(/^\d+\s+|\s+\d+$/g, '');
        const known = path.some((h) => h.text === name);
        if (!known) result.part = [result.part, name].filter(Boolean).join(' ');
        return;
      }
      const list = isList(lines);
      if (last === null && result.parts.length === 0 && before) {
        if (list && before.lead) {
          add(before.lead);
          lead = before.lead;
        }
        const goesOn = /^[\p{Ll}\d€$£(]/u.test(lines[0]) && !list;
        if (goesOn && before.tail) {
          const rest = /^.*?[.!?](?=\s|$)/s.exec(lines[0])?.[0] || lines[0];
          if (rest.length + before.tail.length <= MAX_CARRIED) {
            before.finish(rest);
            lines[0] = joined(before.tail, lines[0]);
            result.plain = false;
          }
        }
      }
      if (lines.length > 1 || (list && before?.lead)) result.plain = false;
      const end = lines[lines.length - 1];
      if (!list) lead = null;
      if (/:$/.test(end)) lead = end.split(/(?<=[.!?])\s+/).pop();
      else if (!list && isList(lines.slice(1)) && /:$/.test(lines[0])) {
        lead = lines[0].split(/(?<=[.!?])\s+/).pop();
      }
      last = end;
      add(lines.join('\n'));
    });
    const index = result.parts.length - 1;
    const tail =
      last && !ENDS.test(last) && words(last) > 3
        ? last.split(/(?<=[.!?])\s+/).pop()
        : null;
    before = {
      lead,
      tail,
      finish: (rest) => {
        result.parts[index] = joined(result.parts[index], rest);
        result.plain = false;
      },
    };
    // A heading at the end of the page has its text on the next one
    if (empty) add(empty.text);
    if (late.length > 0) add(late.join('\n'));
    return result;
  });

  return out.map((result) => {
    if (!result || (result.plain && !result.part)) return null;
    const above = result.headings.map(
      (h) => `${'#'.repeat(h.level)} ${h.text}`,
    );
    if (result.part) above.unshift(`# ${result.part}`);
    return {
      markdown: [...above, ...result.parts].join('\n\n'),
      headings: above.length > 0 || result.parts.some((p) => /^#+ /.test(p)),
      ...(result.continuesTable && { continuesTable: true }),
    };
  });
}

module.exports = { pagesAsMarkdown };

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
  linesOf,
  runsOf,
  readTable,
  isTitle,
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
  return lines;
}

const sizeOf = (line) => Math.round(line.size * 2) / 2;
const fontOf = (line) => (line.fonts.size === 1 ? [...line.fonts][0] : null);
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
    if (!next) break;
    const gap = Math.abs(row.y - next.y) / Math.max(row.size, next.size);
    const inside = after
      ? Math.abs(next.y - after.y) / Math.max(next.size, after.size)
      : 0;
    if (gap > 1.3 && gap > 1.3 * inside) break;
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
  // Only what stands apart from the text: the same first row of a table on
  // two pages, or the same first line, is part of the text
  const running = edges.map((edge, page) => {
    const { rows } = pages[page];
    const isRunning = (line) => repeated(line) || alone.test(line.key);
    const top = edge.filter((line) => line.top);
    const bottom = edge.filter((line) => !line.top).reverse();
    return [...apart(top, rows, isRunning), ...apart(bottom, rows, isRunning)];
  });
  const tops = new Map();
  for (const line of running.flat()) {
    if (line.top && repeated(line) && /\p{L}/u.test(line.key)) {
      tops.set(line.at, (tops.get(line.at) || new Set()).add(line.key));
    }
  }
  pages.forEach((page, i) => {
    page.running = new Map();
    for (const line of running[i]) {
      const names = line.top && tops.get(line.at)?.size > 1;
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
      const larger = line.size >= LARGER * body;
      const above = lines[i - 1];
      const below = lines[i + 1];
      const gap = above ? (above.y - line.y) / line.size : Infinity;
      const apart = gap > 1.5 || gap < 0; // below 0: the top of a column
      const other = fontOf(line) !== null && fontOf(line) !== bodyFont;
      const caps = isCaps(text);
      const styled =
        (other || caps) &&
        line.size >= 0.95 * body &&
        isAlone(
          line,
          row,
          [above, below].map((l) => l && rowOf(l)),
        ) &&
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
  const lead =
    next &&
    rows[0].level &&
    rows[0].cells.length === 1 &&
    rows[0].y - rows[1].y <= MAX_ROW_GAP * rows[0].size &&
    !page.lines.some((line) => line.level && page.rowOf(line) === rows[0]);
  return lead ? [rows[0], ...next] : null;
}

/** Where some lines are among a page's items, or null when not in one place. */
function placeOf(page, rows) {
  const at = new Set(rows.flatMap((row) => row.pieces.map((p) => p.index)));
  const from = Math.min(...at);
  const to = Math.max(...at) + 1;
  for (let i = from; i < to; i++) {
    if (!at.has(i) && page.items[i].str.trim()) return null;
  }
  return { from, to };
}

/** Finds the tables, those that go on over pages first, as a whole. */
function findTables(pages) {
  for (const page of pages) page.tables = [];
  const done = new Set();
  const add = (parts) => {
    const table = readTable(parts.map(({ run }) => run));
    if (!table) return false;
    const places = parts.map(({ page, run }) => placeOf(page, run));
    if (places.includes(null)) return false;
    let whole = null; // the table on its first page
    parts.forEach(({ page, run }, i) => {
      for (const row of run) done.add(row);
      page.tables.push({
        ...places[i],
        run,
        header: table.header,
        rows: table.pages[i],
        group: table.groups[i],
        first: whole,
      });
      whole ??= page.tables[page.tables.length - 1];
    });
    return true;
  };
  for (let i = 0; i < pages.length - 1; i++) {
    const start = edgeRun(pages[i], true);
    if (!start || start.some((row) => done.has(row))) continue;
    const parts = [{ page: pages[i], run: start }];
    for (let n = i + 1; n < pages.length; n++) {
      const next = edgeRun(pages[n], false);
      if (!next) break;
      parts.push({ page: pages[n], run: next });
      const rows = pages[n].rows.filter((row) => !pages[n].running.has(row));
      if (!next.includes(rows[rows.length - 1])) break;
    }
    // The longest part of it that reads as one table
    while (parts.length > 1 && !add(parts)) parts.pop();
  }
  for (const page of pages) {
    for (const run of page.runs) {
      if (run.some((row) => done.has(row))) continue;
      if (!add([{ page, run }]) && run.length > 3 && isTitle(run[0])) {
        // The first line may be a title close above the table
        if (run[0].cells[0].x <= run[1].cells[0].x) {
          add([{ page, run: run.slice(1) }]);
        }
      }
    }
    page.tables.sort((a, b) => a.from - b.from);
  }
}

/** The blocks of a page, in the order of its text. */
function blocksOf(page) {
  const blocks = [];
  const late = [];
  let paragraph = null;
  let above = null;
  for (const line of page.lines) {
    const first = line.items[0];
    const table = page.tables.find((t) => t.from <= first && first < t.to);
    if (table) {
      if (!table.placed) {
        table.placed = true;
        const title = blocks[blocks.length - 1];
        // "City line" above the table names it
        if (title?.type === 'text' && above && page.rowOf(above)) {
          const row = page.rowOf(above);
          const near = row.y - table.run[0].y <= 2 * MAX_ROW_GAP * row.size;
          if (near && isTitle(row) && row.cells[0].text === above.text) {
            title.lines.pop();
            if (title.lines.length === 0) blocks.pop();
            table.title = above.text;
          }
        }
        blocks.push({ type: 'table', table });
      }
      paragraph = null;
      above = null;
      continue;
    }
    const running = page.running.get(page.rowOf(line));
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
  const pages = pageItems.map((items) => {
    const known =
      items.length <= MAX_ITEMS && items.every((item) => item.transform);
    const rows = known ? linesOf(items) : [];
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
  findHeadings(pages);
  findTables(pages);

  const right = pages
    .flatMap((page) => page.lines)
    .reduce((most, line) => Math.max(most, line.end), 0);
  let path = [];
  let before = null; // how the page before ended: { lead, tail }
  const out = pages.map((page) => {
    // What a page without text holds is not known, so nothing goes on over it
    if (page.lines.length === 0) {
      path = [];
      before = null;
      return null;
    }
    const { blocks, late } = blocksOf(page);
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
        if (from) result.continuesTable = true;
        const title = table.title || from?.title;
        table.title = title;
        const rows = table.group
          ? [
              [table.group, ...table.header.slice(1).map(() => '')],
              ...table.rows,
            ]
          : table.rows;
        if (title) add(title);
        if (rows.length > 0) add(markdownTable(table.header, rows));
        result.plain = false;
        lead = null;
        last = null;
        return;
      }
      const lines = textOf(block, right);
      if (block.named) {
        add(lines.join('\n'));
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
    if (!result || result.plain) return null;
    const above = result.headings.map(
      (h) => `${'#'.repeat(h.level)} ${h.text}`,
    );
    return {
      markdown: [...above, ...result.parts].join('\n\n'),
      headings: above.length > 0 || result.parts.some((p) => /^#+ /.test(p)),
      ...(result.continuesTable && { continuesTable: true }),
    };
  });
}

module.exports = { pagesAsMarkdown };

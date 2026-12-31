"use strict";

/**
 * Reads a folder into passages. The file types and their handling follow
 * the rag-pipeline-utils loaders that `rag-pipeline ingest` uses: Markdown
 * and Word (.docx) by section, each passage starting with the headings above
 * it, HTML as its visible text (by section when it has tables), CSV one
 * passage per row with the column names, plain text as is, and PDF one page at a time (each
 * passage keeps its page); prose without headings is split into
 * sentence chunks of up to 500 characters with the library's
 * ChunkingEngine. Tables in HTML, Word and PDF files become Markdown
 * tables, so an amount keeps its row and column. Other files are skipped.
 */

const fs = require("fs");
const path = require("path");
const { ChunkingEngine, chunkMarkdown } = require("./library");
const { csvPassages, csvDelimiter, tableMarkdown } = require("./tables");
const { inspectPages } = require("./pdf-page-content");
const { pagesAsMarkdown } = require("./pdf-structure");

const SUPPORTED_EXTENSIONS = [
  ".md",
  ".markdown",
  ".html",
  ".htm",
  ".csv",
  ".txt",
  ".pdf",
  ".docx",
];
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git"]);
const MAX_TEXT_LENGTH = 1_000_000;

const chunker = new ChunkingEngine({ strategy: "sentence", maxLen: 500 });
const chunk = (text) => chunker.chunk(text);

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === "#") {
      const n =
        code[1].toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/**
 * Plain text of HTML: tags removed and entities decoded, so "don&#39;t"
 * reads as "don't" for the negation check. Passages are text for search,
 * so a `<` or `>` left by a nested or broken tag (such as `<<b>script>`) or
 * produced by decoding is dropped too.
 */
function plainText(html) {
  return decodeEntities(stripTags(html)).replace(/[<>]/g, " ");
}

// The scans below find each closer with indexOf or a one-pass search
// instead of a lazy regex, so they take time linear in the length of the
// text even when openers have no closer.

/** Each `<...>` replaced by a space; a `<` with no `>` after it is kept. */
function stripTags(html) {
  let out = "";
  let pos = 0;
  for (;;) {
    const open = html.indexOf("<", pos);
    if (open === -1) break;
    const close = html.indexOf(">", open + 1);
    if (close === -1) break;
    out += html.slice(pos, open) + " ";
    pos = close + 1;
  }
  return out + html.slice(pos);
}

/** Each `<!-- ... -->` replaced by a space. */
function stripComments(html) {
  let out = "";
  let pos = 0;
  for (;;) {
    const open = html.indexOf("<!--", pos);
    if (open === -1) break;
    const close = html.indexOf("-->", open + 4);
    if (close === -1) break;
    out += html.slice(pos, open) + " ";
    pos = close + 3;
  }
  return out + html.slice(pos);
}

const HIDDEN_CLOSERS = {
  script: /<\/script\s*>/gi,
  style: /<\/style\s*>/gi,
  noscript: /<\/noscript\s*>/gi,
  template: /<\/template\s*>/gi,
};

/** Each script, style, noscript or template element replaced by a space. */
function stripHidden(html) {
  const opener = /<(script|style|noscript|template)\b/gi;
  const unclosed = new Set();
  let out = "";
  let pos = 0;
  let open;
  while ((open = opener.exec(html)) !== null) {
    const name = open[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const closer = HIDDEN_CLOSERS[name];
    closer.lastIndex = opener.lastIndex;
    const close = closer.exec(html);
    if (close === null) {
      // No closer after this opener, so none after a later one either.
      unclosed.add(name);
      continue;
    }
    out += html.slice(pos, open.index) + " ";
    pos = closer.lastIndex;
    opener.lastIndex = pos;
  }
  return out + html.slice(pos);
}

/** The text between the first `<body ...>` and the last `</body>`, or null. */
function bodyOf(html) {
  const open = /<body/i.exec(html);
  if (open === null) return null;
  const start = html.indexOf(">", open.index + 5);
  if (start === -1) return null;
  const closer = /<\/body>/gi;
  closer.lastIndex = start + 1;
  let end = -1;
  let close;
  while ((close = closer.exec(html)) !== null) end = close.index;
  return end === -1 ? null : html.slice(start + 1, end);
}

/** The HTML of a document that is visible: no head, scripts or styles. */
const visibleHtml = (html) => stripHidden(stripComments(bodyOf(html) ?? html));
const inline = (html) => plainText(html).replace(/\s+/g, " ").trim();

/** Visible text of an HTML document: no head, scripts, styles or tags. */
const htmlText = (html) => inline(visibleHtml(html));

/** The number an attribute such as colspan gives, or 1. */
function spanOf(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*["']?(\\d{1,5})`, "i").exec(tag);
  if (!match) return 1;
  // rowspan="0" goes on to the end of the table
  return Number(match[1]) || (name === "rowspan" ? Infinity : 1);
}

/**
 * The rows and caption of a table without tables in it, from its HTML.
 * Reads the tags one by one, so a missing `</td>` or `</tr>` is no problem.
 */
function htmlRows(html) {
  const rows = [];
  let caption = "";
  let inHead = false;
  let open = null; // the cell or caption being read: { from, cell? }
  const close = (at) => {
    if (!open) return;
    const text = inline(html.slice(open.from, at));
    if (open.cell) open.cell.text = text;
    else caption = text;
    open = null;
  };
  const tags = /<(\/?)(tr|t[dh]|thead|tbody|tfoot|caption)\b[^<>]*>/gi;
  for (let tag; (tag = tags.exec(html)) !== null; ) {
    const name = tag[2].toLowerCase();
    close(tag.index);
    if (tag[1]) {
      if (name === "thead") inHead = false;
    } else if (name === "tr") rows.push([]);
    else if (name === "td" || name === "th") {
      const cell = {
        text: "",
        header: name === "th" || inHead,
        colSpan: spanOf(tag[0], "colspan"),
        rowSpan: spanOf(tag[0], "rowspan"),
      };
      if (rows.length === 0) rows.push([]);
      rows[rows.length - 1].push(cell);
      open = { from: tags.lastIndex, cell };
    } else if (name === "caption") open = { from: tags.lastIndex };
    else inHead = name === "thead";
  }
  close(html.length);
  return { rows, caption };
}

/**
 * The passages of an HTML page. A page with tables of data is read as
 * Markdown, with its headings and tables; a table that holds a table, a
 * heading or a form lays out the page and is read as text, as HTMLLoader
 * does.
 */
function htmlPassages(raw) {
  const html = visibleHtml(raw);
  const blocks = [];
  let tables = 0;
  let headings = 0;
  // The text between tables, with its headings on lines of their own
  const addText = (part) => {
    const heading = /<h([1-6])\b[^<>]*>/gi;
    let pos = 0;
    for (let open; (open = heading.exec(part)) !== null; ) {
      const closer = new RegExp(`</h${open[1]}\\s*>`, "gi");
      closer.lastIndex = heading.lastIndex;
      const end = closer.exec(part);
      if (!end) break;
      blocks.push(inline(part.slice(pos, open.index)));
      const text = inline(part.slice(heading.lastIndex, end.index));
      if (text) {
        headings += 1;
        blocks.push(`${"#".repeat(Number(open[1]))} ${text}`);
      }
      pos = heading.lastIndex = closer.lastIndex;
    }
    blocks.push(inline(part.slice(pos)));
  };
  const tags = /<(\/?)table\b[^<>]*>/gi;
  let pos = 0;
  let open = null;
  for (let tag; (tag = tags.exec(html)) !== null; ) {
    if (!tag[1]) {
      open = { at: tag.index, from: tags.lastIndex, tag: tag[0] };
      continue;
    }
    if (!open) continue;
    const inside = html.slice(open.from, tag.index);
    const layout =
      /\srole\s*=\s*["']?(?:presentation|none)\b/i.test(open.tag) ||
      /<(?:h[1-6]|form)\b/i.test(inside);
    const { rows, caption } = layout ? { rows: [] } : htmlRows(inside);
    const table = tableMarkdown(rows, caption);
    if (table) {
      addText(html.slice(pos, open.at));
      blocks.push(table);
      tables += 1;
      pos = tags.lastIndex;
    }
    open = null;
  }
  if (tables === 0) return chunk(inline(html));
  addText(html.slice(pos));
  return chunkMarkdown(blocks.filter(Boolean).join("\n\n"), {
    chunkSize: headings > 0 ? 1000 : 500,
  }).map((c) => c.text);
}

/**
 * Markdown by section, as MarkdownLoader chunks it: headings, lists and
 * tables keep their marks, so check_answer can tell what an amount belongs
 * to. Tags are removed and entities decoded; `<https://...>` keeps its URL.
 */
function markdownPassages(markdown) {
  if (!markdown.trim()) return [];
  const text = markdown.replace(/<(https?:\/\/[^\s<>]+)>/gi, "$1");
  return chunkMarkdown(text, { chunkSize: 1000 })
    .map((c) => plainText(c.text).trim())
    .filter(Boolean);
}

/** The text of a mammoth document element and its children. */
function elementText(element) {
  if (element.type === "text") return element.value || "";
  if (element.type === "break" || element.type === "tab") return " ";
  return (element.children || []).map(elementText).join("");
}

/** Heading level 1 to 6 of a paragraph styled "Heading N", else 0. */
function headingLevel(paragraph) {
  const name = paragraph.styleName || paragraph.styleId || "";
  const match = /^heading\s*([1-6])$/i.exec(name.trim());
  return match ? Number(match[1]) : 0;
}

/** The elements of one type under an element, not looking inside them. */
function childrenOfType(element, type) {
  return (element.children || []).flatMap((child) =>
    child.type === type ? [child] : childrenOfType(child, type),
  );
}

/**
 * A Word table as Markdown, or null when it lays out text: it holds a
 * table or a heading, or has fewer than two rows or columns.
 */
function wordTable(table) {
  if (childrenOfType(table, "table").length > 0) return null;
  if (childrenOfType(table, "paragraph").some(headingLevel)) return null;
  return tableMarkdown(
    childrenOfType(table, "tableRow").map((row) =>
      childrenOfType(row, "tableCell").map((cell) => ({
        text: childrenOfType(cell, "paragraph").map(elementText).join(" "),
        header: row.isHeader === true,
        colSpan: cell.colSpan,
        rowSpan: cell.rowSpan,
      })),
    ),
  );
}

/**
 * A document's headings, paragraphs and tables as Markdown, from mammoth's
 * document tree, or null when it has no headings (Word styles Heading 1 to
 * 6) and no tables of data.
 * @param {object} document - The tree mammoth passes to transformDocument
 * @returns {{markdown: string, headings: number}|null}
 */
function readDocument(document) {
  const blocks = [];
  let headings = 0;
  let tables = 0;
  const visit = (element) => {
    if (element.type === "table") {
      const table = wordTable(element);
      if (table) {
        tables += 1;
        blocks.push(table);
        return;
      }
    }
    if (element.type === "paragraph") {
      const text = elementText(element).replace(/\s+/g, " ").trim();
      if (!text) return;
      const level = headingLevel(element);
      if (level) headings += 1;
      blocks.push(level ? `${"#".repeat(level)} ${text}` : text);
      return;
    }
    (element.children || []).forEach(visit);
  };
  visit(document);
  return headings + tables > 0
    ? { markdown: blocks.join("\n\n"), headings }
    : null;
}

const READERS = {
  ".md": markdownPassages,
  ".html": htmlPassages,
  ".csv": (raw) => {
    const { parse } = require("csv-parse/sync");
    const text = raw.replace(/^\uFEFF/, "").replace(/\r\n|\r/g, "\n");
    return csvPassages(
      parse(text, { delimiter: csvDelimiter(text), skip_empty_lines: true }),
    );
  },
  ".txt": (raw) => chunk(raw),
};
READERS[".markdown"] = READERS[".md"];
READERS[".htm"] = READERS[".html"];

/**
 * Binary formats: read from a Buffer, asynchronously. Each returns
 * `{ text, page? }` passages.
 */
const BINARY_READERS = {
  // unpdf is ESM only, so it is imported, not required.
  ".pdf": async (buffer) => {
    const unpdf = await import("unpdf");
    const pdf = await unpdf.getDocumentProxy(new Uint8Array(buffer));
    const pages = [];
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        const items = content.items.filter((item) => item.str != null);
        pages.push({
          text: items
            .map((item) => item.str + (item.hasEOL ? "\n" : ""))
            .join("")
            .replace(/\s+/g, " ")
            .trim(),
          items,
        });
      }
    } finally {
      await pdf.destroy?.();
    }
    const empty = pages.flatMap(({ text }, i) => (text ? [] : [[i + 1, 0]]));
    const { blank } = await inspectPages(unpdf, buffer, new Map(empty));
    const markdown = pagesAsMarkdown(
      pages.map(({ items }, i) => (blank.includes(i + 1) ? null : items)),
    );
    let remaining = MAX_TEXT_LENGTH;
    return pages.flatMap(({ text: full }, i) => {
      const read = markdown[i];
      const text = full.slice(0, Math.max(0, remaining));
      remaining -= text.length;
      if (!text) return [];
      const chunks =
        read && text.length === full.length
          ? chunkMarkdown(read.markdown, {
              chunkSize: read.headings ? 1000 : 500,
            }).map((c) => c.text)
          : chunk(text);
      return chunks.map((c) => ({ text: c, page: i + 1 }));
    });
  },
  ".docx": async (buffer) => {
    const mammoth = require("mammoth");
    let read = null;
    await mammoth.convertToHtml(
      { buffer },
      {
        transformDocument: (document) => {
          read = readDocument(document);
          return document;
        },
      },
    );
    if (read) {
      return chunkMarkdown(read.markdown.slice(0, MAX_TEXT_LENGTH), {
        chunkSize: read.headings > 0 ? 1000 : 500,
      }).map((c) => ({ text: c.text }));
    }
    const { value } = await mammoth.extractRawText({ buffer });
    const text = String(value || "")
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n")
      .slice(0, MAX_TEXT_LENGTH);
    return text ? chunk(text).map((c) => ({ text: c })) : [];
  },
};

/** Supported files under `dir`, sorted, skipping node_modules and .git. */
function listFiles(dir) {
  const files = [];
  const walk = (current) => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(full);
      } else if (
        entry.isFile() &&
        SUPPORTED_EXTENSIONS.includes(path.extname(entry.name).toLowerCase())
      ) {
        files.push(full);
      }
    }
  };
  walk(dir);
  return files.sort();
}

/**
 * @param {string} folder - Folder (or one supported file) to read
 * @param {{onWarning?: (message: string) => void}} [options]
 * @returns {Promise<Array<{id: string, source: string, text: string, page?: number}>>}
 *   Passages; `source` is the file relative to the folder, `id` is
 *   `source#n`, and `page` (from 1) is set for PDF passages
 */
async function readPassages(folder, { onWarning = () => {} } = {}) {
  const root = path.resolve(folder);
  if (!fs.existsSync(root)) throw new Error(`Not found: ${folder}`);
  const isDir = fs.statSync(root).isDirectory();
  const files = isDir ? listFiles(root) : [root];
  const base = isDir ? root : path.dirname(root);

  const passages = [];
  for (const file of files) {
    const source = path.relative(base, file).split(path.sep).join("/");
    const ext = path.extname(file).toLowerCase();
    const reader = READERS[ext];
    const binaryReader = BINARY_READERS[ext];
    if (!reader && !binaryReader) {
      onWarning(`skipped ${source}: unsupported file type`);
      continue;
    }
    let chunks;
    try {
      if (binaryReader) {
        chunks = await binaryReader(fs.readFileSync(file));
      } else {
        const raw = fs.readFileSync(file, "utf8").slice(0, MAX_TEXT_LENGTH);
        chunks = reader(raw).map((text) => ({ text }));
      }
    } catch (error) {
      onWarning(`skipped ${source}: ${error.message}`);
      continue;
    }
    chunks
      .map((c) => ({ ...c, text: String(c.text).trim() }))
      .filter((c) => c.text)
      .forEach((c, n) =>
        passages.push({
          id: `${source}#${n}`,
          source,
          text: c.text,
          ...(c.page ? { page: c.page } : {}),
        }),
      );
  }
  return passages;
}

module.exports = { readPassages, htmlText, SUPPORTED_EXTENSIONS };

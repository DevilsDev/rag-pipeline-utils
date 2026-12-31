/**
 * Loader for PDF (.pdf) documents
 */

const fs = require("fs/promises");
const path = require("path");
const { missingPeer } = require("../utils/optional-peer");
const { inspectPages, closePdf } = require("./pdf-page-content");
const { pagesAsMarkdown } = require("./pdf-structure");

const UNPDF_HINT =
  "PDFLoader: loading .pdf files needs unpdf, an optional peer dependency. " +
  "Run `npm install unpdf` in your project.";

const MAX_LEN = 1_000_000;

// The top and bottom of a page, where headers and footers are
const MARGIN = 0.15;
// A page with fewer characters than this between them is looked at for a
// scan: its text may be only what a scanner or a stamp put around the image
const MIN_BODY_CHARS = 50;

// unpdf is ESM only, so it is imported, not required. It is an optional peer
// and loads when a PDF is read, not on import.
async function importUnpdf() {
  try {
    return await import("unpdf");
  } catch (error) {
    throw missingPeer(error, "unpdf", UNPDF_HINT);
  }
}

/**
 * An error that names the file, and the page when there is one: "Could not
 * read docs/handbook.pdf, page 3: Invalid PDF structure." It keeps the
 * original error as `cause` and its `code`, and sets `file` and `page`.
 */
function readError(filePath, page, error) {
  const where = page ? `${filePath}, page ${page}` : filePath;
  const reason = (error && error.message) || String(error);
  const wrapped = new Error(`Could not read ${where}: ${reason}`, {
    cause: error,
  });
  if (error && error.code) wrapped.code = error.code;
  wrapped.file = filePath;
  if (page) wrapped.page = page;
  return wrapped;
}

const collapse = (text) => text.replace(/\s+/g, " ").trim();

/** The characters of a page's text that are not in its header or footer. */
function bodyChars(items, page) {
  if (!page.view) return Infinity; // no page size: not known to be a scan
  const [x0, y0, x1, y1] = page.view;
  const sideways = page.rotate % 180 !== 0;
  let chars = 0;
  for (const { str, transform } of items) {
    const at = sideways
      ? (transform[4] - x0) / (x1 - x0)
      : (transform[5] - y0) / (y1 - y0);
    if (at > MARGIN && at < 1 - MARGIN) chars += collapse(str).length;
  }
  return chars;
}

// The text of one page, as unpdf's extractText gives it but with whitespace
// collapsed, how much of it is between the header and the footer, and its
// text items
async function readPage(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  const items = content.items.filter((item) => item.str != null);
  const text = collapse(
    items.map((item) => item.str + (item.hasEOL ? "\n" : "")).join(""),
  );
  return { text, body: bodyChars(items, page), items };
}

/**
 * PDFLoader reads the text layer of a PDF, one document per page, so every
 * chunk knows the page it came from. Headings are read from the size and font
 * of the text, and a table whose rows and columns line up clearly becomes a
 * Markdown table. A page starts with what it goes on with from the page
 * before: the headings, the table's name and column names, or the start of
 * a sentence. Scanned pages without a text layer
 * yield no chunks: run OCR on them first. Each page entry gives its length
 * in characters, whitespace collapsed (`metadata.chars`), and says whether
 * it had no text (`metadata.noText`), so callers can report those pages and
 * pages with too little text. A page with no text, image or drawing on it
 * also has `metadata.blank`: it is empty, not a scan, and needs no OCR. A
 * page with text only in its header and footer, and images over a third of
 * it or more, has `metadata.likelyScan`: its content is probably in the
 * image. A page under 50 characters with nothing on it but those has
 * `metadata.textOnly`: OCR would find no more. A page that goes on with the
 * table of the page before has `metadata.continuesTable`. A file keeps at most
 * 1,000,000 characters: a page past that point gives no chunks and has `metadata.truncated`, and
 * the page the cap falls in has `metadata.cut`, the characters it kept.
 * A file or page that can't be read fails with an error that names it.
 * Implements the Loader interface.
 */
class PDFLoader {
  /**
   * @param {object} [options]
   * @param {() => Promise<any>} [options.importUnpdf] - Loads unpdf; for tests
   */
  constructor(options = {}) {
    this._importUnpdf = options.importUnpdf || importUnpdf;
  }

  /**
   * Load and extract text from a PDF file
   * @param {string} filePath - Path to .pdf file
   * @returns {Promise<Array<{ metadata: { page: number, chars: number, noText?: true, blank?: true, likelyScan?: true, textOnly?: true, continuesTable?: true, truncated?: true, cut?: number }, text: string, chunk(): string[] }>>}
   *   One entry per page, pages counted from 1. `text` is all of the page's
   *   text, whitespace collapsed, also past the character cap
   * @throws {Error} code MISSING_DEPENDENCY when the optional `unpdf` peer
   *   dependency is not installed; otherwise an error whose message names
   *   the file, and the page when one page failed (`error.file`,
   *   `error.page`, the original error as `error.cause`)
   */
  async load(filePath) {
    const absPath = path.resolve(filePath);
    const raw = await fs.readFile(absPath);
    const unpdf = await this._importUnpdf();
    let pdf;
    try {
      // verbosity 0: errors only, not pdf.js's "Indexing all PDF objects"
      pdf = await unpdf.getDocumentProxy(new Uint8Array(raw), { verbosity: 0 });
    } catch (error) {
      throw readError(filePath, undefined, error);
    }
    const pages = [];
    try {
      for (let page = 1; page <= pdf.numPages; page++) {
        try {
          pages.push(await readPage(pdf, page));
        } catch (error) {
          throw readError(filePath, page, error);
        }
      }
    } finally {
      await closePdf(pdf);
    }

    // A file keeps at most MAX_LEN characters. A page past that point gives
    // no chunks and says so (`truncated`), so no page goes missing unseen.
    let remaining = MAX_LEN;
    const toInspect = new Map();
    pages.forEach(({ text, body }, i) => {
      if (body < MIN_BODY_CHARS) toInspect.set(i + 1, text.length);
    });
    const seen = await inspectPages(unpdf, raw, toInspect);
    const markdown = pagesAsMarkdown(
      pages.map(({ items }, i) => (seen.blank.includes(i + 1) ? null : items)),
    );
    return pages.map(({ text: full }, i) => {
      const text = full.slice(0, Math.max(0, remaining));
      remaining -= text.length;
      const metadata = { page: i + 1, chars: full.length };
      if (!full) {
        metadata.noText = true;
        if (seen.blank.includes(i + 1)) metadata.blank = true;
      } else if (text.length === 0) metadata.truncated = true;
      else {
        if (text.length < full.length) metadata.cut = text.length;
        if (seen.likelyScan.includes(i + 1)) metadata.likelyScan = true;
        if (full.length < MIN_BODY_CHARS && seen.textOnly.includes(i + 1)) {
          metadata.textOnly = true;
        }
        if (markdown[i]?.continuesTable && !metadata.likelyScan) {
          metadata.continuesTable = true;
        }
      }
      return {
        metadata,
        text: full,
        // A page the cap cuts keeps its plain text
        chunk: () =>
          markdown[i] && text.length === full.length
            ? this._chunkMarkdown(markdown[i])
            : this._chunkText(text),
      };
    });
  }

  /**
   * Chunk a page read as Markdown, by section, as the other loaders do
   * @param {{markdown: string, headings: boolean}} page
   * @returns {string[]}
   */
  _chunkMarkdown({ markdown, headings }) {
    const { chunkMarkdown } = require("../chunking/strategies/markdown");
    const chunkSize = headings ? 1000 : 500;
    return chunkMarkdown(markdown, { chunkSize }).map((c) => c.text);
  }

  /**
   * Chunk page text using the ChunkingEngine
   * @param {string} input
   * @param {number} maxLen
   * @returns {string[]}
   */
  _chunkText(input, maxLen = 500) {
    if (!input || !String(input).trim()) return [];
    const { ChunkingEngine } = require("../chunking/chunking-engine");
    const engine = new ChunkingEngine({ strategy: "sentence", maxLen });
    return engine.chunk(input);
  }
}

module.exports = {
  PDFLoader,
  MAX_LEN,
};

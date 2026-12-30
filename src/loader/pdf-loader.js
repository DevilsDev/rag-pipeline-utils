/**
 * Loader for PDF (.pdf) documents
 */

const fs = require('fs/promises');
const path = require('path');
const { missingPeer } = require('../utils/optional-peer');
const { blankPages, closePdf } = require('./pdf-blank');

const UNPDF_HINT =
  'PDFLoader: loading .pdf files needs unpdf, an optional peer dependency. ' +
  'Run `npm install unpdf` in your project.';

const MAX_LEN = 1_000_000;

// unpdf is ESM only, so it is imported, not required. It is an optional peer
// and loads when a PDF is read, not on import.
async function importUnpdf() {
  try {
    return await import('unpdf');
  } catch (error) {
    throw missingPeer(error, 'unpdf', UNPDF_HINT);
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

// The text of one page, as unpdf's extractText gives it
async function pageText(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items
    .filter((item) => item.str != null)
    .map((item) => item.str + (item.hasEOL ? '\n' : ''))
    .join('');
}

/**
 * PDFLoader reads the text layer of a PDF, one document per page, so every
 * chunk knows the page it came from. Scanned pages without a text layer
 * yield no chunks: run OCR on them first. Each page entry gives its length
 * in characters, whitespace collapsed (`metadata.chars`), and says whether
 * it had no text (`metadata.noText`), so callers can report those pages and
 * pages with too little text. A page with no text, image or drawing on it
 * also has `metadata.blank`: it is empty, not a scan, and needs no OCR. A file keeps at most 1,000,000 characters: a
 * page past that point gives no chunks and has `metadata.truncated`, and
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
   * @returns {Promise<Array<{ metadata: { page: number, chars: number, noText?: true, blank?: true, truncated?: true, cut?: number }, chunk(): string[] }>>}
   *   One entry per page, pages counted from 1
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
          pages.push(await pageText(pdf, page));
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
    const texts = pages.map((rawText) =>
      String(rawText || '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    const withoutText = texts.flatMap((text, i) => (text ? [] : [i + 1]));
    const blank = new Set(await blankPages(unpdf, raw, withoutText));
    return texts.map((full, i) => {
      const text = full.slice(0, Math.max(0, remaining));
      remaining -= text.length;
      const metadata = { page: i + 1, chars: full.length };
      if (!full) {
        metadata.noText = true;
        if (blank.has(i + 1)) metadata.blank = true;
      } else if (text.length === 0) metadata.truncated = true;
      else if (text.length < full.length) metadata.cut = text.length;
      return {
        metadata,
        chunk: () => this._chunkText(text),
      };
    });
  }

  /**
   * Chunk page text using the ChunkingEngine
   * @param {string} input
   * @param {number} maxLen
   * @returns {string[]}
   */
  _chunkText(input, maxLen = 500) {
    if (!input || !String(input).trim()) return [];
    const { ChunkingEngine } = require('../chunking/chunking-engine');
    const engine = new ChunkingEngine({ strategy: 'sentence', maxLen });
    return engine.chunk(input);
  }
}

module.exports = {
  PDFLoader,
  MAX_LEN,
};

/**
 * Loader for PDF (.pdf) documents
 */

const fs = require('fs/promises');
const path = require('path');
const { missingPeer } = require('../utils/optional-peer');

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
 * PDFLoader reads the text layer of a PDF, one document per page, so every
 * chunk knows the page it came from. Scanned pages without a text layer
 * yield no chunks: run OCR on them first.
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
   * @returns {Promise<Array<{ metadata: { page: number }, chunk(): string[] }>>}
   *   One entry per page, pages counted from 1
   * @throws {Error} code MISSING_DEPENDENCY when the optional `unpdf` peer
   *   dependency is not installed
   */
  async load(filePath) {
    const absPath = path.resolve(filePath);
    const raw = await fs.readFile(absPath);
    const { extractText, getDocumentProxy } = await this._importUnpdf();
    const pdf = await getDocumentProxy(new Uint8Array(raw));
    let pages;
    try {
      ({ text: pages } = await extractText(pdf, { mergePages: false }));
    } finally {
      await pdf.destroy?.();
    }

    let remaining = MAX_LEN;
    return pages.map((pageText, i) => {
      let text = String(pageText || '').replace(/\s+/g, ' ').trim();
      text = text.slice(0, Math.max(0, remaining));
      remaining -= text.length;
      return {
        metadata: { page: i + 1 },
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
};

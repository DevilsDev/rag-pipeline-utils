/**
 * Loader for Word (.docx) documents
 */

const fs = require('fs/promises');
const path = require('path');
const { missingPeer } = require('../utils/optional-peer');

const MAMMOTH_HINT =
  'DOCXLoader: loading .docx files needs mammoth, an optional peer ' +
  'dependency. Run `npm install mammoth` in your project.';

const MAX_LEN = 1_000_000;

// mammoth is an optional peer and loads when a .docx file is read, not on
// import. The require is inside its own try, so bundlers include mammoth
// when it is installed and leave it out otherwise.
function loadMammoth() {
  try {
    return require('mammoth'); // eslint-disable-line global-require
  } catch (error) {
    throw missingPeer(error, 'mammoth', MAMMOTH_HINT);
  }
}

/**
 * DOCXLoader reads the text of a Word document, paragraph by paragraph.
 * Older .doc files are not supported: save them as .docx first.
 * Implements the Loader interface.
 */
class DOCXLoader {
  /**
   * Load and extract text from a .docx file
   * @param {string} filePath - Path to .docx file
   * @returns {Promise<Array<{ chunk(): string[] }>>}
   * @throws {Error} code MISSING_DEPENDENCY when the optional `mammoth` peer
   *   dependency is not installed
   */
  async load(filePath) {
    const absPath = path.resolve(filePath);
    const buffer = await fs.readFile(absPath);
    const mammoth = loadMammoth();
    const { value } = await mammoth.extractRawText({ buffer });

    // One paragraph per line; the sentence chunker merges them into chunks.
    const text = String(value || '')
      .split(/\n+/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, MAX_LEN);

    return [
      {
        chunk: () => this._chunkText(text),
      },
    ];
  }

  /**
   * Chunk document text using the ChunkingEngine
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
  DOCXLoader,
};

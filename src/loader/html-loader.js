/**
 * Loader for HTML (.html) documents
 */

const fs = require('fs/promises');
const path = require('path');
const { missingPeer } = require('../utils/optional-peer');

const JSDOM_HINT =
  'HTMLLoader: loading .html and .htm files needs jsdom, an optional peer ' +
  'dependency since 4.0. Run `npm install jsdom` in your project.';

// jsdom (about 100 packages) is an optional peer since 4.0 and loads when an
// HTML file is read, not on import. The require is inside its own try, so
// bundlers include jsdom when it is installed and leave it out otherwise.
function loadJsdom() {
  try {
    return require('jsdom'); // eslint-disable-line global-require
  } catch (error) {
    throw missingPeer(error, 'jsdom', JSDOM_HINT);
  }
}

/**
 * HTMLLoader reads HTML files and extracts visible text.
 * Implements the Loader interface.
 */
class HTMLLoader {
  /**
   * Load and extract text from an HTML file
   * @param {string} filePath - Path to .html file
   * @returns {Promise<Array<{ chunk(): string[] }>>}
   * @throws {Error} code MISSING_DEPENDENCY when the optional `jsdom` peer
   *   dependency is not installed
   */
  async load(filePath) {
    const absPath = path.resolve(filePath);
    const raw = await fs.readFile(absPath, 'utf-8');
    const { JSDOM } = loadJsdom();
    const dom = new JSDOM(raw);
    let text = dom.window.document.body.textContent || '';

    const MAX_LEN = 1_000_000;
    text = String(text).replace(/\s+/g, ' ').trim();
    if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN);

    return [
      {
        chunk: () => this._chunkText(text),
      },
    ];
  }

  /**
   * Chunk HTML text content using the ChunkingEngine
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
  HTMLLoader,
};

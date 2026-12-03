/**
 * Loader for HTML (.html) documents
 */

const fs = require('fs/promises');
const { readFileSync } = require('fs');
const path = require('path');
const { warnOnce } = require('../utils/deprecate');
// jsdom (about 100 packages) loads when an HTML file is read, not on import.
const loadJsdom = () => require('jsdom'); // eslint-disable-line global-require

/**
 * Whether the project in the working directory lists jsdom itself, so it
 * keeps loading HTML when jsdom stops being installed with this package.
 * @returns {boolean}
 */
function projectListsJsdom() {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
    );
    return ['dependencies', 'devDependencies', 'optionalDependencies'].some(
      (field) => pkg && pkg[field] && Object.hasOwn(pkg[field], 'jsdom'),
    );
  } catch {
    return false;
  }
}

/**
 * Deprecated in 3.10, changes in 4.0: jsdom becomes an optional peer
 * dependency, so loading HTML needs `npm install jsdom`. Warns once per
 * process, the first time an HTML file is read, unless the project already
 * lists jsdom in its own package.json.
 */
function warnJsdomPeer() {
  if (projectListsJsdom()) return;
  warnOnce(
    'RAG_DEP_JSDOM_PEER',
    'HTMLLoader: loading .html files uses jsdom, which is installed with this ' +
      'package today. From 4.0 jsdom is an optional peer dependency: run ' +
      '`npm install jsdom` to keep loading HTML after you upgrade.',
  );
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
   */
  async load(filePath) {
    const absPath = path.resolve(filePath);
    const raw = await fs.readFile(absPath, 'utf-8');
    warnJsdomPeer();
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

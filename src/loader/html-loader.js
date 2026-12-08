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
const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,dt,dd,th,td,figcaption';

/**
 * A page's headings and text blocks as Markdown, read from the DOM, or null
 * when the body has no h1 to h6.
 * @param {Document} document - A jsdom document
 * @returns {string|null}
 */
function headingsMarkdown(document) {
  const body = document.body;
  if (!body || !body.querySelector('h1,h2,h3,h4,h5,h6')) return null;
  const blocks = [];
  for (const el of body.querySelectorAll(BLOCKS)) {
    // A block inside another block (a <p> in an <li>) is read with it
    if (el.parentElement && el.parentElement.closest(BLOCKS)) continue;
    const text = String(el.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const level = /^H([1-6])$/.exec(el.tagName);
    blocks.push(level ? `${'#'.repeat(Number(level[1]))} ${text}` : text);
  }
  return blocks.length > 0 ? blocks.join('\n\n') : null;
}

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
    const MAX_LEN = 1_000_000;

    // A page with headings is chunked like Markdown: one section per chunk,
    // starting with its headings
    const markdown = headingsMarkdown(dom.window.document);
    if (markdown) {
      const capped = markdown.slice(0, MAX_LEN);
      return [{ chunk: () => this._chunkSections(capped) }];
    }

    let text = dom.window.document.body.textContent || '';
    text = String(text).replace(/\s+/g, ' ').trim();
    if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN);

    return [
      {
        chunk: () => this._chunkText(text),
      },
    ];
  }

  /**
   * Chunk Markdown built from the page's headings, by section
   * @param {string} markdown
   * @param {number} maxLen
   * @returns {string[]}
   */
  _chunkSections(markdown, maxLen = 1000) {
    const { chunkMarkdown } = require('../chunking/strategies/markdown');
    return chunkMarkdown(markdown, { chunkSize: maxLen }).map((c) => c.text);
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
  headingsMarkdown,
};

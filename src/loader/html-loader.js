/**
 * Loader for HTML (.html) documents
 */

const fs = require('fs/promises');
const path = require('path');
const { missingPeer } = require('../utils/optional-peer');
const { tableMarkdown } = require('./tables');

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
 * HTMLLoader reads HTML files and extracts visible text. Tables of data
 * become Markdown tables.
 * Implements the Loader interface.
 */
const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,dt,dd,th,td,figcaption';

/**
 * The Markdown of each table of data on a page, by its element. A table
 * that holds a table, headings or a form lays out the page, so it is left
 * out, like one with fewer than two rows or columns.
 * @param {Document} document - A jsdom document
 * @returns {Map<Element, string>}
 */
function dataTables(document) {
  const tables = new Map();
  for (const table of document.querySelectorAll('table')) {
    if (/^(?:presentation|none)$/i.test(table.getAttribute('role') || '')) {
      continue;
    }
    if (table.querySelector('table,h1,h2,h3,h4,h5,h6,form')) continue;
    const rows = [...table.rows].map((row) =>
      [...row.cells].map((cell) => ({
        text: cellText(cell),
        header: cell.tagName === 'TH' || row.parentElement.tagName === 'THEAD',
        colSpan: cell.colSpan,
        rowSpan: cell.rowSpan === 0 ? Infinity : cell.rowSpan,
      })),
    );
    const markdown = tableMarkdown(rows, table.caption?.textContent);
    if (markdown) tables.set(table, markdown);
  }
  return tables;
}

/** A cell's text, with a space between its lines and blocks. */
function cellText(cell) {
  const parts = [];
  const visit = (node) => {
    if (node.nodeType === 3) parts.push(node.data);
    else if (/^(?:SCRIPT|STYLE|TEMPLATE)$/.test(node.tagName)) return;
    else if (/^(?:BR|P|DIV|LI|UL|OL)$/.test(node.tagName)) {
      parts.push(' ');
      node.childNodes.forEach(visit);
      parts.push(' ');
    } else node.childNodes.forEach(visit);
  };
  visit(cell);
  return parts.join('');
}

/**
 * The text under an element with whitespace collapsed, and each table of
 * data in it as Markdown, as separate blocks.
 * @param {Element} root
 * @param {Map<Element, string>} tables - From dataTables
 * @returns {string[]}
 */
function textAndTables(root, tables) {
  const blocks = [''];
  const visit = (node) => {
    if (tables.has(node)) blocks.push(tables.get(node), '');
    else if (node.nodeType === 3) blocks[blocks.length - 1] += node.data;
    else node.childNodes.forEach(visit);
  };
  visit(root);
  return blocks
    .map((block, i) => (i % 2 ? block : block.replace(/\s+/g, ' ').trim()))
    .filter(Boolean);
}

/**
 * A page's headings, text blocks and tables as Markdown, read from the
 * DOM, or null when the body has no h1 to h6.
 * @param {Document} document - A jsdom document
 * @param {Map<Element, string>} [tables] - From dataTables
 * @returns {string|null}
 */
function headingsMarkdown(document, tables = dataTables(document)) {
  const body = document.body;
  if (!body || !body.querySelector('h1,h2,h3,h4,h5,h6')) return null;
  const blocks = [];
  for (const el of body.querySelectorAll(`${BLOCKS},table`)) {
    // A block inside another block (a <p> in an <li>) is read with it
    if (el.parentElement && el.parentElement.closest(BLOCKS)) continue;
    if (tables.has(el)) {
      blocks.push(tables.get(el));
      continue;
    }
    if (el.tagName === 'TABLE' || tables.has(el.closest('table'))) continue;
    const level = /^H([1-6])$/.exec(el.tagName);
    const mark = level ? `${'#'.repeat(Number(level[1]))} ` : '';
    blocks.push(...textAndTables(el, tables).map((block) => mark + block));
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
    const { document } = dom.window;
    const tables = dataTables(document);
    const markdown = headingsMarkdown(document, tables);
    if (markdown) {
      const capped = markdown.slice(0, MAX_LEN);
      return [{ chunk: () => this._chunkSections(capped) }];
    }
    if (tables.size > 0) {
      const capped = textAndTables(document.body, tables)
        .join('\n\n')
        .slice(0, MAX_LEN);
      return [{ chunk: () => this._chunkSections(capped, 500) }];
    }

    let text = document.body.textContent || '';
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

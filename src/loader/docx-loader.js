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

const decode = (text) =>
  text
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '\'')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A document's headings and paragraphs as Markdown, from mammoth's HTML,
 * or null when it has no headings (Word styles Heading 1 to 6).
 * @param {string} html
 * @returns {string|null}
 */
function headingsMarkdown(html) {
  if (!/<h[1-6][\s>]/i.test(html)) return null;
  const blocks = [];
  const pattern = /<(h[1-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const [, tag, inner] of html.matchAll(pattern)) {
    const text = decode(inner);
    if (!text) continue;
    const level = /^h([1-6])$/i.exec(tag);
    blocks.push(level ? `${'#'.repeat(Number(level[1]))} ${text}` : text);
  }
  return blocks.join('\n\n');
}

/**
 * DOCXLoader reads the text of a Word document. A document with headings
 * (Word's Heading 1 to 6 styles) is chunked along them like Markdown: each
 * chunk holds one section and starts with the headings above it. Without
 * headings, its paragraphs are chunked by sentence.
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

    const html = await mammoth.convertToHtml({ buffer });
    const markdown = headingsMarkdown(String(html.value || ''));
    if (markdown) {
      const text = markdown.slice(0, MAX_LEN);
      return [{ chunk: () => this._chunkSections(text) }];
    }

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
   * Chunk Markdown by section, as MarkdownLoader does
   * @param {string} markdown
   * @param {number} [maxLen=1000]
   * @returns {string[]}
   */
  _chunkSections(markdown, maxLen = 1000) {
    const { chunkMarkdown } = require('../chunking/strategies/markdown');
    return chunkMarkdown(markdown, { chunkSize: maxLen }).map((c) => c.text);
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
  headingsMarkdown,
};

/**
 * Loader for Word (.docx) documents
 */

const fs = require("fs/promises");
const path = require("path");
const { missingPeer } = require("../utils/optional-peer");

const MAMMOTH_HINT =
  "DOCXLoader: loading .docx files needs mammoth, an optional peer " +
  "dependency. Run `npm install mammoth` in your project.";

const MAX_LEN = 1_000_000;

// mammoth is an optional peer and loads when a .docx file is read, not on
// import. The require is inside its own try, so bundlers include mammoth
// when it is installed and leave it out otherwise.
function loadMammoth() {
  try {
    return require("mammoth"); // eslint-disable-line global-require
  } catch (error) {
    throw missingPeer(error, "mammoth", MAMMOTH_HINT);
  }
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

/**
 * A document's headings and paragraphs as Markdown, from mammoth's
 * document tree (paragraphs in tables included), or null when it has no
 * headings (Word styles Heading 1 to 6).
 * @param {object} document - The tree mammoth passes to transformDocument
 * @returns {string|null}
 */
function headingsMarkdown(document) {
  const blocks = [];
  let headings = 0;
  const visit = (element) => {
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
  return headings > 0 ? blocks.join("\n\n") : null;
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

    // Read the paragraphs and their styles from mammoth's document tree
    let markdown = null;
    await mammoth.convertToHtml(
      { buffer },
      {
        transformDocument: (document) => {
          markdown = headingsMarkdown(document);
          return document;
        },
      },
    );
    if (markdown) {
      const text = markdown.slice(0, MAX_LEN);
      return [{ chunk: () => this._chunkSections(text) }];
    }

    const { value } = await mammoth.extractRawText({ buffer });

    // One paragraph per line; the sentence chunker merges them into chunks.
    const text = String(value || "")
      .split(/\n+/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n")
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
    const { chunkMarkdown } = require("../chunking/strategies/markdown");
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
    const { ChunkingEngine } = require("../chunking/chunking-engine");
    const engine = new ChunkingEngine({ strategy: "sentence", maxLen });
    return engine.chunk(input);
  }
}

module.exports = {
  DOCXLoader,
  headingsMarkdown,
};

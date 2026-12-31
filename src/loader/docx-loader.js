/**
 * Loader for Word (.docx) documents
 */

const fs = require("fs/promises");
const path = require("path");
const { missingPeer } = require("../utils/optional-peer");
const { tableMarkdown } = require("./tables");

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

/** The elements of one type under an element, not looking inside them. */
function childrenOfType(element, type) {
  return (element.children || []).flatMap((child) =>
    child.type === type ? [child] : childrenOfType(child, type),
  );
}

/**
 * A Word table as Markdown, or null when it lays out text: it holds a
 * table or a heading, or has fewer than two rows or columns.
 */
function wordTable(table) {
  if (childrenOfType(table, "table").length > 0) return null;
  if (childrenOfType(table, "paragraph").some(headingLevel)) return null;
  return tableMarkdown(
    childrenOfType(table, "tableRow").map((row) =>
      childrenOfType(row, "tableCell").map((cell) => ({
        text: childrenOfType(cell, "paragraph").map(elementText).join(" "),
        header: row.isHeader === true,
        colSpan: cell.colSpan,
        rowSpan: cell.rowSpan,
      })),
    ),
  );
}

/**
 * A document's headings, paragraphs and tables as Markdown, from mammoth's
 * document tree, or null when it has no headings (Word styles Heading 1 to
 * 6) and no tables of data.
 * @param {object} document - The tree mammoth passes to transformDocument
 * @returns {{markdown: string, headings: number}|null}
 */
function readDocument(document) {
  const blocks = [];
  let headings = 0;
  let tables = 0;
  const visit = (element) => {
    if (element.type === "table") {
      const table = wordTable(element);
      if (table) {
        tables += 1;
        blocks.push(table);
        return;
      }
    }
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
  return headings + tables > 0
    ? { markdown: blocks.join("\n\n"), headings }
    : null;
}

/**
 * DOCXLoader reads the text of a Word document. A document with headings
 * (Word's Heading 1 to 6 styles) is chunked along them like Markdown: each
 * chunk holds one section and starts with the headings above it. Without
 * headings, its paragraphs are chunked by sentence. Tables become Markdown
 * tables.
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
    let read = null;
    await mammoth.convertToHtml(
      { buffer },
      {
        transformDocument: (document) => {
          read = readDocument(document);
          return document;
        },
      },
    );
    if (read) {
      const text = read.markdown.slice(0, MAX_LEN);
      const maxLen = read.headings > 0 ? 1000 : 500;
      return [{ chunk: () => this._chunkSections(text, maxLen) }];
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
  readDocument,
};

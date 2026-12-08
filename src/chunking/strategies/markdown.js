'use strict';

const { recursiveChunk } = require('./recursive');

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: ' ',
};

/**
 * Turn HTML entities (&amp; &lt; &#39; ...) into characters. One pass, so
 * "&amp;lt;" becomes "&lt;", not "<".
 *
 * @param {string} text
 * @returns {string}
 * @private
 */
function decodeEntities(text) {
  return text.replace(
    /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g,
    (match, dec, hex, name) => {
      if (name) return NAMED_ENTITIES[name] ?? match;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    },
  );
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT_H1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_H2 = /^ {0,3}-+[ \t]*$/;
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const LIST_ITEM = /^ {0,3}([-*+]|\d+[.)])[ \t]/;

/**
 * Split Markdown into blocks: headings, fenced code, tables and text
 * (paragraphs and lists). YAML front matter at the top is dropped.
 *
 * @param {string} markdown
 * @returns {Array<{type: 'heading', level: number, text: string} | {type: 'code'|'table'|'text', text: string, fence?: string}>}
 * @private
 */
function parseBlocks(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  if (/^---[ \t]*$/.test(lines[0] || '')) {
    const end = lines.findIndex((l, n) => n > 0 && /^(---|\.\.\.)[ \t]*$/.test(l));
    if (end > 0) i = end + 1;
  }

  let paragraph = [];
  const flush = () => {
    const text = paragraph.join('\n').trim();
    if (text) blocks.push({ type: 'text', text });
    paragraph = [];
  };

  while (i < lines.length) {
    const line = lines[i];

    const fence = FENCE_OPEN.exec(line);
    if (fence) {
      flush();
      const marker = fence[1];
      const closing = new RegExp(
        `^ {0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}[ \\t]*$`,
      );
      const body = [line];
      i += 1;
      while (i < lines.length && !closing.test(lines[i])) {
        body.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        body.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'code', text: body.join('\n'), fence: line.trim() });
      continue;
    }

    const heading = ATX_HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        text: (heading[2] || '').trim(),
      });
      i += 1;
      continue;
    }

    // Setext heading: a one-line paragraph underlined with === or ---.
    if (
      paragraph.length === 1 &&
      !LIST_ITEM.test(paragraph[0]) &&
      (SETEXT_H1.test(line) || SETEXT_H2.test(line))
    ) {
      const text = paragraph[0].trim();
      paragraph = [];
      blocks.push({
        type: 'heading',
        level: SETEXT_H1.test(line) ? 1 : 2,
        text,
      });
      i += 1;
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      TABLE_DELIMITER.test(lines[i + 1]) &&
      lines[i + 1].includes('-')
    ) {
      flush();
      const rows = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'table', text: rows.join('\n') });
      continue;
    }

    if (!line.trim()) {
      flush();
    } else {
      paragraph.push(line);
    }
    i += 1;
  }
  flush();
  return blocks;
}

/**
 * Split one block that is longer than `limit` into pieces that fit. Tables
 * are cut between rows and every piece repeats the header row; code is cut
 * between lines and every piece keeps its fences.
 *
 * @param {{type: string, text: string, fence?: string}} block
 * @param {number} limit
 * @returns {string[]}
 * @private
 */
function splitBlock(block, limit) {
  const fallback = (text, size = limit) =>
    recursiveChunk(text, { chunkSize: size, chunkOverlap: 0, minChunkSize: 0 });
  // Leave room for at least a short line next to the repeated header or fences.
  const MIN_ROOM = 20;

  if (block.type === 'table') {
    const [header, delimiter, ...rows] = block.text.split('\n');
    const head = `${header}\n${delimiter}`;
    const room = limit - head.length - 1;
    if (room < MIN_ROOM) return fallback(block.text);
    return packLines(rows, room, (row) => fallback(row, room)).map(
      (piece) => `${head}\n${piece}`,
    );
  }

  if (block.type === 'code') {
    const lines = block.text.split('\n');
    const open = lines.shift();
    const closed = lines.length > 0 && FENCE_OPEN.test(lines[lines.length - 1]);
    const close = closed ? lines.pop().trim() : open.trim().match(/^(`{3,}|~{3,})/)[1];
    const room = limit - open.length - close.length - 2;
    if (room < MIN_ROOM) return fallback(block.text);
    return packLines(lines, room, (line) => fallback(line, room)).map(
      (piece) => `${open}\n${piece}\n${close}`,
    );
  }

  return fallback(block.text);
}

/**
 * Pack lines into pieces of at most `room` characters. A line that alone
 * is too long goes through `fallback`.
 *
 * @param {string[]} lines
 * @param {number} room
 * @param {(text: string) => string[]} fallback
 * @returns {string[]}
 * @private
 */
function packLines(lines, room, fallback) {
  const out = [];
  let buffer = null;
  for (const line of lines) {
    if (line.length > room) {
      if (buffer !== null) out.push(buffer);
      buffer = null;
      out.push(...fallback(line));
    } else if (buffer === null) {
      buffer = line;
    } else if (buffer.length + 1 + line.length <= room) {
      buffer += `\n${line}`;
    } else {
      out.push(buffer);
      buffer = line;
    }
  }
  if (buffer !== null) out.push(buffer);
  return out;
}

/**
 * Render a heading path as Markdown heading lines.
 *
 * @param {Array<{level: number, text: string}>} path
 * @returns {string}
 * @private
 */
function renderPath(path) {
  return path.map((h) => `${'#'.repeat(h.level)} ${h.text}`).join('\n');
}

/**
 * Chunk Markdown along its headings and return each chunk with the headings
 * it sits under.
 *
 * A chunk never spans two sections. Each chunk starts with the headings
 * above it (for example `# Leave policy` then `## Vacation`), so a chunk
 * read on its own still says what it is about. Fenced code blocks and
 * tables are kept whole when they fit; a table that does not fit is cut
 * between rows and each piece repeats the header row, and a code block that
 * does not fit is cut between lines and each piece keeps its fences. Text
 * that does not fit is cut at paragraph, line, sentence and word breaks.
 * YAML front matter is dropped.
 *
 * @param {string} markdown - The Markdown text.
 * @param {object} [options={}]
 * @param {number} [options.chunkSize=1000] - Maximum chunk length in characters, headings included.
 * @param {boolean} [options.includeHeadings=true] - Start each chunk with the headings above it.
 * @param {boolean} [options.decodeEntities=false] - Turn HTML entities such as `&amp;` into characters, outside code.
 * @returns {Array<{text: string, headings: string[]}>} The chunks in document order; `headings` lists the heading texts above each chunk, outermost first.
 *
 * @example
 * // A retriever stores { id, content }: map each chunk to a document.
 * // (loadDocuments(path) reads files and does this for you.)
 * const docs = chunkMarkdown(markdown).map((chunk, i) => ({
 *   id: `handbook.md#${i}`,
 *   content: chunk.text,
 *   metadata: { source: "handbook.md", headings: chunk.headings },
 * }));
 */
function chunkMarkdown(markdown, options = {}) {
  if (typeof markdown !== 'string' || !markdown.trim()) return [];
  const chunkSize = Math.max(1, options.chunkSize || 1000);
  const includeHeadings = options.includeHeadings !== false;
  const decode = options.decodeEntities === true;

  const blocks = parseBlocks(markdown).map((block) =>
    decode && block.type !== 'code'
      ? { ...block, text: decodeEntities(block.text) }
      : block,
  );

  const chunks = [];
  let path = [];
  let lastHeading = null;
  let body = [];

  const emit = () => {
    if (!body.length) return;
    // The headings take at most half the chunk: when the whole path is
    // longer, only the nearest heading is repeated, or none.
    let prefix = '';
    if (includeHeadings && path.length) {
      const full = `${renderPath(path)}\n\n`;
      const nearest = `${renderPath(path.slice(-1))}\n\n`;
      if (full.length <= chunkSize / 2) prefix = full;
      else if (nearest.length <= chunkSize / 2) prefix = nearest;
    }
    const headings = path.map((h) => h.text);
    const room = chunkSize - prefix.length;

    let buffer = '';
    const push = (content) =>
      chunks.push({
        text: `${prefix}${content}`,
        headings,
      });

    for (const block of body) {
      const pieces =
        block.text.length > room ? splitBlock(block, room) : [block.text];
      for (const piece of pieces) {
        if (!buffer) {
          buffer = piece;
        } else if (buffer.length + 2 + piece.length <= room) {
          buffer += `\n\n${piece}`;
        } else {
          push(buffer);
          buffer = piece;
        }
      }
    }
    if (buffer) push(buffer);
    body = [];
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      emit();
      path = path.filter((h) => h.level < block.level);
      if (block.text) path.push({ level: block.level, text: block.text });
      lastHeading = block;
      continue;
    }
    body.push(block);
  }
  emit();

  // A document made only of headings still yields its text.
  if (!chunks.length && lastHeading) {
    return recursiveChunk(markdown.trim(), {
      chunkSize,
      chunkOverlap: 0,
      minChunkSize: 0,
    }).map((text) => ({ text, headings: [] }));
  }

  return chunks;
}

/**
 * Markdown chunking strategy for the ChunkingEngine (`strategy: 'markdown'`).
 * Splits along headings and starts each chunk with the headings above it;
 * keeps code blocks and tables whole when they fit. See {@link chunkMarkdown}
 * for the details and for chunks that carry their heading path.
 *
 * @param {string} text - The Markdown text.
 * @param {object} [options={}]
 * @param {number} [options.chunkSize=1000] - Maximum chunk length in characters, headings included.
 * @param {boolean} [options.includeHeadings=true] - Start each chunk with the headings above it.
 * @param {boolean} [options.decodeEntities=false] - Turn HTML entities into characters, outside code.
 * @returns {string[]} Array of text chunks.
 */
function markdownChunk(text, options = {}) {
  return chunkMarkdown(text, options).map((c) => c.text);
}

module.exports = { markdownChunk, chunkMarkdown, decodeEntities };

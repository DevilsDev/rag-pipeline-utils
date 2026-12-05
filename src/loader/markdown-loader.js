/**
 * Version: 0.2.0
 * Path: /src/loader/markdown-loader.js
 * Description: Loader for Markdown (.md) documents
 * Author: Ali Kahwaji
 */

const fs = require('fs/promises');
const path = require('path');
const { chunkMarkdown } = require('../chunking/strategies/markdown');

/**
 * MarkdownLoader reads .md files and chunks them along their headings.
 * Each chunk starts with the headings above it, and code blocks and tables
 * stay whole when they fit. Implements the Loader interface.
 */
class MarkdownLoader {
  /**
   * Load and chunk a Markdown file
   * @param {string} _filePath - Path to .md file
   * @returns {Promise<Array<{ chunk(): string[] }>>}
   */
  async load(_filePath) {
    const absPath = path.resolve(_filePath);
    const raw = await fs.readFile(absPath, 'utf-8');

    return [
      {
        chunk: () => this._chunkText(raw),
      },
    ];
  }

  /**
   * Chunk Markdown along its headings
   * @param {string} input
   * @param {number} [maxLen=1000]
   * @returns {string[]}
   */
  _chunkText(input, maxLen = 1000) {
    if (!input || !String(input).trim()) return [];
    return chunkMarkdown(String(input), {
      chunkSize: maxLen,
      decodeEntities: true,
    }).map((c) => c.text);
  }
}

module.exports = {
  MarkdownLoader,
};

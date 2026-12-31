/**
 * CSV document loader: one chunk per row, with the column names
 */

const fs = require('fs/promises');
const path = require('path');
const { csvPassages, csvDelimiter } = require('./tables');
// csv-parse loads when a CSV file is read, not on import.
const loadCsvParse = () => require('csv-parse/sync'); // eslint-disable-line global-require

class CSVLoader {
  /**
   * Load and parse a CSV file into chunks. Each row is a small Markdown
   * table under the column names, so a value keeps its column.
   * @param {string} filePath
   * @returns {Promise<Array<{ chunk(): string[] }>>}
   */
  async load(filePath) {
    const absPath = path.resolve(filePath);

    try {
      const raw = await fs.readFile(absPath, 'utf8');
      const src = raw.replace(/^\uFEFF/, ''); // Remove BOM
      const normalizedSrc = src.replace(/\r\n|\r/g, '\n'); // Normalize line endings

      const records = loadCsvParse().parse(normalizedSrc, {
        delimiter: csvDelimiter(normalizedSrc),
      });

      return [
        {
          chunk: () => csvPassages(records),
        },
      ];
    } catch (error) {
      throw new Error(`CSV parsing failed for ${filePath}: ${error.message}`);
    }
  }
}

module.exports = {
  CSVLoader,
};

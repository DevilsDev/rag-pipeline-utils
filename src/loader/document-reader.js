'use strict';

const fs = require('fs');
const path = require('path');
const fg = require('fast-glob');
const { MarkdownLoader } = require('./markdown-loader.js');
const { HTMLLoader } = require('./html-loader.js');
const { CSVLoader } = require('./csv-loader.js');
const { PDFLoader } = require('./pdf-loader.js');
const { DOCXLoader } = require('./docx-loader.js');

const textLoader = {
  async load(filePath) {
    const text = await fs.promises.readFile(filePath, 'utf8');
    return [
      {
        chunk: () => {
          if (!text.trim()) return [];
          const { ChunkingEngine } = require('../chunking/chunking-engine');
          return new ChunkingEngine({
            strategy: 'sentence',
            maxLen: 500,
          }).chunk(text);
        },
      },
    ];
  },
};

const LOADERS_BY_EXTENSION = {
  '.md': new MarkdownLoader(),
  '.markdown': new MarkdownLoader(),
  '.html': new HTMLLoader(),
  '.htm': new HTMLLoader(),
  '.csv': new CSVLoader(),
  '.txt': textLoader,
  '.pdf': new PDFLoader(),
  '.docx': new DOCXLoader(),
};

const SUPPORTED_EXTENSIONS = Object.keys(LOADERS_BY_EXTENSION);

// File types added in 4.1 whose parser is an optional peer. A folder read
// before 4.1 skipped these files, so a folder read without the peer skips
// them again, with one warning per type, instead of failing. A single file
// of that type still fails with MISSING_DEPENDENCY.
const SKIPPED_WITHOUT_PEER = new Set(['.pdf', '.docx']);
const SKIPPED_PEER_WARNING = 'RAG_SKIPPED_MISSING_PEER';

/**
 * Read a file or every supported file under a directory and return its
 * chunks together with the file they came from. It keeps the source path,
 * which ingestion needs for stable chunk ids, re-ingestion and citations.
 *
 * @param {string} inputPath - File or directory
 * @param {object} [options]
 * @param {string} [options.baseDir=process.cwd()] - Sources are reported relative to this
 * @returns {Promise<Array<{source: string, chunks: string[], pages?: number[]}>>}
 *   `pages` is set for files with pages (PDF): the page of each chunk, from 1
 */
async function readDocuments(inputPath, options = {}) {
  const baseDir = path.resolve(options.baseDir || process.cwd());
  const absolute = path.resolve(inputPath);
  if (!fs.existsSync(absolute)) {
    throw new Error(`Path not found: ${inputPath}`);
  }

  let files;
  const isDirectory = fs.statSync(absolute).isDirectory();
  if (isDirectory) {
    const pattern = `**/*{${SUPPORTED_EXTENSIONS.join(',')}}`;
    files = (
      await fg(pattern, {
        cwd: absolute,
        absolute: true,
        caseSensitiveMatch: false,
        ignore: ['**/node_modules/**', '**/.git/**'],
      })
    ).sort();
  } else {
    const ext = path.extname(absolute).toLowerCase();
    if (!LOADERS_BY_EXTENSION[ext]) {
      throw new Error(
        `Unsupported file type "${ext}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`,
      );
    }
    files = [absolute];
  }

  const documents = [];
  const skipped = new Map();
  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (skipped.has(ext)) {
      skipped.get(ext).count += 1;
      continue;
    }
    const loader = LOADERS_BY_EXTENSION[ext];
    let loaded;
    try {
      loaded = await loader.load(file);
    } catch (error) {
      if (
        isDirectory &&
        error.code === 'MISSING_DEPENDENCY' &&
        SKIPPED_WITHOUT_PEER.has(ext)
      ) {
        skipped.set(ext, { count: 1, message: error.message });
        continue;
      }
      throw error;
    }
    const chunks = [];
    const pages = [];
    for (const doc of loaded) {
      for (const chunk of doc.chunk()) {
        const text = String(chunk).trim();
        if (!text) continue;
        chunks.push(text);
        pages.push(doc.metadata?.page);
      }
    }
    const source = path.relative(baseDir, file).split(path.sep).join('/');
    documents.push(
      pages.some((page) => page !== undefined)
        ? { source, chunks, pages }
        : { source, chunks },
    );
  }
  for (const [ext, { count, message }] of skipped) {
    process.emitWarning(
      `Skipped ${count} ${ext} file(s). ${message}`,
      { code: SKIPPED_PEER_WARNING },
    );
  }
  return documents;
}

/**
 * The metadata of one stored chunk: its source file, its chunk number and,
 * for files with pages (PDF), its page.
 * @param {string} source
 * @param {number} chunk
 * @param {Array<number|undefined>} [pages]
 * @returns {{source: string, chunk: number, page?: number}}
 */
function chunkMetadata(source, chunk, pages) {
  const page = pages?.[chunk];
  return page === undefined ? { source, chunk } : { source, chunk, page };
}

/**
 * Load a file, or every supported file under a directory, as documents ready
 * for a retriever's `store()`: the same loaders, chunks and ids as
 * `rag-pipeline ingest`.
 *
 * Reads `.md`, `.markdown`, `.txt` and `.csv` with no extra packages.
 * `.html` and `.htm` need `npm install jsdom`; `.pdf` and `.docx` need
 * `npm install unpdf mammoth`. Reading a directory skips `.pdf` and `.docx`
 * files whose parser is missing, with one `RAG_SKIPPED_MISSING_PEER`
 * warning per type; a single such file, or any HTML file without jsdom,
 * throws an error with code `MISSING_DEPENDENCY`.
 *
 * Each chunk's id is `<source>#<n>`, where `source` is the file's path
 * relative to `baseDir` with forward slashes (`docs/vacation.md#0`), so an
 * eval case's `sourceIds: ["docs/vacation.md"]` matches it.
 *
 * @example
 * const docs = await loadDocuments("./docs");
 * const embedder = new LocalEmbedder();
 * embedder.train(docs.map((d) => d.content));
 * await retriever.store(docs);
 *
 * @param {string} inputPath - File or directory
 * @param {object} [options]
 * @param {string} [options.baseDir=process.cwd()] - Sources and ids are relative to this
 * @returns {Promise<Array<{id: string, content: string, metadata: {source: string, chunk: number, page?: number}}>>}
 */
async function loadDocuments(inputPath, options = {}) {
  const files = await readDocuments(inputPath, options);
  return files.flatMap(({ source, chunks, pages }) =>
    chunks.map((content, i) => ({
      id: `${source}#${i}`,
      content,
      metadata: chunkMetadata(source, i, pages),
    })),
  );
}

module.exports = {
  readDocuments,
  loadDocuments,
  chunkMetadata,
  SUPPORTED_EXTENSIONS,
};

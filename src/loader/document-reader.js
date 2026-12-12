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
const NO_TEXT_WARNING = 'RAG_PAGES_WITHOUT_TEXT';

/** "1-3, 5" for [1, 2, 3, 5] */
function pageRanges(pages) {
  const ranges = [];
  for (const page of pages) {
    const last = ranges[ranges.length - 1];
    if (last && page === last[1] + 1) last[1] = page;
    else ranges.push([page, page]);
  }
  return ranges
    .map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`))
    .join(', ');
}

/**
 * A loader's error with the file it failed on, relative to baseDir:
 * "Could not read docs/handbook.pdf, page 3: Invalid PDF structure." Keeps
 * `code` and the original error as `cause`; sets `file`, and `page` when
 * the loader gave one.
 */
function fileError(source, error) {
  const reason =
    error && error.file && error.cause && error.cause.message
      ? error.cause.message
      : (error && error.message) || String(error);
  const where = error && error.page ? `${source}, page ${error.page}` : source;
  const wrapped = new Error(`Could not read ${where}: ${reason}`, {
    cause: error && error.file && error.cause ? error.cause : error,
  });
  if (error && error.code) wrapped.code = error.code;
  wrapped.file = source;
  if (error && error.page) wrapped.page = error.page;
  return wrapped;
}

/**
 * Read a file or every supported file under a directory and return its
 * chunks together with the file they came from. It keeps the source path,
 * which ingestion needs for stable chunk ids, re-ingestion and citations.
 *
 * @param {string} inputPath - File or directory
 * @param {object} [options]
 * @param {string} [options.baseDir=process.cwd()] - Sources are reported relative to this
 * @param {boolean} [options.warnNoText=true] - Emit `RAG_PAGES_WITHOUT_TEXT`
 *   warnings; the CLI turns them off and prints its own lines
 * @returns {Promise<Array<{source: string, chunks: string[], pages?: number[], pagesWithoutText?: number[]}>>}
 *   `pages` is set for files with pages (PDF): the page of each chunk, from 1.
 *   `pagesWithoutText` lists the pages that gave no text (scanned pages
 *   without a text layer); each such file also gets one
 *   `RAG_PAGES_WITHOUT_TEXT` warning. A file that can't be read fails with
 *   an error that names it, and its page when one page failed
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
    const source = path.relative(baseDir, file).split(path.sep).join('/');
    let loaded;
    try {
      loaded = await loader.load(file);
    } catch (error) {
      if (error && error.code === 'MISSING_DEPENDENCY') {
        if (isDirectory && SKIPPED_WITHOUT_PEER.has(ext)) {
          skipped.set(ext, { count: 1, message: error.message });
          continue;
        }
        throw error;
      }
      throw fileError(source, error);
    }
    const chunks = [];
    const pages = [];
    const pagesWithoutText = [];
    for (const doc of loaded) {
      if (doc.metadata?.noText) pagesWithoutText.push(doc.metadata.page);
      for (const chunk of doc.chunk()) {
        const text = String(chunk).trim();
        if (!text) continue;
        chunks.push(text);
        pages.push(doc.metadata?.page);
      }
    }
    const entry = pages.some((page) => page !== undefined)
      ? { source, chunks, pages }
      : { source, chunks };
    if (pagesWithoutText.length > 0) {
      entry.pagesWithoutText = pagesWithoutText;
    }
    if (pagesWithoutText.length > 0 && options.warnNoText !== false) {
      const all = pagesWithoutText.length === loaded.length;
      process.emitWarning(
        `${source}: no text on ${all ? 'any page' : `page${pagesWithoutText.length === 1 ? '' : 's'} ${pageRanges(pagesWithoutText)}`} (${pagesWithoutText.length} of ${loaded.length}). ` +
          'Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF.',
        { code: NO_TEXT_WARNING },
      );
    }
    documents.push(entry);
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

'use strict';

const fs = require('fs');
const path = require('path');
const fg = require('fast-glob');
const { MarkdownLoader } = require('./markdown-loader.js');
const { HTMLLoader } = require('./html-loader.js');
const { CSVLoader } = require('./csv-loader.js');
const { PDFLoader, MAX_LEN } = require('./pdf-loader.js');
const { DOCXLoader } = require('./docx-loader.js');
const {
  keepPagesOf,
  changedPages,
  changedLines,
  tiedEntry,
  normalText,
} = require('./keep-pages.js');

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
const LOW_TEXT_WARNING = 'RAG_PAGES_LOW_TEXT';
const LIKELY_SCAN_WARNING = 'RAG_PAGES_LIKELY_SCAN';
const TRUNCATED_WARNING = 'RAG_PAGES_TRUNCATED';
const KEEP_PAGES_WARNING = 'RAG_KEEP_PAGES_MISSING';
const KEEP_CHANGED_WARNING = 'RAG_KEEP_PAGES_CHANGED';
const KEEP_NO_TEXT_WARNING = 'RAG_KEEP_PAGES_NO_TEXT';
const OCR_ADVICE =
  'Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF, then ingest it again.';

/**
 * Pages with fewer characters than this are left out as low-text: a
 * scanned page that gives only a folio, a stamp or a header line. The floor
 * is the core check of Kamal Mosadegh's pdf-slice.
 */
const DEFAULT_MIN_PAGE_CHARS = 50;

/** The floor from options, checked: a whole number, 0 or more. */
function minPageCharsOf(options) {
  const value = options.minPageChars;
  if (value === undefined || value === null) return DEFAULT_MIN_PAGE_CHARS;
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(
      `minPageChars must be a whole number, 0 or more (got ${JSON.stringify(value)})`,
    );
  }
  return value;
}

/** Throws a TypeError when `minPageChars` or `keepPages` is not valid. */
function checkPageOptions(options) {
  minPageCharsOf(options);
  keepPagesOf(options);
}

/** "page 2" or "pages 2-3, 5" */
function pagesLabel(pages) {
  return `page${pages.length === 1 ? '' : 's'} ${pageRanges(pages)}`;
}

/**
 * The status of one page: 'indexed', 'blank' (no text, image or drawing),
 * 'no-text' (nothing to read, but something is on it: a scan), 'low-text' (fewer characters than the floor) or 'truncated' (past the
 * file's character cap). A short page with the last rows of the table on the
 * page before is complete, not low on text.
 */
function pageStatus(metadata, floor) {
  if (metadata.noText) return metadata.blank ? 'blank' : 'no-text';
  if (metadata.truncated) return 'truncated';
  if (
    typeof metadata.chars === 'number' &&
    metadata.chars < floor &&
    !metadata.continuesTable
  ) {
    return 'low-text';
  }
  return 'indexed';
}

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
 * One warning per kind of page a file left out: no text
 * (`RAG_PAGES_WITHOUT_TEXT`), too little text (`RAG_PAGES_LOW_TEXT`, with
 * each page's character count) and past the character cap
 * (`RAG_PAGES_TRUNCATED`). One for pages that are indexed but look like a
 * scan under a header (`RAG_PAGES_LIKELY_SCAN`), and one more when `keepPages` lists pages the file
 * doesn't have (`RAG_KEEP_PAGES_MISSING`), one when a listed page no longer
 * has the text it was approved with (`RAG_KEEP_PAGES_CHANGED`), and one when
 * a page is approved by its number alone (`RAG_KEEP_PAGES_NO_TEXT`). Blank
 * pages get no warning, unless the file has nothing else.
 */
function warnAboutPages(source, entry, total, floor) {
  const {
    pagesWithoutText = [],
    pagesLowText = [],
    pagesLikelyScan = [],
    pagesTruncated = [],
  } = entry;
  if (total > 0 && entry.pagesBlank?.length === total) {
    process.emitWarning(
      `${source}: every page is blank (no text, image or drawing), so nothing was read from it.`,
      { code: NO_TEXT_WARNING },
    );
  }
  if (pagesWithoutText.length > 0) {
    const all = pagesWithoutText.length === total;
    process.emitWarning(
      `${source}: no text on ${all ? 'any page' : pagesLabel(pagesWithoutText)} (${pagesWithoutText.length} of ${total}). ` +
        'Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF.',
      { code: NO_TEXT_WARNING },
    );
  }
  if (pagesLowText.length > 0) {
    const lowText = entry.pageStats.filter((p) => p.status === 'low-text');
    const counts = lowText.map((p) => `p.${p.page} ${p.chars}`).join(', ');
    const textOnly = lowText.filter((p) => p.textOnly).map((p) => p.page);
    const advice =
      textOnly.length === 0
        ? OCR_ADVICE
        : (textOnly.length < lowText.length ? `${OCR_ADVICE} ` : '') +
          `Nothing else is on ${pagesLabel(textOnly)}, so OCR won't find more there.`;
    process.emitWarning(
      `${source}: too little text on ${pagesLabel(pagesLowText)} (${pagesLowText.length} of ${total}; under ${floor} characters: ${counts}), left out of the index. ` +
        advice +
        ' If a page is short but complete, list it in keepPages to index it.',
      { code: LOW_TEXT_WARNING },
    );
  }
  if (pagesLikelyScan.length > 0) {
    process.emitWarning(
      `${source}: ${pagesLabel(pagesLikelyScan)} (${pagesLikelyScan.length} of ${total}) may be scanned: an image covers much of the page, and the only text is in the header or footer. ` +
        'That text is indexed, but not what the image says: run OCR on the file, for example with OCRmyPDF, then ingest it again. ' +
        'If nothing is missing, list the page in keepPages to stop this warning.',
      { code: LIKELY_SCAN_WARNING },
    );
  }
  if (entry.keepPagesMissing) {
    process.emitWarning(
      `${source}: keepPages lists ${pagesLabel(entry.keepPagesMissing)}, but the file has ${total} page${total === 1 ? '' : 's'}. Check its page numbers again.`,
      { code: KEEP_PAGES_WARNING },
    );
  }
  if (entry.keepPagesChanged) {
    process.emitWarning(
      `${source}: ${pagesLabel(entry.keepPagesChanged.map((p) => p.page))} changed since keepPages approved ${entry.keepPagesChanged.length === 1 ? 'it, so the approval was' : 'them, so the approvals were'} not used.\n` +
        entry.keepPagesChanged
          .flatMap(changedLines)
          .map((line) => `  ${line}\n`)
          .join('') +
        'Check the file, then update the page and text in keepPages, or remove the entry.',
      { code: KEEP_CHANGED_WARNING },
    );
  }
  if (entry.keepPagesWithoutText) {
    process.emitWarning(
      `${source}: keepPages approves ${pagesLabel(entry.keepPagesWithoutText.map((p) => p.page))} by number only, so another page in the same place would be approved too. ` +
        'If this is the text you checked, add it to keepPages:\n' +
        entry.keepPagesWithoutText.map((p) => `  ${tiedEntry(p)}`).join('\n'),
      { code: KEEP_NO_TEXT_WARNING },
    );
  }
  if (entry.truncated) {
    process.emitWarning(
      `${source}: the text passes the ${MAX_LEN.toLocaleString('en-US')}-character limit for one file` +
        (pagesTruncated.length > 0
          ? `; ${pagesLabel(pagesTruncated)} (${pagesTruncated.length} of ${total}) ${pagesTruncated.length === 1 ? 'was' : 'were'} left out.`
          : '; the end of the last page was left out.') +
        ' Split the file to index all of it.',
      { code: TRUNCATED_WARNING },
    );
  }
}

/**
 * Read a file or every supported file under a directory and return its
 * chunks together with the file they came from. It keeps the source path,
 * which ingestion needs for stable chunk ids, re-ingestion and citations.
 *
 * @param {string} inputPath - File or directory
 * @param {object} [options]
 * @param {string} [options.baseDir=process.cwd()] - Sources are reported relative to this
 * @param {number} [options.minPageChars=50] - Pages with fewer characters
 *   (whitespace collapsed) are low-text and left out; 0 leaves out only
 *   pages with no text
 * @param {Object<string, Array<number | {page: number, reason?: string, text?: string}>>} [options.keepPages] -
 *   Pages to index although they are under `minPageChars`, by source:
 *   reviewed pages that are short but complete, each with an optional
 *   reason. With `text`, the page is kept only while that is its text. A
 *   page with no text can't be kept
 * @param {boolean} [options.warnNoText=true] - Emit `RAG_PAGES_WITHOUT_TEXT`,
 *   `RAG_PAGES_LOW_TEXT`, `RAG_PAGES_LIKELY_SCAN`, `RAG_PAGES_TRUNCATED`,
 *   `RAG_KEEP_PAGES_MISSING`, `RAG_KEEP_PAGES_CHANGED` and `RAG_KEEP_PAGES_NO_TEXT` warnings; the CLI turns
 *   them off and prints its own lines
 * @returns {Promise<Array<{source: string, chunks: string[], pages?: number[], pageStats?: Array<{page: number, chars: number, status: 'indexed'|'blank'|'no-text'|'low-text'|'truncated', cut?: number, likelyScan?: true, textOnly?: true, kept?: true, keptReason?: string}>, pagesBlank?: number[], pagesWithoutText?: number[], pagesLowText?: number[], pagesLikelyScan?: number[], pagesTruncated?: number[], truncated?: true, keepPagesMissing?: number[], keepPagesChanged?: Array<{page: number, was: string, now?: string, foundOn?: number[], reason?: string}>, keepPagesWithoutText?: Array<{page: number, text: string, reason?: string}>}>>}
 *   `pages` is set for files with pages (PDF): the page of each chunk, from 1.
 *   `pageStats` gives every page's character count and status, so that
 *   pages = pages indexed + pages blank + pages flagged. `pagesBlank` lists
 *   the pages with no text, image or drawing, `pagesWithoutText` the other
 *   pages that gave no text (scanned pages without a text layer),
 *   `pagesLowText` those under `minPageChars` (`textOnly` in `pageStats`:
 *   nothing else is on the page), `pagesLikelyScan` the indexed pages with an
 *   image over much of them and text only in the header or footer, unless
 *   `keepPages` lists them, and `pagesTruncated` those
 *   past the 1,000,000-character limit for one file; `truncated` is set when
 *   the limit cut the file. A page indexed only because `keepPages` lists it
 *   has `kept` in `pageStats`, with the reason given as `keptReason`, and `keepPagesMissing` lists the `keepPages`
 *   the file doesn't have. `keepPagesChanged` lists the entries whose page no
 *   longer has the `text` given for it, with the old and the new text: they
 *   were not used. `keepPagesWithoutText` lists the pages that an entry
 *   without `text` approved, with their text. Each kind gets one warning per file. A file
 *   that can't be read fails with an error that names it, and its page when
 *   one page failed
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

  const floor = minPageCharsOf(options);
  const keepPages = keepPagesOf(options);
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
    const pageStats = [];
    const keep = keepPages.get(source) || new Map();
    const changed = changedPages(
      keep,
      loaded
        .filter((doc) => doc.metadata?.page !== undefined)
        .map((doc) => doc.text),
    );
    const changedNumbers = new Set(changed.map((p) => p.page));
    const withoutKeptText = [];
    for (const doc of loaded) {
      const metadata = doc.metadata || {};
      if (metadata.page !== undefined) {
        let status = pageStatus(metadata, floor);
        const reviewed =
          keep.has(metadata.page) && !changedNumbers.has(metadata.page);
        const kept = status === 'low-text' && reviewed;
        const likelyScan =
          status === 'indexed' && metadata.likelyScan && !reviewed;
        const textOnly = status === 'low-text' && !kept && metadata.textOnly;
        const { reason, text: keptText } =
          (reviewed && keep.get(metadata.page)) || {};
        // Only where the approval does something
        if (
          reviewed &&
          keptText === undefined &&
          (kept || (status === 'indexed' && metadata.likelyScan))
        ) {
          withoutKeptText.push({
            page: metadata.page,
            text: normalText(doc.text),
            ...(reason && { reason }),
          });
        }
        if (kept) status = 'indexed';
        pageStats.push({
          page: metadata.page,
          chars: metadata.chars,
          status,
          ...(metadata.cut !== undefined && { cut: metadata.cut }),
          ...(likelyScan && { likelyScan }),
          ...(textOnly && { textOnly }),
          ...(kept && { kept: true }),
          ...(kept && reason && { keptReason: reason }),
        });
        if (status !== 'indexed') continue;
      }
      for (const chunk of doc.chunk()) {
        const text = String(chunk).trim();
        if (!text) continue;
        chunks.push(text);
        pages.push(metadata.page);
      }
    }
    const entry = pages.some((page) => page !== undefined)
      ? { source, chunks, pages }
      : { source, chunks };
    const withStatus = (status) =>
      pageStats.filter((p) => p.status === status).map((p) => p.page);
    const pagesBlank = withStatus('blank');
    const pagesWithoutText = withStatus('no-text');
    const pagesLowText = withStatus('low-text');
    const pagesLikelyScan = pageStats
      .filter((p) => p.likelyScan)
      .map((p) => p.page);
    const pagesTruncated = withStatus('truncated');
    if (pageStats.length > 0) entry.pageStats = pageStats;
    if (pagesBlank.length > 0) entry.pagesBlank = pagesBlank;
    if (pagesWithoutText.length > 0) {
      entry.pagesWithoutText = pagesWithoutText;
    }
    if (pagesLowText.length > 0) entry.pagesLowText = pagesLowText;
    if (pagesLikelyScan.length > 0) entry.pagesLikelyScan = pagesLikelyScan;
    if (pagesTruncated.length > 0) entry.pagesTruncated = pagesTruncated;
    if (
      pageStats.some((p) => p.status === 'truncated' || p.cut !== undefined)
    ) {
      entry.truncated = true;
    }
    if (changed.length > 0) entry.keepPagesChanged = changed;
    if (withoutKeptText.length > 0) {
      entry.keepPagesWithoutText = withoutKeptText;
    }
    // An entry with text is in keepPagesChanged, with where that text is now
    const missing = [...keep.keys()]
      .filter((page) => pageStats.length > 0 && page > pageStats.length)
      .filter((page) => !changedNumbers.has(page))
      .sort((a, b) => a - b);
    if (missing.length > 0) entry.keepPagesMissing = missing;
    if (options.warnNoText !== false) {
      warnAboutPages(source, entry, loaded.length, floor);
    }
    documents.push(entry);
  }
  for (const [ext, { count, message }] of skipped) {
    process.emitWarning(`Skipped ${count} ${ext} file(s). ${message}`, {
      code: SKIPPED_PEER_WARNING,
    });
  }
  return documents;
}

/**
 * The metadata of one stored chunk: its source file, its chunk number and,
 * for files with pages (PDF), its page. A chunk of a page that is in the
 * index only because `keepPages` lists it also has `kept`, and the reason
 * given for it as `keptReason`, so a reviewer can tell it from a page that
 * passed the length check.
 * @param {{source: string, pages?: Array<number|undefined>, pageStats?: Array<{kept?: true, keptReason?: string}>}} document - From readDocuments
 * @param {number} chunk
 * @returns {{source: string, chunk: number, page?: number, kept?: true, keptReason?: string}}
 */
function chunkMetadata({ source, pages, pageStats }, chunk) {
  const page = pages?.[chunk];
  if (page === undefined) return { source, chunk };
  const { kept, keptReason } = pageStats?.[page - 1] || {};
  return {
    source,
    chunk,
    page,
    ...(kept && { kept }),
    ...(keptReason && { keptReason }),
  };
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
 * @param {number} [options.minPageChars=50] - PDF pages with fewer
 *   characters are left out, with a `RAG_PAGES_LOW_TEXT` warning that gives
 *   each page's count: run OCR on the file, then load it again. 0 leaves
 *   out only pages with no text (`RAG_PAGES_WITHOUT_TEXT`)
 * @param {Object<string, Array<number | {page: number, reason?: string, text?: string}>>} [options.keepPages] -
 *   PDF pages to load although they are under `minPageChars`, because they
 *   are short but complete: `{ "docs/handbook.pdf": [2] }`, or
 *   `[{ page: 2, reason: "..." }]` to say why. Add `text`, the page's text
 *   when you checked it, and the page is kept only while it still says that:
 *   after a change a `RAG_KEEP_PAGES_CHANGED` warning shows the old and the
 *   new text. Without it, a `RAG_KEEP_PAGES_NO_TEXT` warning gives the entry
 *   to use. Files are named as in
 *   `metadata.source`, pages counted from 1. Their chunks have
 *   `metadata.kept`, and the reason as `metadata.keptReason`. Listing a
 *   page also stops its `RAG_PAGES_LIKELY_SCAN` warning (an image covers much
 *   of the page, and its only text is in the header or footer)
 * @returns {Promise<Array<{id: string, content: string, metadata: {source: string, chunk: number, page?: number, kept?: true, keptReason?: string}}>>}
 */
async function loadDocuments(inputPath, options = {}) {
  const files = await readDocuments(inputPath, options);
  return files.flatMap((file) =>
    file.chunks.map((content, i) => ({
      id: `${file.source}#${i}`,
      content,
      metadata: chunkMetadata(file, i),
    })),
  );
}

module.exports = {
  readDocuments,
  checkPageOptions,
  DEFAULT_MIN_PAGE_CHARS,
  loadDocuments,
  chunkMetadata,
  SUPPORTED_EXTENSIONS,
};

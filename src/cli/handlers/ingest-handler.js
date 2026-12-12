/**
 * Ingest command handler
 * Loads documents, embeds their chunks and stores them in the configured
 * retriever (file-store persists them for later `query` runs).
 */

const { loadCliConfig } = require("../shared/config-context.js");
const { ingest } = require("../services/rag-service.js");
const { reportCliError } = require("../shared/cli-errors.js");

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
    .join(", ");
}

/**
 * PDF pages that gave no text, one line per file: scanned pages without a
 * text layer, which need OCR before they can be indexed.
 */
function printWithoutText(files = []) {
  if (files.length === 0) return;
  console.log(
    "⚠️  No text on some PDF pages. Scanned pages need OCR first, for example with OCRmyPDF:",
  );
  for (const { source, pages, chunks } of files) {
    const which =
      chunks === 0
        ? "no text on any page"
        : `no text on page${pages.length === 1 ? "" : "s"} ${pageRanges(pages)}`;
    console.log(`  ${source}: ${which}`);
  }
}

/**
 * @param {object} globalOptions - Global CLI options from program.opts()
 * @param {string} inputPath - File or directory to ingest
 * @param {object} options - Command-specific options
 */
async function handleIngest(globalOptions, inputPath, options = {}) {
  try {
    const { config, configDir } = loadCliConfig(globalOptions);

    if (globalOptions.dryRun) {
      const { readDocuments } = require("../../loader/document-reader.js");
      const documents = await readDocuments(inputPath, {
        baseDir: configDir,
        warnNoText: false,
      });
      console.log(`🧪 Dry run: would ingest ${documents.length} file(s)`);
      for (const doc of documents) {
        console.log(`  ${doc.source} (${doc.chunks.length} chunks)`);
      }
      printWithoutText(
        documents
          .filter((d) => d.pagesWithoutText)
          .map((d) => ({
            source: d.source,
            pages: d.pagesWithoutText,
            chunks: d.chunks.length,
          })),
      );
      return;
    }

    const summary = await ingest({
      config,
      configDir,
      inputPath,
      rebuild: Boolean(options.rebuild),
      warnNoText: false,
    });
    console.log(
      `✅ Ingested ${summary.files} file(s), ${summary.chunks} chunk(s). ` +
        `Index now holds ${summary.totalChunks} chunk(s).`,
    );
    printWithoutText(summary.withoutText);
    if (globalOptions.verbose) {
      for (const source of summary.sources) console.log(`  ${source}`);
    }
  } catch (error) {
    reportCliError("Ingestion failed", error, globalOptions);
  }
}

module.exports = { handleIngest };

/**
 * Ingest command handler
 * Loads documents, embeds their chunks and stores them in the configured
 * retriever (file-store persists them for later `query` runs).
 */

const { loadCliConfig } = require("../shared/config-context.js");
const { ingest } = require("../services/rag-service.js");
const { reportCliError } = require("../shared/cli-errors.js");
const { DEFAULT_MIN_PAGE_CHARS } = require("../../loader/document-reader.js");
const { changedLines, tiedEntry } = require("../../loader/keep-pages.js");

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
  for (const { source, pages, total } of files) {
    const which =
      pages.length === total
        ? "no text on any page"
        : `no text on page${pages.length === 1 ? "" : "s"} ${pageRanges(pages)}`;
    console.log(`  ${source}: ${which}`);
  }
}

const LIMIT = "1,000,000-character limit";

/** "  docs/scan.pdf: pages 2, 4 (p.2 2, p.4 21 chars)" */
function printPageCounts(source, pages) {
  const counts = pages.map((p) => `p.${p.page} ${p.chars}`).join(", ");
  console.log(
    `  ${source}: page${pages.length === 1 ? "" : "s"} ${pageRanges(pages.map((p) => p.page))} (${counts} chars)`,
  );
}

/**
 * PDF pages under the character floor, one line per file with each page's
 * count: they were left out of the index and need OCR.
 */
function printLowText(reports = [], floor) {
  const files = reports
    .map(({ source, pageStats }) => ({
      source,
      pages: pageStats.filter((p) => p.status === "low-text"),
    }))
    .filter((f) => f.pages.length > 0);
  if (files.length === 0) return;
  const textOnly = files.every((f) => f.pages.every((p) => p.textOnly));
  console.log(
    `⚠️  Too little text on some PDF pages (under ${floor} characters), left out of the index. ${
      textOnly
        ? "Nothing else is on them, so OCR won't find more:"
        : "Run OCR on the file, for example with OCRmyPDF, then ingest it again:"
    }`,
  );
  for (const { source, pages } of files) printPageCounts(source, pages);
  console.log(
    "  If a page is short but complete, list it under ingest.keepPages in the config to index it.",
  );
}

/**
 * Indexed pages that look like a scan under a header: an image covers much
 * of the page, and its only text is in the header or footer.
 */
function printLikelyScans(reports = []) {
  const files = reports
    .map(({ source, pageStats }) => ({
      source,
      pages: pageStats.filter((p) => p.likelyScan),
    }))
    .filter((f) => f.pages.length > 0);
  if (files.length === 0) return;
  console.log(
    "⚠️  Some PDF pages may be scanned: an image covers much of the page, and the only text is in the header or footer. That text is indexed, but not what the image says. Run OCR on the file, for example with OCRmyPDF, then ingest it again:",
  );
  for (const { source, pages } of files) printPageCounts(source, pages);
  console.log(
    "  If nothing is missing from a page, list it under ingest.keepPages in the config to stop this warning.",
  );
}

/**
 * What ingest.keepPages did: the short pages it kept in the index, the
 * approvals it didn't use because the page changed, with the old and new
 * text, the approvals that go by page number only, and the pages it lists
 * that the file doesn't have.
 */
function printKept(reports = []) {
  const kept = reports
    .map(({ source, pageStats }) => ({
      source,
      pages: pageStats.filter((p) => p.kept),
    }))
    .filter((f) => f.pages.length > 0);
  if (kept.length > 0) {
    console.log(
      "ℹ️  Short PDF pages indexed because ingest.keepPages lists them:",
    );
    for (const { source, pages } of kept) {
      printPageCounts(source, pages);
      for (const { page, keptReason } of pages) {
        if (keptReason) console.log(`    p.${page}: ${keptReason}`);
      }
    }
  }
  const changed = reports.filter((r) => r.keepPagesChanged);
  if (changed.length > 0) {
    console.log(
      "⚠️  Some PDF pages changed since ingest.keepPages approved them, so those approvals were not used. Check each page, then update its number and text in the config, or remove the entry:",
    );
    for (const { source, keepPagesChanged } of changed) {
      console.log(`  ${source}:`);
      for (const line of keepPagesChanged.flatMap(changedLines)) {
        console.log(`    ${line}`);
      }
    }
  }
  const byNumber = reports.filter((r) => r.keepPagesWithoutText);
  if (byNumber.length > 0) {
    console.log(
      "ℹ️  ingest.keepPages approves these pages by number only, so another page in the same place would be approved too. If this is the text you checked, use these entries:",
    );
    for (const { source, keepPagesWithoutText } of byNumber) {
      console.log(`  ${source}:`);
      for (const entry of keepPagesWithoutText) {
        console.log(`    ${tiedEntry(entry)}`);
      }
    }
  }
  const missing = reports.filter((r) => r.keepPagesMissing);
  if (missing.length > 0) {
    console.log(
      "⚠️  ingest.keepPages lists pages that these files don't have. Check their page numbers again:",
    );
    for (const { source, pageStats, keepPagesMissing: pages } of missing) {
      console.log(
        `  ${source}: page${pages.length === 1 ? "" : "s"} ${pageRanges(pages)} (the file has ${pageStats.length})`,
      );
    }
  }
}

/**
 * Blank PDF pages (no text, image or drawing), one line per file: left out,
 * and nothing to do about them.
 */
function printBlank(reports = []) {
  const files = reports
    .map(({ source, pageStats }) => ({
      source,
      pages: pageStats.filter((p) => p.status === "blank").map((p) => p.page),
      total: pageStats.length,
    }))
    .filter((f) => f.pages.length > 0);
  if (files.length === 0) return;
  console.log(
    "ℹ️  Blank PDF pages (no text, image or drawing), left out. They need no OCR:",
  );
  for (const { source, pages, total } of files) {
    const which =
      pages.length === total
        ? "every page"
        : `page${pages.length === 1 ? "" : "s"} ${pageRanges(pages)}`;
    console.log(`  ${source}: ${which}`);
  }
}

/** Files cut at the character limit, with the pages left out. */
function printTruncated(reports = []) {
  const files = reports.filter((r) => r.truncated);
  if (files.length === 0) return;
  console.log(
    `⚠️  Some files pass the ${LIMIT} for one file and were cut. Split them to index all of their text:`,
  );
  for (const { source, pageStats } of files) {
    const left = pageStats
      .filter((p) => p.status === "truncated")
      .map((p) => p.page);
    console.log(
      `  ${source}: ${left.length > 0 ? `page${left.length === 1 ? "" : "s"} ${pageRanges(left)} left out` : "the end of the last page left out"}`,
    );
  }
}

const number = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : "?");

/** What became of one page, as its per-page line says it */
function pageOutcome(stat, floor) {
  switch (stat.status) {
    case "blank":
      return "blank: no text, image or drawing";
    case "no-text":
      return "no text: run OCR, then re-ingest";
    case "low-text":
      return stat.textOnly
        ? `low text (under ${floor}), and nothing else on the page`
        : `low text (under ${floor}): run OCR, then re-ingest`;
    case "truncated":
      return `left out: past the ${LIMIT} for one file`;
    default:
      if (stat.kept)
        return `indexed: kept by ingest.keepPages (under ${floor})`;
      if (stat.likelyScan)
        return "indexed, but may be a scan: only header or footer text";
      return stat.cut !== undefined
        ? `indexed, cut after ${number(stat.cut)} chars at the ${LIMIT}`
        : "indexed";
  }
}

/**
 * A file line with its page counts, then one line per page, so that pages =
 * pages indexed + pages blank + pages flagged:
 *   docs/handbook.pdf (14 chunks; 3 pages: 1 indexed, 2 flagged)
 *     p.1  1,832 chars  indexed
 *     p.2     12 chars  low text (under 50): run OCR, then re-ingest
 */
function printPages(report, floor) {
  const { pageStats } = report;
  const indexed = pageStats.filter((p) => p.status === "indexed").length;
  const blank = pageStats.filter((p) => p.status === "blank").length;
  const flagged = pageStats.length - indexed - blank;
  console.log(
    `  ${report.source} (${report.chunks} chunks; ${pageStats.length} page${pageStats.length === 1 ? "" : "s"}: ${indexed} indexed, ${blank > 0 ? `${blank} blank, ` : ""}${flagged} flagged` +
      `${report.truncated ? `; hit the ${LIMIT}` : ""})`,
  );
  const pageWidth = Math.max(...pageStats.map((p) => `p.${p.page}`.length));
  const charsWidth = Math.max(...pageStats.map((p) => number(p.chars).length));
  for (const stat of pageStats) {
    console.log(
      `    ${`p.${stat.page}`.padEnd(pageWidth)}  ${number(stat.chars).padStart(charsWidth)} chars  ${pageOutcome(stat, floor)}`,
    );
  }
}

/** Every page note after a run: no text, blank, low text, likely scans, kept pages, cut files */
function printPageProblems(withoutText, reports, floor) {
  printWithoutText(withoutText);
  printBlank(reports);
  printLowText(reports, floor);
  printLikelyScans(reports);
  printKept(reports);
  printTruncated(reports);
}

/**
 * The character floor for PDF pages: --min-page-chars, then the config's
 * ingest.minPageChars, then the default (50).
 */
function minPageCharsFor(options, config) {
  if (options.minPageChars !== undefined) return options.minPageChars;
  return config?.ingest?.minPageChars ?? DEFAULT_MIN_PAGE_CHARS;
}

/**
 * @param {object} globalOptions - Global CLI options from program.opts()
 * @param {string} inputPath - File or directory to ingest
 * @param {object} options - Command-specific options
 */
async function handleIngest(globalOptions, inputPath, options = {}) {
  try {
    const { config, configDir } = loadCliConfig(globalOptions);
    const minPageChars = minPageCharsFor(options, config);

    if (globalOptions.dryRun) {
      const { readDocuments } = require("../../loader/document-reader.js");
      const documents = await readDocuments(inputPath, {
        baseDir: configDir,
        warnNoText: false,
        minPageChars,
        keepPages: config.ingest?.keepPages,
      });
      console.log(`🧪 Dry run: would ingest ${documents.length} file(s)`);
      for (const doc of documents) {
        if (doc.pageStats) {
          printPages(
            {
              source: doc.source,
              chunks: doc.chunks.length,
              pageStats: doc.pageStats,
              truncated: doc.truncated,
            },
            minPageChars,
          );
        } else {
          console.log(`  ${doc.source} (${doc.chunks.length} chunks)`);
        }
      }
      printPageProblems(
        documents
          .filter((d) => d.pagesWithoutText)
          .map((d) => ({
            source: d.source,
            pages: d.pagesWithoutText,
            total: d.pageStats.length,
          })),
        documents
          .filter((d) => d.pageStats)
          .map((d) => ({
            source: d.source,
            pageStats: d.pageStats,
            truncated: d.truncated,
            keepPagesMissing: d.keepPagesMissing,
            keepPagesChanged: d.keepPagesChanged,
            keepPagesWithoutText: d.keepPagesWithoutText,
          })),
        minPageChars,
      );
      return;
    }

    const summary = await ingest({
      config,
      configDir,
      inputPath,
      rebuild: Boolean(options.rebuild),
      warnNoText: false,
      minPageChars,
    });
    console.log(
      `${summary.chunks > 0 ? "✅" : "⚠️ "} Ingested ${summary.files} file(s), ${summary.chunks} chunk(s). ` +
        `Index now holds ${summary.totalChunks} chunk(s).`,
    );
    printPageProblems(summary.withoutText, summary.pageReports, minPageChars);
    if (globalOptions.verbose) {
      const reports = new Map(
        (summary.pageReports || []).map((r) => [r.source, r]),
      );
      for (const source of summary.sources) {
        if (reports.has(source)) printPages(reports.get(source), minPageChars);
        else console.log(`  ${source}`);
      }
    }
  } catch (error) {
    reportCliError("Ingestion failed", error, globalOptions);
  }
}

module.exports = { handleIngest };

"use strict";

/**
 * PDF pages with too little text (#308): a scanned page that gives only a
 * folio, a stamp or a header line is flagged low-text and left out of the
 * index, like a page with no text, and the dry run accounts for every page:
 * pages = pages indexed + pages flagged. Pages past the 1,000,000-character
 * limit for one file are flagged too. The floor is the core check of Kamal
 * Mosadegh's pdf-slice.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PDFLoader } = require("../../../src/loader/pdf-loader");
const {
  readDocuments,
  loadDocuments,
} = require("../../../src/loader/document-reader");
const { ingest } = require("../../../src/cli/services/rag-service");

/** A scanned page: one image over the whole page, and no text */
const SCAN = [];
const SCAN_STREAM =
  "q 612 0 0 792 0 0 cm BI /W 8 /H 8 /BPC 1 /CS /G ID abcdefgh EI Q";

/**
 * A minimal PDF with one Helvetica text line per string, per page; a page
 * with under 50 characters is a scan, with an image under its text.
 */
function makePdf(pages) {
  const objects = [
    null,
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  pages.forEach((lines, i) => {
    const text = lines.length
      ? `BT /F1 10 Tf ${lines.map((l, j) => `1 0 0 1 72 ${720 - (j % 50) * 12} Tm (${l}) Tj`).join(" ")} ET`
      : "";
    const isScan = lines.join(" ").length < 50;
    const stream = isScan ? `${SCAN_STREAM} ${text}` : text;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  });
  let out = "%PDF-1.4\n";
  const offsets = [];
  for (let i = 1; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out +=
    `xref\n0 ${objects.length}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const VACATION =
  "Full-time employees receive twenty days of paid vacation per year.";
const REMOTE =
  "Remote work is allowed two days per week with manager approval.";

let dir;
let warnings;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-pdf-low-text-"));
  fs.mkdirSync(path.join(dir, "docs"));
  // p.2 a folio, p.3 no text, p.4 a stamp: the scanned pages of a handbook
  fs.writeFileSync(
    path.join(dir, "docs", "scan.pdf"),
    makePdf([[VACATION], ["12"], SCAN, ["CONFIDENTIAL - page 4"], [REMOTE]]),
  );
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

beforeEach(() => {
  warnings = [];
  jest
    .spyOn(process, "emitWarning")
    .mockImplementation((message, options) =>
      warnings.push({ message, code: options && options.code }),
    );
});
afterEach(() => jest.restoreAllMocks());

const scan = () => path.join(dir, "docs", "scan.pdf");

describe("the per-page character floor", () => {
  test("the loader keeps each page's character count", async () => {
    const docs = await new PDFLoader().load(scan());
    expect(docs.map((d) => d.metadata)).toEqual([
      { page: 1, chars: 66 },
      { page: 2, chars: 2, likelyScan: true },
      { page: 3, chars: 0, noText: true },
      { page: 4, chars: 21, likelyScan: true },
      { page: 5, chars: 63 },
    ]);
  });

  test("pages under 50 characters are flagged and left out", async () => {
    const [doc] = await readDocuments(scan(), { baseDir: dir });
    expect(doc).toEqual({
      source: "docs/scan.pdf",
      chunks: [VACATION, REMOTE],
      pages: [1, 5],
      pageStats: [
        { page: 1, chars: 66, status: "indexed" },
        { page: 2, chars: 2, status: "low-text" },
        { page: 3, chars: 0, status: "no-text" },
        { page: 4, chars: 21, status: "low-text" },
        { page: 5, chars: 63, status: "indexed" },
      ],
      pagesWithoutText: [3],
      pagesLowText: [2, 4],
    });
    expect(warnings).toEqual([
      {
        code: "RAG_PAGES_WITHOUT_TEXT",
        message:
          "docs/scan.pdf: no text on page 3 (1 of 5). Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF.",
      },
      {
        code: "RAG_PAGES_LOW_TEXT",
        message:
          "docs/scan.pdf: too little text on pages 2, 4 (2 of 5; under 50 characters: p.2 2, p.4 21), left out of the index. Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF, then ingest it again. If a page is short but complete, list it in keepPages to index it.",
      },
    ]);
  });

  test("every page is accounted for: pages = indexed + flagged", async () => {
    const [doc] = await readDocuments(scan(), { baseDir: dir });
    const indexed = doc.pageStats.filter((p) => p.status === "indexed");
    expect(new Set(doc.pages)).toEqual(new Set(indexed.map((p) => p.page)));
    expect(
      indexed.length + doc.pagesWithoutText.length + doc.pagesLowText.length,
    ).toBe(doc.pageStats.length);
  });

  test("minPageChars sets the floor; 0 flags only empty pages", async () => {
    const [low] = await readDocuments(scan(), {
      baseDir: dir,
      minPageChars: 10,
    });
    expect(low.pagesLowText).toEqual([2]);
    const [none] = await readDocuments(scan(), {
      baseDir: dir,
      minPageChars: 0,
      warnNoText: false,
    });
    expect(none).not.toHaveProperty("pagesLowText");
    expect(none.pages).toEqual([1, 2, 4, 5]);
    expect(none.chunks).toContain("12");
  });

  test("loadDocuments takes minPageChars too", async () => {
    const docs = await loadDocuments(scan(), { baseDir: dir });
    expect(docs.map((d) => d.metadata.page)).toEqual([1, 5]);
    const all = await loadDocuments(scan(), {
      baseDir: dir,
      minPageChars: 0,
    });
    expect(all.map((d) => d.metadata.page)).toEqual([1, 2, 4, 5]);
  });

  test("a floor that isn't a whole number, 0 or more, is refused", async () => {
    for (const minPageChars of [-1, 2.5, "50"]) {
      await expect(
        readDocuments(scan(), { baseDir: dir, minPageChars }),
      ).rejects.toThrow(/minPageChars must be a whole number, 0 or more/);
    }
  });
});

describe("pages past the 1,000,000-character limit", () => {
  // A stand-in for unpdf: three pages of 600,000, 600,000 and 100 characters
  const fakeUnpdf = (texts) => async () => ({
    getDocumentProxy: async () => ({
      numPages: texts.length,
      getPage: async (n) => ({
        getTextContent: async () => ({ items: [{ str: texts[n - 1] }] }),
      }),
    }),
  });

  test("are flagged truncated, and the page the limit falls in is marked cut", async () => {
    const loader = new PDFLoader({
      importUnpdf: fakeUnpdf([
        "a ".repeat(300000),
        "b ".repeat(300000),
        "c ".repeat(50),
      ]),
    });
    const docs = await loader.load(scan());
    expect(docs.map((d) => d.metadata)).toEqual([
      { page: 1, chars: 599999 },
      { page: 2, chars: 599999, cut: 400001 },
      { page: 3, chars: 99, truncated: true },
    ]);
    expect(docs[2].chunk()).toEqual([]);
  });
  test("readDocuments and the dry run report them", async () => {
    // 600,000 characters a page, in lines of 60
    const page = (letter) =>
      Array.from({ length: 10000 }, () => `${letter.repeat(59)} `.trim());
    const big = path.join(dir, "big", "big.pdf");
    fs.mkdirSync(path.dirname(big), { recursive: true });
    fs.writeFileSync(big, makePdf([page("a"), page("b"), ["The last page."]]));
    const [doc] = await readDocuments(big, { baseDir: dir });
    const [first, second] = doc.pageStats;
    expect(first).toEqual({ page: 1, chars: 599999, status: "indexed" });
    expect(second).toEqual({
      page: 2,
      chars: 599999,
      status: "indexed",
      cut: 1000000 - 599999,
    });
    expect(doc.pageStats[2]).toEqual({
      page: 3,
      chars: 14,
      status: "truncated",
    });
    expect(doc).toMatchObject({ pagesTruncated: [3], truncated: true });
    expect(new Set(doc.pages)).toEqual(new Set([1, 2]));
    expect(warnings.map((w) => w.code)).toEqual(["RAG_PAGES_TRUNCATED"]);
    const lines = [];
    jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
    const {
      handleIngest,
    } = require("../../../src/cli/handlers/ingest-handler");
    const configPath = path.join(dir, "big", ".ragrc.json");
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        pipeline: [
          { stage: "loader", name: "auto" },
          { stage: "embedder", name: "local" },
          { stage: "retriever", name: "file-store" },
        ],
      }),
    );
    await handleIngest({ config: configPath, dryRun: true }, big);
    expect(lines.slice(1, 5)).toEqual([
      expect.stringMatching(
        /^ {2}big\.pdf \(\d+ chunks; 3 pages: 2 indexed, 1 flagged; hit the 1,000,000-character limit\)$/,
      ),
      "    p.1  599,999 chars  indexed",
      "    p.2  599,999 chars  indexed, cut after 400,001 chars at the 1,000,000-character limit",
      "    p.3       14 chars  left out: past the 1,000,000-character limit for one file",
    ]);
    expect(lines.slice(5)).toEqual([
      "⚠️  Some files pass the 1,000,000-character limit for one file and were cut. Split them to index all of their text:",
      "  big.pdf: page 3 left out",
    ]);
    expect(warnings[0].message).toBe(
      "big/big.pdf: the text passes the 1,000,000-character limit for one file; page 3 (1 of 3) was left out. Split the file to index all of it.",
    );
  });
});

describe("rag-pipeline ingest", () => {
  const { handleIngest } = require("../../../src/cli/handlers/ingest-handler");
  let configPath;
  let lines;
  beforeAll(() => {
    configPath = path.join(dir, ".ragrc.json");
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        pipeline: [
          { stage: "loader", name: "auto" },
          { stage: "embedder", name: "local" },
          { stage: "retriever", name: "file-store" },
        ],
      }),
    );
  });
  beforeEach(() => {
    lines = [];
    jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
    jest
      .spyOn(console, "error")
      .mockImplementation((...a) => lines.push(a.join(" ")));
  });

  test("--dry-run prints one line per page", async () => {
    await handleIngest({ config: configPath, dryRun: true }, scan());
    expect(lines).toEqual([
      "🧪 Dry run: would ingest 1 file(s)",
      "  docs/scan.pdf (2 chunks; 5 pages: 2 indexed, 3 flagged)",
      "    p.1  66 chars  indexed",
      "    p.2   2 chars  low text (under 50): run OCR, then re-ingest",
      "    p.3   0 chars  no text: run OCR, then re-ingest",
      "    p.4  21 chars  low text (under 50): run OCR, then re-ingest",
      "    p.5  63 chars  indexed",
      "⚠️  No text on some PDF pages. Scanned pages need OCR first, for example with OCRmyPDF:",
      "  docs/scan.pdf: no text on page 3",
      "⚠️  Too little text on some PDF pages (under 50 characters), left out of the index. Run OCR on the file, for example with OCRmyPDF, then ingest it again:",
      "  docs/scan.pdf: pages 2, 4 (p.2 2, p.4 21 chars)",
      "  If a page is short but complete, list it under ingest.keepPages in the config to index it.",
    ]);
    expect(warnings).toEqual([]);
  });

  test("--min-page-chars sets the floor", async () => {
    await handleIngest({ config: configPath, dryRun: true }, scan(), {
      minPageChars: 0,
    });
    expect(lines[1]).toBe(
      "  docs/scan.pdf (4 chunks; 5 pages: 4 indexed, 1 flagged)",
    );
  });

  test("ingest.minPageChars in the config sets it too", async () => {
    const withFloor = path.join(dir, "floor.ragrc.json");
    fs.writeFileSync(
      withFloor,
      JSON.stringify({
        ...JSON.parse(fs.readFileSync(configPath, "utf8")),
        ingest: { minPageChars: 10 },
      }),
    );
    await handleIngest({ config: withFloor, dryRun: true }, scan());
    expect(lines[1]).toBe(
      "  docs/scan.pdf (3 chunks; 5 pages: 3 indexed, 2 flagged)",
    );
    expect(lines).toContain(
      "    p.4  21 chars  indexed, but may be a scan: only header or footer text",
    );
  });

  test("ingest prints the flagged pages after the summary; --verbose lists every page", async () => {
    await handleIngest({ config: configPath, verbose: true }, scan());
    expect(lines[0]).toMatch(/^✅ Ingested 1 file\(s\), 2 chunk\(s\)\./);
    expect(lines).toContain(
      "  docs/scan.pdf: pages 2, 4 (p.2 2, p.4 21 chars)",
    );
    expect(lines).toContain(
      "  docs/scan.pdf (2 chunks; 5 pages: 2 indexed, 3 flagged)",
    );
    expect(lines).toContain(
      "    p.4  21 chars  low text (under 50): run OCR, then re-ingest",
    );
  });

  test("ingest's summary reports every page", async () => {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const summary = await ingest({
      config,
      configDir: dir,
      inputPath: scan(),
      warnNoText: false,
    });
    expect(summary.chunks).toBe(2);
    expect(summary.pageReports).toEqual([
      {
        source: "docs/scan.pdf",
        chunks: 2,
        pageStats: expect.arrayContaining([
          { page: 2, chars: 2, status: "low-text" },
        ]),
      },
    ]);
  });
});

/**
 * keepPages: a reviewed page that is short but complete stays in the index
 * on every re-ingest, while a scan that gives only its page number doesn't.
 */
describe("keepPages", () => {
  const { handleIngest } = require("../../../src/cli/handlers/ingest-handler");
  const SHORT = "This page is left blank on purpose.";
  const SOURCE = "docs/handbook.pdf";
  let keepDir;
  let file;
  let lines;
  beforeEach(() => {
    keepDir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-keep-pages-"));
    fs.mkdirSync(path.join(keepDir, "docs"));
    file = path.join(keepDir, "docs", "handbook.pdf");
    // p.2 is short and complete, p.3 is a scan with only its page number,
    // p.4 is a scan with no text
    fs.writeFileSync(
      file,
      makePdf([[VACATION], [SHORT], ["3"], SCAN, [REMOTE]]),
    );
    lines = [];
    jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
    jest
      .spyOn(console, "error")
      .mockImplementation((...a) => lines.push(a.join(" ")));
  });
  afterEach(() => fs.rmSync(keepDir, { recursive: true, force: true }));

  const configWith = (ingestSettings) => {
    const configPath = path.join(keepDir, ".ragrc.json");
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        pipeline: [
          { stage: "loader", name: "auto" },
          { stage: "embedder", name: "local" },
          {
            stage: "retriever",
            name: "file-store",
            config: { path: "index.json" },
          },
        ],
        ...(ingestSettings && { ingest: ingestSettings }),
      }),
    );
    return configPath;
  };
  const indexedPages = () => {
    const found = fs
      .readdirSync(keepDir, { recursive: true })
      .map(String)
      .find((f) => path.basename(f) === "index.json");
    const text = fs.readFileSync(path.join(keepDir, found), "utf8");
    return [VACATION, SHORT, REMOTE].map((t) => text.includes(t));
  };

  test("without it, both the short page and the page-number scan are flagged", async () => {
    const [doc] = await readDocuments(file, { baseDir: keepDir });
    expect(doc.pagesLowText).toEqual([2, 3]);
    expect(doc.pages).toEqual([1, 5]);
  });

  test("indexes the listed page only, under its original page number", async () => {
    const [doc] = await readDocuments(file, {
      baseDir: keepDir,
      keepPages: { [SOURCE]: [2] },
    });
    expect(doc.chunks).toEqual([VACATION, SHORT, REMOTE]);
    expect(doc.pages).toEqual([1, 2, 5]);
    expect(doc.pagesLowText).toEqual([3]);
    expect(doc.pageStats[1]).toEqual({
      page: 2,
      chars: SHORT.length,
      status: "indexed",
      kept: true,
    });
    const docs = await loadDocuments(file, {
      baseDir: keepDir,
      keepPages: { [SOURCE]: [2] },
    });
    expect(docs[1]).toEqual({
      id: `${SOURCE}#1`,
      content: SHORT,
      metadata: { source: SOURCE, chunk: 1, page: 2, kept: true },
    });
  });

  test("a kept page's chunks say so, with the reason, and only those", async () => {
    const reason = "Checked against the printed copy";
    const keepPages = { [SOURCE]: [1, { page: 2, reason }, { page: 3 }] };
    const docs = await loadDocuments(file, { baseDir: keepDir, keepPages });
    expect(docs.map((d) => d.metadata)).toEqual([
      // Listed, but it passes the length check
      { source: SOURCE, chunk: 0, page: 1 },
      { source: SOURCE, chunk: 1, page: 2, kept: true, keptReason: reason },
      { source: SOURCE, chunk: 2, page: 3, kept: true },
      { source: SOURCE, chunk: 3, page: 5 },
    ]);
  });

  test("the reason is stored in the index, and ingest prints it", async () => {
    const reason = "Section divider, checked";
    const config = configWith({
      keepPages: { [SOURCE]: [{ page: 2, reason }] },
    });
    await handleIngest({ config }, file);
    expect(lines).toContain(`    p.2: ${reason}`);
    const { retrieve } = require("../../../src/cli/services/rag-service");
    const [hit] = await retrieve({
      config: JSON.parse(fs.readFileSync(config, "utf8")),
      configDir: keepDir,
      question: SHORT,
      topK: 1,
    });
    expect(hit.metadata).toEqual({
      source: SOURCE,
      chunk: 1,
      page: 2,
      kept: true,
      keptReason: reason,
    });
  });

  test("the config schema takes page numbers and { page, reason }, and nothing else", () => {
    const Ajv = require("ajv");
    const schema = require("../../../.ragrc.schema.json");
    const {
      buildRagrcJsonSchema,
    } = require("../../../src/config/enhanced-ragrc-schema");
    for (const { keepPages } of [
      schema.properties.ingest.properties,
      buildRagrcJsonSchema().properties.ingest.properties,
    ]) {
      const check = new Ajv({ strict: false }).compile(keepPages);
      const valid = (pages) => check({ [SOURCE]: pages });
      expect(valid([2, { page: 3 }, { page: 5, reason: "checked" }])).toBe(
        true,
      );
      for (const entry of [
        0,
        "2",
        {},
        { page: 2, reason: "" },
        { page: 2, why: "x" },
      ]) {
        expect(valid([entry])).toBe(false);
      }
    }
  });

  test("reads ./ and Windows paths, and leaves other files alone", async () => {
    for (const key of [`./${SOURCE}`, "docs\\handbook.pdf"]) {
      const [doc] = await readDocuments(file, {
        baseDir: keepDir,
        keepPages: { [key]: [2] },
      });
      expect(doc.pages).toEqual([1, 2, 5]);
    }
    const [doc] = await readDocuments(file, {
      baseDir: keepDir,
      keepPages: { "docs/other.pdf": [2] },
    });
    expect(doc.pages).toEqual([1, 5]);
  });

  test("a page over the floor isn't marked kept, and a page with no text can't be kept", async () => {
    const [doc] = await readDocuments(file, {
      baseDir: keepDir,
      keepPages: { [SOURCE]: [1, 4] },
    });
    expect(doc.pageStats.some((p) => p.kept)).toBe(false);
    expect(doc.pagesWithoutText).toEqual([4]);
  });

  test("warns about listed pages the file doesn't have", async () => {
    const [doc] = await readDocuments(file, {
      baseDir: keepDir,
      keepPages: { [SOURCE]: [2, 9] },
    });
    expect(doc.keepPagesMissing).toEqual([9]);
    expect(warnings).toContainEqual({
      code: "RAG_KEEP_PAGES_MISSING",
      message:
        "docs/handbook.pdf: keepPages lists page 9, but the file has 5 pages. Check its page numbers again.",
    });
  });

  test("refuses anything but files with lists of page numbers", async () => {
    for (const keepPages of [
      [2],
      "docs/handbook.pdf",
      { [SOURCE]: 2 },
      { [SOURCE]: [0] },
      { [SOURCE]: ["2"] },
      { [SOURCE]: [null] },
      { [SOURCE]: [{ reason: "checked" }] },
      { [SOURCE]: [{ page: 0 }] },
      { [SOURCE]: [{ page: 2, reason: " " }] },
      { [SOURCE]: [{ page: 2, reason: 5 }] },
    ]) {
      await expect(
        readDocuments(file, { baseDir: keepDir, keepPages }),
      ).rejects.toThrow(/keepPages.*must be/);
    }
  });

  test("ingest.keepPages keeps the page in the index on every re-ingest", async () => {
    await handleIngest({ config: configWith() }, file);
    expect(indexedPages()).toEqual([true, false, true]);

    const config = configWith({ keepPages: { [SOURCE]: [2] } });
    for (const options of [{}, {}, { rebuild: true }]) {
      lines.length = 0;
      await handleIngest({ config }, file, options);
      expect(lines[0]).toBe(
        "✅ Ingested 1 file(s), 3 chunk(s). Index now holds 3 chunk(s).",
      );
      expect(indexedPages()).toEqual([true, true, true]);
      expect(lines).toContain("  docs/handbook.pdf: page 3 (p.3 1 chars)");
      expect(lines).toContain("  docs/handbook.pdf: page 2 (p.2 35 chars)");
    }
  });

  test("--dry-run says which page was kept, and which listed page is missing", async () => {
    const config = configWith({ keepPages: { [SOURCE]: [2, 9] } });
    await handleIngest({ config, dryRun: true }, file);
    expect(lines).toEqual([
      "🧪 Dry run: would ingest 1 file(s)",
      "  docs/handbook.pdf (3 chunks; 5 pages: 3 indexed, 2 flagged)",
      "    p.1  66 chars  indexed",
      "    p.2  35 chars  indexed: kept by ingest.keepPages (under 50)",
      "    p.3   1 chars  low text (under 50): run OCR, then re-ingest",
      "    p.4   0 chars  no text: run OCR, then re-ingest",
      "    p.5  63 chars  indexed",
      "⚠️  No text on some PDF pages. Scanned pages need OCR first, for example with OCRmyPDF:",
      "  docs/handbook.pdf: no text on page 4",
      "⚠️  Too little text on some PDF pages (under 50 characters), left out of the index. Run OCR on the file, for example with OCRmyPDF, then ingest it again:",
      "  docs/handbook.pdf: page 3 (p.3 1 chars)",
      "  If a page is short but complete, list it under ingest.keepPages in the config to index it.",
      "ℹ️  Short PDF pages indexed because ingest.keepPages lists them:",
      "  docs/handbook.pdf: page 2 (p.2 35 chars)",
      "ℹ️  ingest.keepPages approves these pages by number only, so another page in the same place would be approved too. If this is the text you checked, use these entries:",
      "  docs/handbook.pdf:",
      '    { "page": 2, "text": "This page is left blank on purpose." }',
      "⚠️  ingest.keepPages lists pages that these files don't have. Check their page numbers again:",
      "  docs/handbook.pdf: page 9 (the file has 5)",
    ]);
  });

  test("a mistake in ingest.keepPages stops --rebuild before it clears the index", async () => {
    const {
      FileVectorStore,
    } = require("../../../src/retrieval/file-vector-store");
    const clear = jest.spyOn(FileVectorStore.prototype, "clear");
    const config = JSON.parse(
      fs.readFileSync(configWith({ keepPages: { [SOURCE]: [0] } }), "utf8"),
    );
    await expect(
      ingest({ config, configDir: keepDir, inputPath: file, rebuild: true }),
    ).rejects.toThrow(
      'keepPages["docs/handbook.pdf"] must be a list of page numbers, counted from 1, or of { "page": 2, "reason": "...", "text": "..." } (got [0])',
    );
    expect(clear).not.toHaveBeenCalled();
  });
});

/** What the 4.4.0 check on Windows found (DevilsDev/rag-test#15) */
describe("4.4.0 recheck", () => {
  const { handleIngest } = require("../../../src/cli/handlers/ingest-handler");
  let mixedDir;
  let lines;
  const dryRun = async (pages, ingestSettings) => {
    fs.writeFileSync(path.join(mixedDir, "mixed.pdf"), makePdf(pages));
    const config = path.join(mixedDir, ".ragrc.json");
    fs.writeFileSync(
      config,
      JSON.stringify({
        pipeline: [
          { stage: "loader", name: "auto" },
          { stage: "embedder", name: "local" },
          {
            stage: "retriever",
            name: "file-store",
            config: { path: "index.json" },
          },
        ],
        ...(ingestSettings && { ingest: ingestSettings }),
      }),
    );
    const file = path.join(mixedDir, "mixed.pdf");
    await handleIngest({ config, dryRun: true }, file);
    await handleIngest({ config }, file);
  };
  beforeEach(() => {
    mixedDir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-mixed-"));
    lines = [];
    jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
  });
  afterEach(() => fs.rmSync(mixedDir, { recursive: true, force: true }));

  test('F-037: "no text on any page" only when every page is empty', async () => {
    await dryRun([["12"], SCAN, ["CONFIDENTIAL - page 3"]]);
    const noText = () => lines.filter((l) => l.includes(": no text on"));
    expect(noText()).toEqual([
      "  mixed.pdf: no text on page 2",
      "  mixed.pdf: no text on page 2",
    ]);
    expect(lines).toContain(
      "⚠️  Ingested 1 file(s), 0 chunk(s). Index now holds 0 chunk(s).",
    );
    lines.length = 0;
    await dryRun([SCAN, SCAN]);
    expect(noText()).toEqual([
      "  mixed.pdf: no text on any page",
      "  mixed.pdf: no text on any page",
    ]);
  });

  test("F-039: a null floor in the config is the default, and printed as 50", async () => {
    await dryRun([[VACATION], ["12"]], { minPageChars: null });
    expect(lines.join("\n")).toContain("(under 50 characters)");
    expect(lines.join("\n")).not.toContain("null");
  });

  test("--min-page-chars takes digits only", () => {
    const { EnhancedCLI } = require("../../../src/cli/enhanced-cli-commands");
    const option = new EnhancedCLI().program.commands
      .find((c) => c.name() === "ingest")
      .options.find((o) => o.long === "--min-page-chars");
    expect(option.parseArg("20")).toBe(20);
    for (const value of ["-1", "2.5", "1e2", "abc", ""]) {
      expect(() => option.parseArg(value)).toThrow(
        "Expected a whole number, 0 or more.",
      );
    }
  });
});

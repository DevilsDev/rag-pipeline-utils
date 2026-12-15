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

/** A minimal PDF with one Helvetica text line per string, per page. */
function makePdf(pages) {
  const objects = [
    null,
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  pages.forEach((lines, i) => {
    const stream = lines.length
      ? `BT /F1 10 Tf ${lines.map((l, j) => `1 0 0 1 72 ${720 - (j % 50) * 12} Tm (${l}) Tj`).join(" ")} ET`
      : "";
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
  // p.2 a folio, p.3 nothing, p.4 a stamp: the scanned pages of a handbook
  fs.writeFileSync(
    path.join(dir, "docs", "scan.pdf"),
    makePdf([[VACATION], ["12"], [], ["CONFIDENTIAL - page 4"], [REMOTE]]),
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
      { page: 2, chars: 2 },
      { page: 3, chars: 0, noText: true },
      { page: 4, chars: 21 },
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
          "docs/scan.pdf: too little text on pages 2, 4 (2 of 5; under 50 characters: p.2 2, p.4 21), left out of the index. Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF, then ingest it again.",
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
    expect(lines).toContain("    p.4  21 chars  indexed");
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

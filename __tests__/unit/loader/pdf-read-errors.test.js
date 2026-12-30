"use strict";

/**
 * Ingestion names the file (and page) it failed on, and reports PDF pages
 * that gave no text (KolmoPDF's suggestions after the 4.2.1 new-user run).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PDFLoader } = require("../../../src/loader/pdf-loader");
const { readDocuments } = require("../../../src/loader/document-reader");
const { ingest } = require("../../../src/cli/services/rag-service");

const FIXTURES = path.join(__dirname, "../../fixtures/loaders");
// Kept out of fixtures/loaders, which other tests read as a folder
const PROBLEMS = path.join(__dirname, "../../fixtures/pdf-problems");

let dir;
let warnings;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-pdf-errors-"));
  fs.mkdirSync(path.join(dir, "docs"));
  for (const name of ["damaged.pdf", "scanned-pages.pdf"]) {
    fs.copyFileSync(path.join(PROBLEMS, name), path.join(dir, "docs", name));
  }
  for (const name of ["blank.pdf", "handbook.pdf"]) {
    fs.copyFileSync(path.join(FIXTURES, name), path.join(dir, "docs", name));
  }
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

const file = (name) => path.join(dir, "docs", name);

describe("a file that can't be read", () => {
  test("the error names the file, relative to baseDir, and keeps the cause", async () => {
    const error = await readDocuments(file("damaged.pdf"), {
      baseDir: dir,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/^Could not read docs\/damaged\.pdf: \S/);
    expect(error.file).toBe("docs/damaged.pdf");
    expect(error.page).toBeUndefined();
    expect(error.cause).toBeInstanceOf(Error);
    expect(error.message).toContain(error.cause.message);
  });

  test("a page that fails is named too", async () => {
    const broken = new Error("Bad XRef entry");
    const pdf = {
      numPages: 3,
      getPage: async (n) => {
        if (n === 2) throw broken;
        return {
          getTextContent: async () => ({
            items: [{ str: `Text of page ${n}.`, hasEOL: false }],
          }),
        };
      },
      destroy: jest.fn(async () => {}),
    };
    const loader = new PDFLoader({
      importUnpdf: async () => ({ getDocumentProxy: async () => pdf }),
    });
    const error = await loader.load(file("handbook.pdf")).catch((e) => e);
    expect(error.message).toMatch(/handbook\.pdf, page 2: Bad XRef entry$/);
    expect(error.page).toBe(2);
    expect(error.cause).toBe(broken);
    expect(pdf.destroy).toHaveBeenCalled();
  });

  test("readDocuments reports that page with the relative path", async () => {
    jest.spyOn(PDFLoader.prototype, "load").mockImplementation(async (p) => {
      const e = new Error(`Could not read ${p}, page 4: Bad XRef entry`);
      e.cause = new Error("Bad XRef entry");
      e.file = p;
      e.page = 4;
      throw e;
    });
    await expect(
      readDocuments(file("handbook.pdf"), { baseDir: dir }),
    ).rejects.toMatchObject({
      message: "Could not read docs/handbook.pdf, page 4: Bad XRef entry",
      file: "docs/handbook.pdf",
      page: 4,
    });
  });

  test("pdf.js's 'Indexing all PDF objects' notice is not printed", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await readDocuments(file("damaged.pdf"), { baseDir: dir }).catch(() => {});
    const printed = [...log.mock.calls, ...warn.mock.calls].flat().join("\n");
    expect(printed).not.toMatch(/Indexing all PDF objects/);
  });

  test("ingest fails with the file's name", async () => {
    const config = {
      pipeline: [
        { stage: "loader", name: "auto" },
        { stage: "embedder", name: "local" },
        { stage: "retriever", name: "file-store" },
      ],
    };
    await expect(
      ingest({ config, configDir: dir, inputPath: file("damaged.pdf") }),
    ).rejects.toThrow(/^Could not read docs\/damaged\.pdf: /);
  });
});

describe("PDF pages with no text", () => {
  test("the loader marks them", async () => {
    const docs = await new PDFLoader().load(file("scanned-pages.pdf"));
    expect(docs.map((d) => d.metadata)).toEqual([
      { page: 1, chars: 66 },
      { page: 2, chars: 0, noText: true },
      { page: 3, chars: 0, noText: true },
      { page: 4, chars: 63 },
    ]);
  });

  test("readDocuments lists them and warns once for the file", async () => {
    const [doc] = await readDocuments(file("scanned-pages.pdf"), {
      baseDir: dir,
    });
    expect(doc).toEqual({
      source: "docs/scanned-pages.pdf",
      chunks: [
        "Full-time employees receive twenty days of paid vacation per year.",
        "Remote work is allowed two days per week with manager approval.",
      ],
      pages: [1, 4],
      pageStats: [
        { page: 1, chars: 66, status: "indexed" },
        { page: 2, chars: 0, status: "no-text" },
        { page: 3, chars: 0, status: "no-text" },
        { page: 4, chars: 63, status: "indexed" },
      ],
      pagesWithoutText: [2, 3],
    });
    expect(warnings).toEqual([
      {
        code: "RAG_PAGES_WITHOUT_TEXT",
        message:
          "docs/scanned-pages.pdf: no text on pages 2-3 (2 of 4). Scanned pages have no text layer: run OCR on the file first, for example with OCRmyPDF.",
      },
    ]);
  });

  test("a PDF with nothing on any page says so", async () => {
    const [doc] = await readDocuments(file("blank.pdf"), { baseDir: dir });
    expect(doc.chunks).toEqual([]);
    expect(doc.pagesBlank).toEqual([1]);
    expect(doc).not.toHaveProperty("pagesWithoutText");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toEqual({
      code: "RAG_PAGES_WITHOUT_TEXT",
      message:
        "docs/blank.pdf: every page is blank (no text, image or drawing), so nothing was read from it.",
    });
  });

  test("a PDF with text on every page gets no warning or list", async () => {
    const [doc] = await readDocuments(file("handbook.pdf"), { baseDir: dir });
    expect(doc).not.toHaveProperty("pagesWithoutText");
    expect(warnings).toEqual([]);
  });

  test("ingest's summary lists the file", async () => {
    const config = {
      pipeline: [
        { stage: "loader", name: "auto" },
        { stage: "embedder", name: "local" },
        { stage: "retriever", name: "file-store" },
      ],
    };
    const summary = await ingest({
      config,
      configDir: dir,
      inputPath: file("scanned-pages.pdf"),
    });
    expect(summary.withoutText).toEqual([
      { source: "docs/scanned-pages.pdf", pages: [2, 3], total: 4 },
    ]);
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

  test("prints the pages with no text after the summary, without Node warnings", async () => {
    await handleIngest({ config: configPath }, file("scanned-pages.pdf"));
    expect(lines[0]).toMatch(/^✅ Ingested 1 file\(s\), 2 chunk\(s\)\./);
    expect(lines.slice(1)).toEqual([
      "⚠️  No text on some PDF pages. Scanned pages need OCR first, for example with OCRmyPDF:",
      "  docs/scanned-pages.pdf: no text on pages 2-3",
    ]);
    expect(warnings).toEqual([]);
  });

  test("--dry-run says a blank page needs no OCR", async () => {
    await handleIngest({ config: configPath, dryRun: true }, file("blank.pdf"));
    expect(lines).toEqual([
      "🧪 Dry run: would ingest 1 file(s)",
      "  docs/blank.pdf (0 chunks; 1 page: 0 indexed, 1 blank, 0 flagged)",
      "    p.1  0 chars  blank: no text, image or drawing",
      "ℹ️  Blank PDF pages (no text, image or drawing), left out. They need no OCR:",
      "  docs/blank.pdf: every page",
    ]);
  });

  test("a damaged file is named in the error", async () => {
    try {
      await handleIngest({ config: configPath }, file("damaged.pdf"));
      expect(lines.join("\n")).toMatch(
        /Ingestion failed: Could not read docs\/damaged\.pdf: /,
      );
      expect(process.exitCode).toBe(1);
    } finally {
      // Jest runs other test files in this process
      process.exitCode = undefined;
    }
  });
});

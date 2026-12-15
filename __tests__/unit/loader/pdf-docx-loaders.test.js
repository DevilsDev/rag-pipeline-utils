"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { PDFLoader } = require("../../../src/loader/pdf-loader");
const { DOCXLoader } = require("../../../src/loader/docx-loader");
const {
  readDocuments,
  SUPPORTED_EXTENSIONS,
} = require("../../../src/loader/document-reader");
const { ingest, retrieve } = require("../../../src/cli/services/rag-service");

const FIXTURES = path.join(__dirname, "../../fixtures/loaders");
const fixture = (name) => path.join(FIXTURES, name);

// unpdf and mammoth are optional peers: PDF and Word files load when they
// are installed and fail with MISSING_DEPENDENCY when they aren't.
describe("PDFLoader", () => {
  test("returns one document per page, with its page number", async () => {
    const docs = await new PDFLoader().load(fixture("handbook.pdf"));
    expect(docs.map((d) => d.metadata)).toEqual([
      { page: 1, chars: 66 },
      { page: 2, chars: 63 },
    ]);
    expect(docs.map((d) => d.chunk())).toEqual([
      ["Full-time employees receive twenty days of paid vacation per year."],
      ["Remote work is allowed two days per week with manager approval."],
    ]);
  });

  test("a page without a text layer yields no chunks", async () => {
    const docs = await new PDFLoader().load(fixture("blank.pdf"));
    expect(docs.flatMap((d) => d.chunk())).toEqual([]);
  });

  test("a missing unpdf (ESM import) becomes MISSING_DEPENDENCY; a module missing inside it does not", async () => {
    const { missingPeer } = require("../../../src/utils/optional-peer");
    const error = new Error(
      "Cannot find package 'unpdf' imported from /app/pdf-loader.js",
    );
    error.code = "ERR_MODULE_NOT_FOUND";
    expect(missingPeer(error, "unpdf", "hint")).toMatchObject({
      code: "MISSING_DEPENDENCY",
      message: "hint",
    });
    const inner = new Error(
      "Cannot find package 'pdfjs-dist' imported from /app/unpdf.mjs",
    );
    inner.code = "ERR_MODULE_NOT_FOUND";
    expect(missingPeer(inner, "unpdf", "hint")).toBe(inner);
  });
});

describe("DOCXLoader", () => {
  let freshLoader;
  beforeEach(() => {
    freshLoader = () => {
      let Loader;
      jest.isolateModules(() => {
        ({ DOCXLoader: Loader } = require("../../../src/loader/docx-loader"));
      });
      return new Loader();
    };
  });
  afterEach(() => jest.dontMock("mammoth"));

  test("extracts the paragraphs of a Word document", async () => {
    const docs = await new DOCXLoader().load(fixture("policy.docx"));
    expect(docs.flatMap((d) => d.chunk())).toEqual([
      "Expense reports are due within thirty days. " +
        "Receipts are required for amounts over fifty dollars.",
    ]);
  });

  test("a document with headings is chunked by section, headings first, like Markdown", async () => {
    const docs = await new DOCXLoader().load(fixture("headings.docx"));
    const chunks = docs.flatMap((d) => d.chunk());
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toBe(
      "# Remote work policy\n## How often\n\nRemote work is allowed two days per week with manager approval. New employees work from the office for their first month.",
    );
    expect(
      chunks[1].startsWith("# Remote work policy\n## Equipment at home\n\n"),
    ).toBe(true);
  });

  test("headingsMarkdown maps headings and paragraphs, tables included; null without headings", () => {
    const { headingsMarkdown } = require("../../../src/loader/docx-loader");
    const text = (value) => ({ type: "text", value });
    const run = (...children) => ({ type: "run", children });
    const para = (styleName, ...words) => ({
      type: "paragraph",
      styleName,
      children: [run(...words.map(text))],
    });
    const doc = {
      type: "document",
      children: [
        para("Heading 1", "Leave"),
        para(null, "Ask HR ", "& your manager."),
        para("heading 2", "Sick"),
        {
          type: "table",
          children: [{ type: "tableRow", children: [para(null, "<Call in>")] }],
        },
        para(null, "  "),
      ],
    };
    expect(headingsMarkdown(doc)).toBe(
      "# Leave\n\nAsk HR & your manager.\n\n## Sick\n\n<Call in>",
    );
    expect(
      headingsMarkdown({
        type: "document",
        children: [para(null, "No headings.")],
      }),
    ).toBeNull();
  });

  test("rejects with MISSING_DEPENDENCY and the install command when mammoth is missing", async () => {
    jest.doMock("mammoth", () => {
      const error = new Error("Cannot find module 'mammoth'");
      error.code = "MODULE_NOT_FOUND";
      throw error;
    });
    await expect(
      freshLoader().load(fixture("policy.docx")),
    ).rejects.toMatchObject({
      code: "MISSING_DEPENDENCY",
      message: expect.stringMatching(/npm install mammoth/),
    });
  });

  test("importing the loader does not load mammoth", () => {
    jest.doMock("mammoth", () => {
      throw new Error("mammoth loaded on import");
    });
    expect(() => freshLoader()).not.toThrow();
  });
});

describe("readDocuments and ingest with PDF and Word files", () => {
  let dir;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-pdf-docx-"));
    fs.mkdirSync(path.join(dir, "docs"));
    for (const name of ["handbook.pdf", "policy.docx"]) {
      fs.copyFileSync(fixture(name), path.join(dir, "docs", name));
    }
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  test(".pdf and .docx are supported extensions", () => {
    expect(SUPPORTED_EXTENSIONS).toEqual(
      expect.arrayContaining([".pdf", ".docx"]),
    );
  });

  test("PDF chunks carry their pages; other files have no pages", async () => {
    const [pdf] = await readDocuments(path.join(dir, "docs", "handbook.pdf"), {
      baseDir: dir,
    });
    expect(pdf).toEqual({
      source: "docs/handbook.pdf",
      chunks: [
        "Full-time employees receive twenty days of paid vacation per year.",
        "Remote work is allowed two days per week with manager approval.",
      ],
      pages: [1, 2],
      pageStats: [
        { page: 1, chars: 66, status: "indexed" },
        { page: 2, chars: 63, status: "indexed" },
      ],
    });
    const [docx] = await readDocuments(path.join(dir, "docs", "policy.docx"), {
      baseDir: dir,
    });
    expect(docx).not.toHaveProperty("pages");
    expect(docx).not.toHaveProperty("pageStats");
    expect(docx.source).toBe("docs/policy.docx");
  });

  test("ingest stores the page in each PDF chunk's metadata", async () => {
    const config = {
      pipeline: [
        { stage: "loader", name: "auto" },
        { stage: "embedder", name: "local" },
        { stage: "retriever", name: "file-store" },
      ],
    };
    // One file at a time: reading a directory goes through fast-glob, which
    // doesn't settle under this suite's jest setup (the e2e tests cover it)
    for (const name of ["handbook.pdf", "policy.docx"]) {
      await ingest({
        config,
        configDir: dir,
        inputPath: path.join(dir, "docs", name),
      });
    }
    const results = await retrieve({
      config,
      configDir: dir,
      question: "How many vacation days do full-time employees get?",
      topK: 1,
    });
    expect(results[0].metadata).toEqual({
      source: "docs/handbook.pdf",
      chunk: 0,
      page: 1,
    });
  });
});

describe("a folder read without the optional peer", () => {
  let dir;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-no-peer-"));
    fs.copyFileSync(fixture("policy.docx"), path.join(dir, "a.docx"));
    fs.copyFileSync(fixture("policy.docx"), path.join(dir, "b.docx"));
    fs.writeFileSync(path.join(dir, "notes.txt"), "A real sentence here.");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  afterEach(() => jest.dontMock("mammoth"));

  const isolatedReader = () => {
    jest.doMock("mammoth", () => {
      const error = new Error("Cannot find module 'mammoth'");
      error.code = "MODULE_NOT_FOUND";
      throw error;
    });
    let reader;
    jest.isolateModules(() => {
      reader = require("../../../src/loader/document-reader");
    });
    return reader;
  };

  test("skips those files with one warning and reads the rest", async () => {
    const { readDocuments: read } = isolatedReader();
    const emit = jest
      .spyOn(process, "emitWarning")
      .mockImplementation(() => {});
    try {
      const docs = await read(dir, { baseDir: dir });
      expect(docs.map((d) => d.source)).toEqual(["notes.txt"]);
      const warnings = emit.mock.calls.filter(
        ([, o]) => o?.code === "RAG_SKIPPED_MISSING_PEER",
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0][0]).toMatch(/Skipped 2 \.docx file\(s\)/);
      expect(warnings[0][0]).toMatch(/npm install mammoth/);
    } finally {
      emit.mockRestore();
    }
  });

  test("a single file of that type still fails with MISSING_DEPENDENCY", async () => {
    const { readDocuments: read } = isolatedReader();
    await expect(
      read(path.join(dir, "a.docx"), { baseDir: dir }),
    ).rejects.toMatchObject({ code: "MISSING_DEPENDENCY" });
  });
});

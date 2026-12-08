"use strict";

const path = require("path");
const {
  loadDocuments,
  readDocuments,
} = require("../../../src/loader/document-reader");
const index = require("../../../src/index");

const FIXTURES = path.join(__dirname, "../../fixtures/loaders");
const ROOT = path.join(__dirname, "../../..");

// loadDocuments is the CLI's ingest loader, exported: the same files,
// chunks and ids as `rag-pipeline ingest`, as documents for store().
describe("loadDocuments", () => {
  test("is exported from the main package", () => {
    expect(index.loadDocuments).toBe(loadDocuments);
  });

  test("returns one document per chunk, with the CLI's ids and metadata", async () => {
    const docs = await loadDocuments(path.join(FIXTURES, "handbook.pdf"), {
      baseDir: ROOT,
    });
    expect(docs).toEqual([
      {
        id: "__tests__/fixtures/loaders/handbook.pdf#0",
        content:
          "Full-time employees receive twenty days of paid vacation per year.",
        metadata: {
          source: "__tests__/fixtures/loaders/handbook.pdf",
          chunk: 0,
          page: 1,
        },
      },
      {
        id: "__tests__/fixtures/loaders/handbook.pdf#1",
        content:
          "Remote work is allowed two days per week with manager approval.",
        metadata: {
          source: "__tests__/fixtures/loaders/handbook.pdf",
          chunk: 1,
          page: 2,
        },
      },
    ]);
  });

  test("matches readDocuments chunk for chunk on a directory", async () => {
    const files = await readDocuments(FIXTURES, { baseDir: FIXTURES });
    const docs = await loadDocuments(FIXTURES, { baseDir: FIXTURES });
    expect(docs.map((d) => d.id)).toEqual(
      files.flatMap((f) => f.chunks.map((_, i) => `${f.source}#${i}`)),
    );
    expect(docs.map((d) => d.content)).toEqual(files.flatMap((f) => f.chunks));
    expect(docs.every((d) => !d.metadata.source.includes("\\"))).toBe(true);
  });

  test("ids are relative to process.cwd() by default", async () => {
    const docs = await loadDocuments(path.join(FIXTURES, "handbook.pdf"));
    expect(docs[0].metadata.source).toBe(
      path
        .relative(process.cwd(), path.join(FIXTURES, "handbook.pdf"))
        .split(path.sep)
        .join("/"),
    );
  });
});

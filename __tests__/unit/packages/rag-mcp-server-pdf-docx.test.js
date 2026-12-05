/**
 * @devilsdev/rag-mcp-server reads .pdf (one page at a time, each passage
 * keeping its page) and .docx files, like `rag-pipeline ingest`.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");

const PKG = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "packages",
  "rag-mcp-server",
);
const BIN = path.join(PKG, "bin", "rag-mcp-server.js");
const FIXTURES = path.join(__dirname, "..", "..", "fixtures", "loaders");
const { readPassages, SUPPORTED_EXTENSIONS } = require(
  path.join(PKG, "lib", "documents.js"),
);

jest.setTimeout(60000);

let dir;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-mcp-pdf-docx-"));
  for (const name of ["handbook.pdf", "blank.pdf", "policy.docx"]) {
    fs.copyFileSync(path.join(FIXTURES, name), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, "broken.pdf"), "not a pdf");
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

test("lists .pdf and .docx as supported", () => {
  expect(SUPPORTED_EXTENSIONS).toEqual(
    expect.arrayContaining([".pdf", ".docx"]),
  );
});

test("reads PDF pages with their page numbers and Word paragraphs", async () => {
  const warnings = [];
  const passages = await readPassages(dir, {
    onWarning: (m) => warnings.push(m),
  });
  expect(passages).toEqual([
    {
      id: "handbook.pdf#0",
      source: "handbook.pdf",
      text: "Full-time employees receive twenty days of paid vacation per year.",
      page: 1,
    },
    {
      id: "handbook.pdf#1",
      source: "handbook.pdf",
      text: "Remote work is allowed two days per week with manager approval.",
      page: 2,
    },
    {
      id: "policy.docx#0",
      source: "policy.docx",
      text:
        "Expense reports are due within thirty days. " +
        "Receipts are required for amounts over fifty dollars.",
    },
  ]);
  // A PDF with no text layer gives no passages; an unreadable one is
  // skipped with a warning and the rest are still read.
  expect(warnings).toEqual([expect.stringMatching(/^skipped broken\.pdf: /)]);
});

test("reads one PDF passed on its own", async () => {
  const passages = await readPassages(path.join(dir, "handbook.pdf"));
  expect(passages.map((p) => p.page)).toEqual([1, 2]);
});

test("search_documents returns the page of a PDF passage", async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN, dir],
    stderr: "pipe",
  });
  const client = new Client({ name: "pdf-docx-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    const result = await client.callTool({
      name: "search_documents",
      arguments: { query: "Can I work remotely?" },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.passages[0]).toEqual({
      id: "handbook.pdf#1",
      source: "handbook.pdf",
      page: 2,
      score: expect.any(Number),
      text: "Remote work is allowed two days per week with manager approval.",
    });

    const expenses = await client.callTool({
      name: "search_documents",
      arguments: { query: "When are expense reports due?" },
    });
    const [top] = expenses.structuredContent.passages;
    expect(top.source).toBe("policy.docx");
    expect(top).not.toHaveProperty("page");
  } finally {
    await client.close();
  }
});

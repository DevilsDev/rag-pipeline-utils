/**
 * @devilsdev/rag-mcp-server in 4.2: the v2 MCP SDK serving both protocol
 * eras over stdio, search modes, repair_answer and the --paraphrase option.
 * No network: the paraphrase check runs with a stand-in model.
 */

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  Client: LegacyClient,
} = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport: LegacyStdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { Client } = require("@modelcontextprotocol/client");
const { StdioClientTransport } = require("@modelcontextprotocol/client/stdio");

// createServer's checks run with a stand-in paraphrase model (before
// server.js loads)
require("../../fixtures/mcp-check-worker/use-check-worker")(
  path.join(__dirname, "../../fixtures/mcp-check-worker/fake-paraphrase.js"),
);
const {
  buildIndex,
  createServer,
} = require("../../../packages/rag-mcp-server/lib/server");

const BIN = path.join(
  __dirname,
  "../../../packages/rag-mcp-server/bin/rag-mcp-server.js",
);

jest.setTimeout(60000);

let docs;

beforeAll(() => {
  docs = fs.mkdtempSync(path.join(os.tmpdir(), "rag-mcp-server-42-"));
  fs.writeFileSync(
    path.join(docs, "vacation.md"),
    "# Vacation policy\n\nFull-time employees receive twenty days of paid vacation per year. Unused days carry over until the end of March.\n",
  );
  fs.writeFileSync(
    path.join(docs, "codes.txt"),
    "Expense code XR-7731 covers travel to client sites. Expense reports are due on the fifth of each month.",
  );
  fs.writeFileSync(
    path.join(docs, "remote.md"),
    "# Remote work\n\nEmployees may work remotely two days a week and must keep core hours.\n",
  );
});

const stdio = (args) => ({
  command: process.execPath,
  args: [BIN, docs, ...args],
  stderr: "pipe",
});

describe("protocol eras over stdio", () => {
  test("a 2026-07-28 client connects without a handshake and calls every tool", async () => {
    const client = new Client(
      { name: "modern", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await client.connect(new StdioClientTransport(stdio([])));
    try {
      expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        "check_answer",
        "repair_answer",
        "search_documents",
      ]);
      const search = await client.callTool({
        name: "search_documents",
        arguments: { query: "vacation days", topK: 1 },
      });
      expect(search.structuredContent.passages[0].id).toBe("vacation.md#0");
      const repair = await client.callTool({
        name: "repair_answer",
        arguments: {
          answer:
            "Full-time employees receive twenty days of paid vacation per year. They also get a company car.",
        },
      });
      expect(repair.structuredContent.removed).toEqual([
        "They also get a company car.",
      ]);
    } finally {
      await client.close();
    }
  });

  test("a 2025-era client still connects with initialize", async () => {
    const client = new LegacyClient({ name: "legacy", version: "1.0.0" });
    await client.connect(new LegacyStdioClientTransport(stdio([])));
    try {
      expect(client.getServerVersion().name).toBe("rag-mcp-server");
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("repair_answer");
    } finally {
      await client.close();
    }
  });
});

describe("search modes", () => {
  let index;
  beforeAll(async () => {
    index = await buildIndex(docs);
  });

  test("bm25 ranks by keyword and hybrid fuses both rankings", async () => {
    const bm25 = await index.search("XR-7731", 3, "bm25");
    expect(bm25[0].id).toBe("codes.txt#0");
    expect(bm25.every((p) => p.score > 0)).toBe(true);
    const hybrid = await index.search("paid vacation days", 2, "hybrid");
    expect(hybrid[0].id).toBe("vacation.md#0");
    expect(hybrid.length).toBeLessThanOrEqual(2);
    // Fused reciprocal rank scores: two first places at k = 60
    expect(hybrid[0].score).toBeCloseTo(2 / 61, 4);
  });

  test("passages that share no terms are left out in every mode", async () => {
    for (const mode of ["vector", "bm25", "hybrid"]) {
      expect(await index.search("zebra quantum", 3, mode)).toEqual([]);
    }
  });

  test("search_documents takes a mode and reports the one that ran", async () => {
    const server = createServer(index, { defaultSearchMode: "hybrid" });
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new LegacyClient({ name: "modes", version: "1.0.0" });
    await client.connect(clientSide);
    try {
      const byDefault = await client.callTool({
        name: "search_documents",
        arguments: { query: "vacation" },
      });
      expect(byDefault.structuredContent.mode).toBe("hybrid");
      const bm25 = await client.callTool({
        name: "search_documents",
        arguments: { query: "XR-7731", mode: "bm25" },
      });
      expect(bm25.structuredContent.mode).toBe("bm25");
      expect(bm25.structuredContent.passages[0].source).toBe("codes.txt");
      const bad = await client.callTool({
        name: "search_documents",
        arguments: { query: "vacation", mode: "semantic" },
      });
      expect(bad.isError).toBe(true);
    } finally {
      await client.close();
    }
  });

  test("createServer refuses an unknown default mode", () => {
    expect(() => createServer(index, { defaultSearchMode: "x" })).toThrow(
      /defaultSearchMode/,
    );
  });

  test("--search-mode is checked before indexing", () => {
    const r = spawnSync(
      process.execPath,
      [BIN, docs, "--search-mode", "semantic"],
      {
        encoding: "utf8",
      },
    );
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(
      /--search-mode .* must be one of vector, bm25, hybrid/,
    );
  });
});

describe("repair_answer", () => {
  let client;
  beforeAll(async () => {
    const index = await buildIndex(docs);
    const server = createServer(index);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    client = new LegacyClient({ name: "repair", version: "1.0.0" });
    await client.connect(clientSide);
  });
  afterAll(async () => {
    await client.close();
  });

  const repair = (args) =>
    client.callTool({ name: "repair_answer", arguments: args });

  test("removes unsupported sentences and checks again", async () => {
    const r = await repair({
      answer:
        "Full-time employees receive twenty days of paid vacation per year.\n\nThey also get a company car.",
      sources: [
        {
          id: "v",
          text: "Full-time employees receive twenty days of paid vacation per year.",
        },
      ],
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual({
      answer:
        "Full-time employees receive twenty days of paid vacation per year.",
      changed: true,
      removed: ["They also get a company car."],
      usedFallback: false,
      before: expect.objectContaining({
        grounded: false,
        groundedness: 0.5,
        unsupported: ["They also get a company car."],
      }),
      after: expect.objectContaining({ grounded: true, groundedness: 1 }),
      sources: [{ id: "v" }],
    });
    expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
  });

  test("a supported answer comes back unchanged", async () => {
    const answer = "Expense reports are due on the fifth of each month.";
    const r = await repair({
      answer,
      question: "When are expense reports due?",
    });
    expect(r.structuredContent.answer).toBe(answer);
    expect(r.structuredContent.changed).toBe(false);
    expect(r.structuredContent.sources[0]).toEqual({
      id: "codes.txt#0",
      source: "codes.txt",
    });
  });

  test("an answer with nothing supported becomes the fallback abstention", async () => {
    const r = await repair({
      answer: "Employees get a company car.",
      sources: ["Full-time employees receive twenty days of paid vacation."],
    });
    expect(r.structuredContent.usedFallback).toBe(true);
    expect(r.structuredContent.answer).toBe(
      "The sources don't contain an answer to this.",
    );
  });

  test("the input limits apply as for check_answer", async () => {
    const big = "Cats sleep. ".repeat(20000);
    const r = await repair({ answer: big.slice(0, 60000), sources: ["x"] });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/--max-answer-chars/);
  });
});

describe("--paraphrase (stand-in model)", () => {
  const answer =
    "Staff get twenty days off with pay each year. They also get a company car.";
  const sources = [
    {
      id: "v",
      text: "Full-time employees receive twenty days of paid vacation per year.",
    },
  ];

  async function connected(options) {
    const server = createServer({ size: 1, search: async () => [] }, options);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new LegacyClient({ name: "paraphrase", version: "1.0.0" });
    await client.connect(clientSide);
    return client;
  }

  test("check_answer and repair_answer keep a paraphrase the model supports", async () => {
    const client = await connected({ paraphrase: true });
    try {
      const check = await client.callTool({
        name: "check_answer",
        arguments: { answer, sources },
      });
      expect(check.structuredContent.unsupported).toEqual([
        "They also get a company car.",
      ]);
      expect(check.structuredContent.paraphrased).toEqual([
        {
          sentence: "Staff get twenty days off with pay each year.",
          sourceId: "v",
          score: 0.95,
        },
      ]);
      const tools = await client.listTools();
      expect(
        tools.tools.find((t) => t.name === "check_answer").description,
      ).toMatch(/local paraphrase model/);
      const repaired = await client.callTool({
        name: "repair_answer",
        arguments: { answer, sources },
      });
      expect(repaired.structuredContent.answer).toBe(
        "Staff get twenty days off with pay each year.",
      );
      expect(repaired.structuredContent.after.paraphrased).toHaveLength(1);
    } finally {
      await client.close();
    }
  });

  test("without it the lexical check rejects the paraphrase", async () => {
    const client = await connected({});
    try {
      const check = await client.callTool({
        name: "check_answer",
        arguments: { answer, sources },
      });
      expect(check.structuredContent.groundedness).toBe(0);
      expect(check.structuredContent).not.toHaveProperty("paraphrased");
    } finally {
      await client.close();
    }
  });
});

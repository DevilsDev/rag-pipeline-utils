/**
 * `serve` reports the configured reranker as `query --json` does (F-018 of
 * the 4.2.1 new-user test run, rechecked on 4.3.0).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

jest.mock("../../../src/cli/services/rag-service", () => ({
  query: jest.fn(async () => ({
    answer: null,
    results: [{ id: "docs/a.md#0", content: "A", relevanceScore: 0.9 }],
    timings: [],
    durationMs: 1,
  })),
}));

const { DevServer } = require("../../../src/dev/dev-server");

function writeConfig(dir, pipeline) {
  const file = path.join(dir, ".ragrc.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      pipeline,
      embedder: { type: "local" },
      retriever: { type: "file", path: ".rag/index.json" },
    }),
  );
  return file;
}

describe("DevServer /query rerank", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-serve-rerank-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("adds rerank when the config has a cross-encoder stage", async () => {
    const configPath = writeConfig(dir, [
      { stage: "reranker", name: "cross-encoder" },
    ]);
    const server = new DevServer({ configPath });
    const result = await server._runQuery({ question: "q", topK: 3 });
    expect(result.rerank).toEqual({ model: expect.any(String) });
    expect(result.results).toHaveLength(1);
    expect(result).not.toHaveProperty("timings");
  });

  test("no rerank without a reranker stage", async () => {
    const configPath = writeConfig(dir, []);
    const server = new DevServer({ configPath });
    const result = await server._runQuery({ question: "q", topK: 3 });
    expect(result).not.toHaveProperty("rerank");
  });
});

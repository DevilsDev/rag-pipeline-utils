"use strict";

/**
 * `rag-pipeline query --rerank [model]` and --rerank-candidates: the option
 * checks, the retriever and reranker they build, and queries against a real
 * file-store index with the cross-encoder's scores stubbed (no model load).
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const doc = (id, content, score) => ({
  id,
  content,
  metadata: { source: id },
  ...(score !== undefined && { score }),
});

// Required in each test: jest.setup resets the module registry after each
const load = () => ({
  ...require("../../../src/cli/services/rerank-option"),
  ...require("../../../src/reranker/cross-encoder-reranker"),
});

/** Score a passage by the query words it shares; no model is loaded. */
function stubScores(CrossEncoderReranker) {
  return jest
    .spyOn(CrossEncoderReranker.prototype, "score")
    .mockImplementation(async (query, passages) => {
      const q = new Set(query.toLowerCase().split(/\W+/));
      return passages.map(
        (p) =>
          p
            .toLowerCase()
            .split(/\W+/)
            .filter((w) => w.length > 3 && q.has(w)).length / 10,
      );
    });
}

describe("resolveRerank", () => {
  test("nothing asked, nothing to do", () => {
    const { resolveRerank } = load();
    expect(resolveRerank({})).toBeNull();
    expect(resolveRerank()).toBeNull();
  });

  test("--rerank uses the default model; --rerank <model> names one", () => {
    const { resolveRerank, DEFAULT_CONFIG } = load();
    expect(resolveRerank({ rerank: true })).toEqual({
      model: DEFAULT_CONFIG.model,
    });
    expect(
      resolveRerank({
        rerank: "Xenova/bge-reranker-base",
        rerankCandidates: 50,
      }),
    ).toEqual({ model: "Xenova/bge-reranker-base", candidates: 50 });
    expect(resolveRerank({ rerankCandidates: 10 })).toEqual({ candidates: 10 });
  });

  test("rejects a bad candidate count", () => {
    const { resolveRerank } = load();
    expect(() => resolveRerank({ rerank: true, rerankCandidates: 0 })).toThrow(
      "positive integer",
    );
  });
});

describe("applyRerank", () => {
  const fakeRetriever = () => ({
    retrieve: jest.fn(async ({ topK }) =>
      Array.from({ length: topK }, (_, i) => doc(`d${i}`, `text ${i}`)),
    ),
  });

  test("--rerank adds the cross-encoder and retrieves 30 candidates", async () => {
    const { applyRerank, CrossEncoderReranker, DEFAULT_CANDIDATES } = load();
    const retriever = fakeRetriever();
    const c = applyRerank({ retriever }, { model: "m" }, 3);
    expect(c.reranker).toBeInstanceOf(CrossEncoderReranker);
    expect(c.reranker.model).toBe("m");
    const docs = await c.retriever.retrieve({ query: "q", topK: 3 });
    expect(docs).toHaveLength(DEFAULT_CANDIDATES);
    expect(retriever.retrieve).toHaveBeenCalledWith({ query: "q", topK: 30 });
  });

  test("--rerank replaces a configured reranker", () => {
    const { applyRerank, CrossEncoderReranker } = load();
    const scoring = { rerank: jest.fn() };
    const c = applyRerank(
      { retriever: fakeRetriever(), reranker: scoring },
      { model: "m" },
      3,
    );
    expect(c.reranker).toBeInstanceOf(CrossEncoderReranker);
  });

  test("a configured cross-encoder also gets 30 candidates; other rerankers keep topK", async () => {
    const { applyRerank, CrossEncoderReranker } = load();
    const retriever = fakeRetriever();
    const c = applyRerank(
      { retriever, reranker: new CrossEncoderReranker() },
      null,
      5,
    );
    await c.retriever.retrieve({ topK: 5 });
    expect(retriever.retrieve).toHaveBeenLastCalledWith({ topK: 30 });

    const plain = { retriever: fakeRetriever(), reranker: { rerank() {} } };
    expect(applyRerank(plain, null, 5).retriever).toBe(plain.retriever);
  });

  test("--rerank-candidates widens any reranker, never below topK", async () => {
    const { applyRerank } = load();
    const retriever = fakeRetriever();
    const c = applyRerank(
      { retriever, reranker: { rerank() {} } },
      { candidates: 12 },
      3,
    );
    await c.retriever.retrieve({ topK: 3 });
    expect(retriever.retrieve).toHaveBeenLastCalledWith({ topK: 12 });

    const same = { retriever: fakeRetriever(), reranker: { rerank() {} } };
    const kept = applyRerank(same, { candidates: 2 }, 5);
    expect(kept.retriever).toBe(same.retriever);
  });

  test("--rerank-candidates without a reranker is an error", () => {
    const { applyRerank } = load();
    expect(() =>
      applyRerank({ retriever: fakeRetriever() }, { candidates: 10 }, 3),
    ).toThrow("needs a reranker");
    const none = { retriever: fakeRetriever() };
    expect(applyRerank(none, null, 3)).toBe(none);
  });
});

describe("query --rerank against a file-store index", () => {
  let dir;
  const config = {
    pipeline: [
      { stage: "loader", name: "auto" },
      { stage: "embedder", name: "local" },
      {
        stage: "retriever",
        name: "file-store",
        config: { path: ".rag/index.json" },
      },
    ],
  };
  const files = {
    "vacation.md": "Employees get twenty days of paid vacation every year.\n",
    "remote.md":
      "Remote work from home is allowed three times a week. Ticket ZX-4417 tracks the VPN rollout.\n",
    "expenses.md": "The expense limit for meals is fifty dollars per day.\n",
    "parking.md": "Staff parking is free in the north garage.\n",
  };

  beforeAll(async () => {
    const { ingest } = require("../../../src/cli/services/rag-service");
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-rerank-"));
    fs.mkdirSync(path.join(dir, "docs"));
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, "docs", name), text);
    }
    // One file at a time, as in search-mode.test.js
    for (const name of Object.keys(files)) {
      await ingest({
        config,
        configDir: dir,
        inputPath: path.join(dir, "docs", name),
      });
    }
    fs.writeFileSync(path.join(dir, ".ragrc.json"), JSON.stringify(config));
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("reranks from more candidates than top-k, in any search mode", async () => {
    const { query } = require("../../../src/cli/services/rag-service");
    const { CrossEncoderReranker } = load();
    const score = stubScores(CrossEncoderReranker);
    for (const mode of ["vector", "bm25", "hybrid"]) {
      const {
        resolveSearchMode,
      } = require("../../../src/cli/services/search-mode");
      const result = await query({
        config,
        configDir: dir,
        question: "how many vacation days do employees get",
        topK: 1,
        search: resolveSearchMode({ mode }),
        rerank: { model: "stub" },
      });
      expect(result.results).toHaveLength(1);
      expect(result.results[0].metadata.source).toBe("docs/vacation.md");
      expect(result.results[0].relevanceScore).toBeGreaterThan(0);
      expect(result.timings.some((t) => t.stage === "rerank")).toBe(true);
    }
    // The reranker saw every chunk the retriever had, not just top-k
    expect(score.mock.calls[0][1].length).toBeGreaterThan(1);
    score.mockRestore();
  });

  test("a reranked passage prints even when the search scored it 0", async () => {
    const { handleQuery } = require("../../../src/cli/handlers/query-handler");
    const { CrossEncoderReranker } = load();
    // The question shares no word with the parking passage, so TF-IDF scores it 0
    const score = jest
      .spyOn(CrossEncoderReranker.prototype, "score")
      .mockImplementation(async (query, passages) =>
        passages.map((p) => (p.includes("north garage") ? 0.9 : 0.1)),
      );
    const lines = [];
    const log = jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
    try {
      const globals = { config: path.join(dir, ".ragrc.json") };
      await handleQuery(globals, "where do I leave my car", {
        rerank: true,
        topK: 1,
      });
      expect(lines.join("\n")).toMatch(
        /parking\.md \(score 0\.000, rerank 0\.900\)/,
      );
    } finally {
      log.mockRestore();
      score.mockRestore();
    }
  });

  test("the handler prints the rerank score and model, and adds them to --json", async () => {
    const { handleQuery } = require("../../../src/cli/handlers/query-handler");
    const { CrossEncoderReranker } = load();
    const score = stubScores(CrossEncoderReranker);
    const lines = [];
    const log = jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
    try {
      const globals = { config: path.join(dir, ".ragrc.json") };
      await handleQuery(globals, "free staff parking garage", {
        rerank: true,
        topK: 1,
        explain: true,
      });
      const text = lines.join("\n");
      expect(text).toMatch(/parking\.md \(score [\d.-]+, rerank 0\.\d{3}\)/);
      expect(text).toContain("Reranked by: Xenova/ms-marco-MiniLM-L-6-v2");
      expect(text).toMatch(/score [\d.-]+ {2}rerank 0\.\d{3}/);

      lines.length = 0;
      await handleQuery(globals, "free staff parking garage", {
        rerank: "some/model",
        rerankCandidates: 4,
        json: true,
        explain: true,
      });
      const json = JSON.parse(lines.join("\n"));
      expect(json.rerank).toEqual({ model: "some/model" });
      expect(json.results[0].metadata.source).toBe("docs/parking.md");
      expect(json.explanation.passages[0].rerankScore).toBeGreaterThan(0);

      lines.length = 0;
      await handleQuery({ ...globals, dryRun: true }, "parking", {
        rerank: true,
      });
      expect(lines.join("\n")).toContain(
        "reranked by Xenova/ms-marco-MiniLM-L-6-v2",
      );
    } finally {
      log.mockRestore();
      score.mockRestore();
    }
  });
});

describe("query command options", () => {
  const parse = (args) => {
    const { EnhancedCLI } = require("../../../src/cli/enhanced-cli-commands");
    const cli = new EnhancedCLI();
    const cmd = cli.program.commands.find((c) => c.name() === "query");
    cmd.action(() => {});
    cli.program.exitOverride();
    cmd.exitOverride();
    cmd.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    cli.program.parse(["node", "rag-pipeline", "query", "q", ...args]);
    return cmd.opts();
  };

  test("--rerank takes an optional model; --rerank-candidates a positive integer", () => {
    expect(parse([]).rerank).toBeUndefined();
    expect(parse(["--rerank"]).rerank).toBe(true);
    expect(parse(["--rerank", "Xenova/bge-reranker-base"]).rerank).toBe(
      "Xenova/bge-reranker-base",
    );
    expect(
      parse(["--rerank", "--rerank-candidates", "50"]).rerankCandidates,
    ).toBe(50);
    expect(() => parse(["--rerank-candidates", "0"])).toThrow();
  });
});

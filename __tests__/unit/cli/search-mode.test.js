"use strict";

/**
 * `rag-pipeline query --mode vector|bm25|hybrid` with --vector-weight and
 * --bm25-weight: the option checks, the retriever each mode builds, and
 * queries against a real file-store index.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  resolveSearchMode,
  applySearchMode,
} = require("../../../src/cli/services/search-mode");
const { ingest, query } = require("../../../src/cli/services/rag-service");
const { handleQuery } = require("../../../src/cli/handlers/query-handler");
const { EnhancedCLI } = require("../../../src/cli/enhanced-cli-commands");

const doc = (id, content, score) => ({
  id,
  content,
  metadata: { source: id },
  ...(score !== undefined && { score }),
});

/** Components with a vector retriever that returns `ranked` in order. */
function fakeComponents(ranked, extra = {}) {
  const documents = ranked.map(({ id, content }) => doc(id, content));
  return {
    embedder: { embed: async () => [1, 0] },
    retriever: {
      retrieve: jest.fn(async ({ topK }) => ranked.slice(0, topK)),
      list: async () => documents,
    },
    names: { retriever: "fake" },
    ...extra,
  };
}

describe("resolveSearchMode", () => {
  test("defaults to vector with no weights", () => {
    expect(resolveSearchMode({})).toEqual({ mode: "vector" });
    expect(resolveSearchMode({ mode: "bm25" })).toEqual({ mode: "bm25" });
  });

  test("hybrid weights default to 1 each", () => {
    expect(resolveSearchMode({ mode: "hybrid" })).toEqual({
      mode: "hybrid",
      weights: { vector: 1, bm25: 1 },
    });
    expect(resolveSearchMode({ mode: "hybrid", bm25Weight: 0.3 })).toEqual({
      mode: "hybrid",
      weights: { vector: 1, bm25: 0.3 },
    });
  });

  test("rejects weights outside hybrid, unknown modes and bad weights", () => {
    expect(() => resolveSearchMode({ mode: "bm25", bm25Weight: 2 })).toThrow(
      "apply only to --mode hybrid",
    );
    expect(() => resolveSearchMode({ vectorWeight: 2 })).toThrow(
      "apply only to --mode hybrid",
    );
    expect(() => resolveSearchMode({ mode: "sparse" })).toThrow(
      'Unknown search mode "sparse"',
    );
    expect(() =>
      resolveSearchMode({ mode: "hybrid", vectorWeight: -1 }),
    ).toThrow("0 or more");
    expect(() =>
      resolveSearchMode({ mode: "hybrid", vectorWeight: 0, bm25Weight: 0 }),
    ).toThrow("can't both be 0");
  });
});

describe("applySearchMode", () => {
  const ranked = [
    doc("a", "annual leave policy for staff", 0.9),
    doc("b", "the VPN ticket ZX-4417 is open", 0.5),
    doc("c", "expense limits for travel", 0.1),
  ];

  test("vector leaves the components as they are", async () => {
    const components = fakeComponents(ranked);
    await expect(applySearchMode(components, { mode: "vector" })).resolves.toBe(
      components,
    );
    await expect(applySearchMode(components, undefined)).resolves.toBe(
      components,
    );
  });

  test("bm25 searches keywords and drops the embedder", async () => {
    const components = fakeComponents(ranked);
    const c = await applySearchMode(components, { mode: "bm25" });
    expect(c.embedder).toBeUndefined();
    const results = await c.retriever.retrieve({ query: "ZX-4417", topK: 3 });
    expect(results.map((r) => r.id)).toEqual(["b"]);
    expect(components.retriever.retrieve).not.toHaveBeenCalled();
  });

  test("hybrid fuses both sides and the weights decide the order", async () => {
    const run = async (weights) => {
      const c = await applySearchMode(fakeComponents(ranked), {
        mode: "hybrid",
        weights,
      });
      expect(c.embedder).toBeDefined();
      return (await c.retriever.retrieve({ query: "VPN", topK: 2 })).map(
        (r) => r.id,
      );
    };
    // Vector ranks a first; keywords match only b
    expect(await run({ vector: 1, bm25: 0 })).toEqual(["a", "b"]);
    expect(await run({ vector: 1, bm25: 3 })).toEqual(["b", "a"]);
  });

  test("hybrid asks each side for more candidates than topK", async () => {
    const components = fakeComponents(ranked);
    const c = await applySearchMode(components, {
      mode: "hybrid",
      weights: { vector: 1, bm25: 1 },
    });
    const results = await c.retriever.retrieve({ query: "policy", topK: 1 });
    expect(results).toHaveLength(1);
    expect(components.retriever.retrieve).toHaveBeenCalledWith(
      expect.objectContaining({ query: "policy", topK: 20 }),
    );
  });

  test("hybrid leaves out vector results with no similarity", async () => {
    const c = await applySearchMode(
      fakeComponents([doc("a", "alpha", 0.4), doc("z", "zulu", 0)]),
      { mode: "hybrid", weights: { vector: 1, bm25: 1 } },
    );
    const results = await c.retriever.retrieve({ query: "none", topK: 3 });
    expect(results.map((r) => r.id)).toEqual(["a"]);
  });

  test("hybrid fails with the vector side's error instead of dropping it", async () => {
    const components = fakeComponents(ranked);
    components.retriever.retrieve = async () => {
      throw new Error("pgvector is down");
    };
    const c = await applySearchMode(components, {
      mode: "hybrid",
      weights: { vector: 1, bm25: 1 },
    });
    await expect(
      c.retriever.retrieve({ query: "VPN", topK: 2 }),
    ).rejects.toThrow("pgvector is down");
  });

  test("a retriever that can't list its chunks gets a clear error", async () => {
    const components = fakeComponents(ranked);
    delete components.retriever.list;
    components.names.retriever = "memory";
    await expect(applySearchMode(components, { mode: "bm25" })).rejects.toThrow(
      /"memory" retriever can't list them/,
    );
  });
});

describe("query --mode against a file-store index", () => {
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

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-search-mode-"));
    fs.mkdirSync(path.join(dir, "docs"));
    const files = {
      "vacation.md": "Employees get twenty days of paid vacation every year.\n",
      "remote.md":
        "Remote work from home is allowed three times a week. Ticket ZX-4417 tracks the VPN rollout.\n",
      "expenses.md": "The expense limit for meals is fifty dollars per day.\n",
    };
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, "docs", name), text);
    }
    // One file at a time: reading a directory goes through fast-glob,
    // which doesn't settle under this suite's jest setup
    for (const name of Object.keys(files)) {
      await ingest({
        config,
        configDir: dir,
        inputPath: path.join(dir, "docs", name),
      });
    }
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const ask = (question, search, topK = 3) =>
    query({ config, configDir: dir, question, topK, search });

  test("bm25 finds the keyword match and embeds nothing", async () => {
    const result = await ask("ZX-4417", { mode: "bm25" });
    expect(result.results.map((r) => r.metadata.source)).toEqual([
      "docs/remote.md",
    ]);
    expect(result.timings.some((t) => t.stage === "embed")).toBe(false);
  });

  test("hybrid ranks the passage both sides agree on first", async () => {
    const result = await ask("paid vacation days", {
      mode: "hybrid",
      weights: { vector: 1, bm25: 1 },
    });
    expect(result.results[0].metadata.source).toBe("docs/vacation.md");
    expect(result.timings.some((t) => t.stage === "embed")).toBe(true);
  });

  test("the handler prints the mode and adds it to --json", async () => {
    const lines = [];
    const log = jest
      .spyOn(console, "log")
      .mockImplementation((...a) => lines.push(a.join(" ")));
    try {
      fs.writeFileSync(path.join(dir, ".ragrc.json"), JSON.stringify(config));
      const globals = { config: path.join(dir, ".ragrc.json") };
      await handleQuery(globals, "VPN", {
        mode: "hybrid",
        bm25Weight: 2,
        json: true,
      });
      const json = JSON.parse(lines.join("\n"));
      expect(json.search).toEqual({
        mode: "hybrid",
        weights: { vector: 1, bm25: 2 },
      });
      expect(json.results[0].metadata.source).toBe("docs/remote.md");

      lines.length = 0;
      await handleQuery(globals, "VPN", { mode: "bm25" });
      expect(lines.join("\n")).toContain("Search: bm25");

      lines.length = 0;
      await handleQuery(globals, "VPN", {});
      expect(lines.join("\n")).not.toContain("Search:");
    } finally {
      log.mockRestore();
    }
  });
});

describe("query command options", () => {
  const parse = (args) => {
    const cli = new EnhancedCLI();
    const cmd = cli.program.commands.find((c) => c.name() === "query");
    cmd.action(() => {});
    cli.program.exitOverride();
    cmd.exitOverride();
    cmd.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    cli.program.parse(["node", "rag-pipeline", "query", "q", ...args]);
    return cmd.opts();
  };

  test("--mode defaults to vector and takes only the three modes", () => {
    expect(parse([]).mode).toBe("vector");
    expect(parse(["--mode", "hybrid"]).mode).toBe("hybrid");
    expect(() => parse(["--mode", "sparse"])).toThrow(/invalid/);
  });

  test("weights parse as numbers of 0 or more", () => {
    const opts = parse([
      "--mode",
      "hybrid",
      "--vector-weight",
      "0.7",
      "--bm25-weight",
      "0",
    ]);
    expect(opts.vectorWeight).toBe(0.7);
    expect(opts.bm25Weight).toBe(0);
    expect(() => parse(["--bm25-weight", "-1"])).toThrow(/0 or more/);
    expect(() => parse(["--bm25-weight", "lots"])).toThrow(/0 or more/);
  });
});

"use strict";

const {
  CrossEncoderReranker,
  DEFAULT_CONFIG,
} = require("../../../src/reranker/cross-encoder-reranker");
const { CascadeReranker } = require("../../../src/reranker/cascade-reranker");
const { createRagPipeline } = require("../../../src/core/create-pipeline");
const { buildComponents } = require("../../../src/config/component-factory");
const index = require("../../../src/index");
const connectorsPackage = require("../../../src/packages/connectors");

const words = (text) =>
  new Set(
    String(text)
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 2),
  );

/** One logit per pair: the number of query words the passage shares, less 2. */
const overlapLogit = (query, passage) => {
  const q = words(query);
  return [...words(passage)].filter((w) => q.has(w)).length - 2;
};

/**
 * A stand-in for @huggingface/transformers: the tokenizer passes the text
 * through, and the model scores each pair with `logitsFor(query, passage)`.
 */
function fakeTransformers({
  id2label = { 0: "LABEL_0" },
  logitsFor = (q, p) => [overlapLogit(q, p)],
} = {}) {
  const calls = { tokenizer: [], model: [], tokenize: [], run: [] };
  const module = {
    env: {},
    AutoTokenizer: {
      async from_pretrained(name) {
        calls.tokenizer.push(name);
        return (texts, options) => {
          calls.tokenize.push({ texts, options });
          return { texts, pairs: options.text_pair };
        };
      },
    },
    AutoModelForSequenceClassification: {
      async from_pretrained(name, options) {
        calls.model.push({ name, options });
        const model = async (inputs) => {
          calls.run.push(inputs);
          return {
            logits: {
              tolist: () =>
                inputs.texts.map((q, i) => logitsFor(q, inputs.pairs[i])),
            },
          };
        };
        model.config = { id2label };
        model.dispose = jest.fn();
        return model;
      },
    },
  };
  return { module, calls, importer: jest.fn(async () => module) };
}

const DOCS = [
  { id: "museums", content: "Berlin is well known for its museums." },
  {
    id: "population",
    content: "Berlin has a population of 3.5 million people living there.",
  },
  { id: "paris", content: "Paris is the capital of France." },
];
const QUERY = "How many people live in Berlin, by population?";

describe("CrossEncoderReranker", () => {
  test("loads the default model once and ranks by relevance", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    expect(reranker.model).toBe("Xenova/ms-marco-MiniLM-L-6-v2");
    expect(reranker.config).toMatchObject(DEFAULT_CONFIG);

    const results = await reranker.rerank(QUERY, DOCS);
    expect(results.map((d) => d.id)).toEqual([
      "population",
      "museums",
      "paris",
    ]);
    // One logit goes through a sigmoid
    expect(results[0].relevanceScore).toBeCloseTo(1 / (1 + Math.exp(-1)), 6);
    for (const d of results) {
      expect(d.relevanceScore).toBeGreaterThan(0);
      expect(d.relevanceScore).toBeLessThan(1);
    }
    // Copies, not the caller's documents
    expect(DOCS[1].relevanceScore).toBeUndefined();

    await reranker.rerank(QUERY, DOCS);
    expect(fake.importer).toHaveBeenCalledTimes(1);
    expect(fake.calls.model).toEqual([
      { name: "Xenova/ms-marco-MiniLM-L-6-v2", options: { dtype: "q8" } },
    ]);
  });

  test("sends the query and each passage as a pair, truncated to maxLength", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
      maxLength: 256,
    });
    await reranker.rerank("q", ["one", { text: "two" }]);
    const [{ texts, options }] = fake.calls.tokenize;
    expect(texts).toEqual(["q", "q"]);
    expect(options).toMatchObject({
      text_pair: ["one", "two"],
      padding: true,
      truncation: true,
      max_length: 256,
    });
  });

  test("keeps topK, turns strings into { text } and breaks ties by input order", async () => {
    const fake = fakeTransformers({ logitsFor: () => [0] });
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    const results = await reranker.rerank("q", ["a", "b", "c"], { topK: 2 });
    expect(results).toEqual([
      { text: "a", relevanceScore: 0.5 },
      { text: "b", relevanceScore: 0.5 },
    ]);
  });

  test("batches the pairs", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
      batchSize: 2,
    });
    const docs = ["a", "b", "c", "d", "e"].map((text) => ({ text }));
    const results = await reranker.rerank("q", docs);
    expect(results).toHaveLength(5);
    expect(fake.calls.run.map((r) => r.texts.length)).toEqual([2, 2, 1]);
  });

  test("minScore leaves out passages below it", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
      minScore: 0.5,
    });
    const results = await reranker.rerank(QUERY, DOCS);
    expect(results.map((d) => d.id)).toEqual(["population"]);
  });

  test("a model with two labels scores the relevant one", async () => {
    const fake = fakeTransformers({
      id2label: { 0: "irrelevant", 1: "relevant" },
      logitsFor: (q, p) => (p.includes("population") ? [0, 3] : [3, 0]),
    });
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    const [top] = await reranker.rerank(QUERY, DOCS);
    expect(top.id).toBe("population");
    expect(top.relevanceScore).toBeCloseTo(Math.exp(3) / (Math.exp(3) + 1), 6);
  });

  test("score() returns one score per passage", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    const scores = await reranker.score(
      QUERY,
      DOCS.map((d) => d.content),
    );
    expect(scores).toHaveLength(3);
    expect(scores[1]).toBeGreaterThan(scores[0]);
    expect(await reranker.score(QUERY, [])).toEqual([]);
  });

  test("returns [] for no documents without loading the model", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    expect(await reranker.rerank("q", [])).toEqual([]);
    expect(await reranker.rerank("q", undefined)).toEqual([]);
    expect(fake.importer).not.toHaveBeenCalled();
  });

  test("an aborted signal rejects before and between batches", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
      batchSize: 1,
    });
    const before = new AbortController();
    before.abort();
    await expect(
      reranker.rerank("q", ["a"], { signal: before.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });

    const during = new AbortController();
    const model = fake.module.AutoModelForSequenceClassification;
    const load = model.from_pretrained;
    model.from_pretrained = async (...args) => {
      const m = await load(...args);
      const run = async (inputs) => {
        during.abort(); // abort after the first batch
        return m(inputs);
      };
      run.config = m.config;
      return run;
    };
    await expect(
      reranker.rerank("q", ["a", "b", "c"], { signal: during.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.calls.run).toHaveLength(1);
  });

  test("passes cacheDir and localFilesOnly to transformers.js", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
      cacheDir: "/tmp/models",
      localFilesOnly: true,
      model: "./models/reranker",
      dtype: "fp32",
    });
    await reranker.load();
    expect(fake.module.env).toEqual({
      cacheDir: "/tmp/models",
      allowRemoteModels: false,
    });
    expect(fake.calls.model[0]).toEqual({
      name: "./models/reranker",
      options: { dtype: "fp32" },
    });
  });

  test("a failed load can be retried, and dispose frees the model", async () => {
    const fake = fakeTransformers();
    let fail = true;
    const reranker = new CrossEncoderReranker({
      importTransformers: async () => {
        if (fail) throw new Error("offline");
        return fake.module;
      },
    });
    await expect(reranker.rerank("q", ["a"])).rejects.toThrow("offline");
    fail = false;
    await expect(reranker.rerank("q", ["a"])).resolves.toHaveLength(1);
    const loaded = await reranker._loaded;
    await reranker.dispose();
    expect(loaded.model.dispose).toHaveBeenCalled();
    expect(reranker._loaded).toBeNull();
  });

  test("without @huggingface/transformers the error says how to install it", async () => {
    const missing = Object.assign(
      new Error("Cannot find package '@huggingface/transformers'"),
      { code: "ERR_MODULE_NOT_FOUND" },
    );
    const { missingPeer } = require("../../../src/utils/optional-peer");
    const reranker = new CrossEncoderReranker({
      importTransformers: async () => {
        throw missingPeer(missing, "@huggingface/transformers", "install it");
      },
    });
    await expect(reranker.rerank("q", ["a"])).rejects.toMatchObject({
      code: "MISSING_DEPENDENCY",
    });
  });

  test("rejects bad options", () => {
    expect(() => new CrossEncoderReranker({ batchSize: 0 })).toThrow(
      "batchSize",
    );
    expect(() => new CrossEncoderReranker({ maxLength: 1.5 })).toThrow(
      "maxLength",
    );
    expect(() => new CrossEncoderReranker({ minScore: 2 })).toThrow("minScore");
    // undefined keeps the default
    expect(
      new CrossEncoderReranker({ model: undefined, batchSize: undefined })
        .config,
    ).toMatchObject({ model: DEFAULT_CONFIG.model, batchSize: 16 });
  });

  test("emits reranked", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    const events = [];
    reranker.on("reranked", (e) => events.push(e));
    await reranker.rerank(QUERY, DOCS, { topK: 2 });
    expect(events).toEqual([{ count: 2, topK: 2 }]);
  });
});

describe("CrossEncoderReranker in a pipeline", () => {
  test("reranks retrieved documents in createRagPipeline", async () => {
    const fake = fakeTransformers();
    const reranker = new CrossEncoderReranker({
      importTransformers: fake.importer,
    });
    const retriever = { retrieve: async () => DOCS };
    const pipeline = createRagPipeline({ retriever, reranker });
    const result = await pipeline.run({
      query: QUERY,
      queryVector: [1],
      options: { topK: 2 },
    });
    expect(result.success).not.toBe(false);
    expect(result.results.map((d) => d.id)).toEqual(["population", "museums"]);
  });

  test("works as a stage of CascadeReranker", async () => {
    const fake = fakeTransformers();
    const cascade = new CascadeReranker([
      new CrossEncoderReranker({ importTransformers: fake.importer }),
    ]);
    const results = await cascade.rerank(QUERY, DOCS, { topK: 1 });
    expect(results.map((d) => d.id)).toEqual(["population"]);
  });

  test("is exported from the package and @devilsdev/rag-connectors", () => {
    expect(index.CrossEncoderReranker).toBe(CrossEncoderReranker);
    expect(connectorsPackage.CrossEncoderReranker).toBe(CrossEncoderReranker);
  });

  test("a .ragrc.json reranker stage can name cross-encoder", () => {
    const components = buildComponents(
      {
        pipeline: [
          {
            stage: "reranker",
            name: "cross-encoder",
            config: { model: "Xenova/bge-reranker-base", batchSize: 8 },
          },
        ],
      },
      { configDir: process.cwd() },
    );
    // jest.setup resets the module registry, so compare by name
    expect(components.reranker.constructor.name).toBe("CrossEncoderReranker");
    expect(components.reranker.config).toMatchObject({
      model: "Xenova/bge-reranker-base",
      batchSize: 8,
    });
  });
});

"use strict";

const {
  TransformersEmbedder,
} = require("../../../src/connectors/transformers-embedder");
const { buildComponents } = require("../../../src/config/component-factory");

/**
 * A stand-in for @huggingface/transformers: pipeline() returns an extractor
 * whose vectors are [length of the text, 1, 0], so tests can see the prefix.
 */
function fakeTransformers() {
  const calls = { pipeline: [], extract: [] };
  const env = {};
  const module = {
    env,
    async pipeline(task, model, options) {
      calls.pipeline.push({ task, model, options });
      const extractor = async (texts, options2) => {
        calls.extract.push({ texts, options: options2 });
        return { tolist: () => texts.map((t) => [t.length, 1, 0]) };
      };
      extractor.dispose = jest.fn();
      return extractor;
    },
  };
  return { module, calls, env, importer: async () => module };
}

describe("TransformersEmbedder", () => {
  test("loads the default model once, with mean pooling and normalized vectors", async () => {
    const fake = fakeTransformers();
    const embedder = new TransformersEmbedder({
      importTransformers: fake.importer,
    });
    expect(embedder.dimensions).toBeUndefined();
    expect(await embedder.embed("abc")).toEqual([3, 1, 0]);
    expect(await embedder.embedQuery("abcd")).toEqual([4, 1, 0]);
    expect(fake.calls.pipeline).toEqual([
      {
        task: "feature-extraction",
        model: "Xenova/all-MiniLM-L6-v2",
        options: { dtype: "q8" },
      },
    ]);
    expect(fake.calls.extract[0].options).toEqual({
      pooling: "mean",
      normalize: true,
    });
    expect(embedder.dimensions).toBe(3);
  });

  test("adds the query and document prefixes", async () => {
    const fake = fakeTransformers();
    const embedder = new TransformersEmbedder({
      importTransformers: fake.importer,
      queryPrefix: "query: ",
      documentPrefix: "passage: ",
    });
    await embedder.embedQuery("q");
    await embedder.embed("d");
    expect(fake.calls.extract.map((c) => c.texts)).toEqual([
      ["query: q"],
      ["passage: d"],
    ]);
  });

  test("embedBatch embeds many documents in one call", async () => {
    const fake = fakeTransformers();
    const embedder = new TransformersEmbedder({
      importTransformers: fake.importer,
    });
    expect(await embedder.embedBatch(["a", "bb"])).toEqual([
      [1, 1, 0],
      [2, 1, 0],
    ]);
    expect(fake.calls.extract).toHaveLength(1);
    expect(await embedder.embedBatch([])).toEqual([]);
  });

  test("cacheDir and localFilesOnly configure the library", async () => {
    const fake = fakeTransformers();
    const embedder = new TransformersEmbedder({
      importTransformers: fake.importer,
      cacheDir: "/tmp/models",
      localFilesOnly: true,
    });
    await embedder.load();
    expect(fake.env).toEqual({
      cacheDir: "/tmp/models",
      allowRemoteModels: false,
    });
  });

  test("an aborted signal rejects before the model runs", async () => {
    const fake = fakeTransformers();
    const embedder = new TransformersEmbedder({
      importTransformers: fake.importer,
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      embedder.embed("x", { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.calls.extract).toHaveLength(0);
  });

  test("a failed load can be retried", async () => {
    const fake = fakeTransformers();
    let fail = true;
    const embedder = new TransformersEmbedder({
      importTransformers: async () => {
        if (fail) throw new Error("offline");
        return fake.module;
      },
    });
    await expect(embedder.embed("x")).rejects.toThrow("offline");
    fail = false;
    expect(await embedder.embed("x")).toEqual([1, 1, 0]);
  });

  test("dispose frees the model; the next embed loads it again", async () => {
    const fake = fakeTransformers();
    const embedder = new TransformersEmbedder({
      importTransformers: fake.importer,
    });
    await embedder.embed("x");
    await embedder.dispose();
    await embedder.embed("x");
    expect(fake.calls.pipeline).toHaveLength(2);
  });

  test("the cache key names the model and options", () => {
    const a = new TransformersEmbedder({ model: "a" }).getCacheKey("embedder");
    const b = new TransformersEmbedder({ model: "b" }).getCacheKey("embedder");
    expect(a).not.toBe(b);
    expect(new TransformersEmbedder().getCacheKey("llm")).toBeNull();
  });

  test("without @huggingface/transformers installed, rejects with MISSING_DEPENDENCY", async () => {
    // Not a dev dependency, so the real import fails here.
    await expect(new TransformersEmbedder().embed("x")).rejects.toMatchObject({
      code: "MISSING_DEPENDENCY",
      message: expect.stringMatching(/npm install @huggingface\/transformers/),
    });
  });

  test("is the built-in 'transformers' embedder, with its config", async () => {
    const { embedder } = buildComponents({
      pipeline: [
        {
          stage: "embedder",
          name: "transformers",
          config: { model: "Xenova/bge-small-en-v1.5" },
        },
      ],
    });
    expect(embedder.constructor.name).toBe("TransformersEmbedder");
    expect(embedder.config.model).toBe("Xenova/bge-small-en-v1.5");
  });
});

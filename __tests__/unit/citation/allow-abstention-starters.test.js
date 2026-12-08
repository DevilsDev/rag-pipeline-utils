"use strict";

/**
 * allowAbstention where the starters report grounding: CitationTracker
 * (pipeline.run citationOptions, the Workers starter), groundingMiddleware
 * (the Next.js starter) and createMastraScorer (the Mastra starter). The
 * answers are Claude's, recorded by the 4.2.1 new-user test run (F-027):
 * each is right, and each ends with a sentence saying what the documents
 * don't cover, which 4.2.1 counted as unsupported (groundedness 0.67).
 */

const fs = require("fs");
const path = require("path");
const ai = require("ai");
const { MockLanguageModelV3 } = require("ai/test");
const { CitationTracker } = require("../../../src/citation/citation-tracker");
const {
  groundingMiddleware,
} = require("../../../src/adapters/ai-sdk-middleware");
const { createMastraScorer } = require("../../../src/adapters/mastra");
const { createRagPipeline } = require("../../../src/index");

const DOCS_DIR = path.join(
  __dirname,
  "../../../packages/create-rag-pipeline/templates/next/docs",
);
const DOCS = fs
  .readdirSync(DOCS_DIR)
  .sort()
  .map((file) => ({
    id: file.replace(/\.md$/, ""),
    content: fs.readFileSync(path.join(DOCS_DIR, file), "utf8"),
    metadata: { source: file },
  }));

const ANSWERS = {
  next: "Full-time employees receive twenty days of paid vacation per year. Unused days carry over until the end of March.\n\nThe documents don't say how many days part-time employees receive.",
  mastra:
    "Full-time employees get 20 days of paid vacation per year. Unused days carry over until the end of March. The documents don't say how this applies to part-time employees.",
  workers:
    "Full-time employees receive twenty days of paid vacation per year. Unused days carry over until the end of March.\n\nThe documents don't say how many days part-time employees receive, so if you're not full-time, check with HR.",
};

describe("CitationTracker allowAbstention", () => {
  test.each(Object.entries(ANSWERS))(
    "%s: the abstaining sentence is left out of the score",
    (_, answer) => {
      const before = new CitationTracker().track(answer, DOCS);
      expect(before.groundednessScore).toBeCloseTo(2 / 3);

      const after = new CitationTracker({ allowAbstention: true }).track(
        answer,
        DOCS,
      );
      expect(after.groundednessScore).toBe(1);
      expect(after.hallucinationReport.hallucinationRate).toBe(0);
      expect(after.hallucinationReport.summary).toMatchObject({
        grounded: 2,
        abstention: 1,
      });
      expect(after.hallucinationReport.sentences[2].classification).toBe(
        "abstention",
      );
    },
  );

  test("an answer that only abstains scores 1; a claim still counts", () => {
    const tracker = new CitationTracker({ allowAbstention: true });
    expect(
      tracker.track("The documents don't say anything about pets.", DOCS)
        .groundednessScore,
    ).toBe(1);
    const mixed = tracker.track(
      "Employees get thirty-five days of paid vacation per year. The documents don't say anything about pets.",
      DOCS,
    );
    expect(mixed.groundednessScore).toBe(0);
    expect(mixed.hallucinationReport.hallucinationRate).toBe(1);
  });

  test("pipeline.run passes citationOptions.allowAbstention (Workers starter)", async () => {
    const pipeline = createRagPipeline({
      retriever: { retrieve: async () => DOCS },
      llm: { generate: async () => ANSWERS.workers },
    });
    const run = (citationOptions) =>
      pipeline.run({
        query: "How many vacation days do I get?",
        options: { topK: 3, citations: true, citationOptions },
      });
    expect((await run(undefined)).citations.groundednessScore).toBeCloseTo(
      2 / 3,
    );
    expect(
      (await run({ allowAbstention: true })).citations.groundednessScore,
    ).toBe(1);
  });
});

describe("groundingMiddleware allowAbstention (Next.js starter)", () => {
  const model = () =>
    new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: "text", text: ANSWERS.next }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 3, noCache: 3 },
          outputTokens: { total: 2, text: 2 },
        },
        warnings: [],
      }),
    });
  const retriever = {
    retrieve: async () => DOCS.map((d) => ({ ...d, score: 1 })),
  };
  const ask = async (options) => {
    const result = await ai.generateText({
      model: ai.wrapLanguageModel({
        model: model(),
        middleware: groundingMiddleware({ retriever, ...options }),
      }),
      prompt: "How many vacation days do I get?",
    });
    return result.providerMetadata.ragPipeline;
  };

  test("reports the answer grounded with allowAbstention: true", async () => {
    const before = await ask({});
    expect(before.grounded).toBe(false);
    expect(before.unsupported).toEqual([
      "The documents don't say how many days part-time employees receive.",
    ]);
    const after = await ask({ allowAbstention: true });
    expect(after).toMatchObject({
      grounded: true,
      groundedness: 1,
      unsupported: [],
    });
  });
});

describe("createMastraScorer allowAbstention (Mastra starter)", () => {
  function createScorer() {
    const steps = {};
    const builder = {
      preprocess: (fn) => ((steps.preprocess = fn), builder),
      analyze: (fn) => ((steps.analyze = fn), builder),
      generateScore: (fn) => ((steps.generateScore = fn), builder),
      generateReason: (fn) => ((steps.generateReason = fn), builder),
      async run(run) {
        const results = {};
        results.preprocessStepResult = await steps.preprocess({ run, results });
        results.analyzeStepResult = await steps.analyze({ run, results });
        return steps.generateScore({ run, results });
      },
    };
    return builder;
  }
  const message = (role, text) => ({
    id: `${role}-1`,
    role,
    createdAt: new Date(0),
    content: { format: 2, parts: [{ type: "text", text }] },
  });
  const run = {
    input: {
      inputMessages: [message("user", "How many vacation days do I get?")],
    },
    output: [message("assistant", ANSWERS.mastra)],
  };

  test("scores 1 with allowAbstention: true", async () => {
    const scorer = (options) =>
      createMastraScorer({ createScorer, context: DOCS, ...options });
    expect(await scorer({}).run(run)).toBeCloseTo(2 / 3);
    expect(await scorer({ allowAbstention: true }).run(run)).toBe(1);
  });
});

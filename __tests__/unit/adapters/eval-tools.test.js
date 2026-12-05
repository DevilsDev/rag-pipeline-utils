"use strict";

const {
  createPromptfooAssertion,
  createEvaliteScorer,
  createVitestEvalsJudge,
  createBraintrustScorer,
} = require("../../../src/adapters/eval-tools");
const main = require("../../../src/index");
const evalPackage = require("../../../src/packages/eval");

const SOURCES = [
  "Full-time employees receive twenty days of paid vacation per year.",
  "Remote work is allowed two days per week with manager approval.",
];
const GOOD =
  "Full-time employees receive twenty days of paid vacation per year.";
const BAD =
  "Full-time employees receive thirty days of paid vacation per year.";
const HALF = `${GOOD} Remote work is allowed five days per week.`;

describe("eval tool adapters are exported", () => {
  test.each([
    "createPromptfooAssertion",
    "createEvaliteScorer",
    "createVitestEvalsJudge",
    "createBraintrustScorer",
  ])("%s from the main package and @devilsdev/rag-eval", (name) => {
    expect(typeof main[name]).toBe("function");
    expect(evalPackage[name]).toBe(main[name]);
  });
});

describe("createPromptfooAssertion", () => {
  const assertion = createPromptfooAssertion();

  test("passes a grounded answer, with sources from vars.context", async () => {
    const result = await assertion(GOOD, {
      vars: { query: "How many vacation days?", context: SOURCES },
    });
    expect(result).toEqual({
      pass: true,
      score: 1,
      reason: "All 1 sentence(s) are supported by the sources.",
      namedScores: { Groundedness: 1 },
    });
  });

  test("fails a wrong number and names the sentence", async () => {
    const result = await assertion(BAD, { vars: { context: SOURCES } });
    expect(result.pass).toBe(false);
    expect(result.score).toBe(0);
    expect(result.reason).toContain(`"${BAD}"`);
  });

  test("reads a JSON array or a single passage from a var", async () => {
    const json = await assertion(GOOD, {
      vars: { context: JSON.stringify(SOURCES) },
    });
    expect(json.pass).toBe(true);
    const single = await assertion(GOOD, { vars: { sources: SOURCES[0] } });
    expect(single.pass).toBe(true);
  });

  test("minGroundedness accepts a share, from the options or the assertion config", async () => {
    const strict = await assertion(HALF, { vars: { context: SOURCES } });
    expect(strict).toMatchObject({ pass: false, score: 0.5 });
    const lenient = createPromptfooAssertion({ minGroundedness: 0.5 });
    expect((await lenient(HALF, { vars: { context: SOURCES } })).pass).toBe(
      true,
    );
    const fromConfig = await assertion(HALF, {
      vars: { context: SOURCES },
      config: { minGroundedness: 0.5 },
    });
    expect(fromConfig.pass).toBe(true);
  });

  test("fails with a clear reason when there are no sources", async () => {
    const result = await assertion(GOOD, { vars: {} });
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/No sources/);
  });

  test("getSources and a custom name", async () => {
    const custom = createPromptfooAssertion({
      name: "Handbook",
      getSources: ({ context }) => context.vars.handbook,
    });
    const result = await custom(GOOD, { vars: { handbook: SOURCES } });
    expect(result.namedScores).toEqual({ Handbook: 1 });
  });
});

describe("createEvaliteScorer", () => {
  test("is a named scorer object; sources from the input", async () => {
    const scorer = createEvaliteScorer();
    expect(scorer.name).toBe("Groundedness");
    expect(typeof scorer.description).toBe("string");
    const result = await scorer.scorer({
      input: { question: "How many vacation days?", sources: SOURCES },
      output: BAD,
    });
    expect(result.score).toBe(0);
    expect(result.metadata).toMatchObject({
      grounded: false,
      unsupported: [BAD],
    });
  });

  test("sources from expected, or fixed sources", async () => {
    const scorer = createEvaliteScorer();
    expect(
      (
        await scorer.scorer({
          input: "How many vacation days?",
          output: GOOD,
          expected: { sources: SOURCES },
        })
      ).score,
    ).toBe(1);
    const fixed = createEvaliteScorer({ sources: SOURCES });
    expect(
      (await fixed.scorer({ input: "q", output: { text: GOOD } })).score,
    ).toBe(1);
  });
});

describe("createVitestEvalsJudge", () => {
  test("is a named judge; sources from the run's tool calls", async () => {
    const judge = createVitestEvalsJudge();
    expect(judge.name).toBe("GroundednessJudge");
    const result = await judge.assess({
      input: "How many vacation days?",
      output: HALF,
      toolCalls: [
        { name: "search", status: "ok", result: { results: SOURCES } },
        { name: "broken", status: "error", error: { message: "x" } },
      ],
    });
    expect(result.score).toBe(0.5);
    expect(result.metadata.rationale).toMatch(/1 of 2 sentence/);
    expect(result.metadata.unsupported).toEqual([
      "Remote work is allowed five days per week.",
    ]);
  });

  test("a sources param passed to the judge wins over tool calls", async () => {
    const judge = createVitestEvalsJudge();
    const result = await judge.assess({
      input: "q",
      output: GOOD,
      sources: SOURCES,
      toolCalls: [{ name: "search", status: "ok", result: "Unrelated text." }],
    });
    expect(result.score).toBe(1);
  });
});

describe("createBraintrustScorer", () => {
  test("returns { name, score, metadata }; sources from context, like autoevals", async () => {
    const scorer = createBraintrustScorer();
    expect(scorer.name).toBe("Groundedness");
    const result = await scorer({
      input: "How many vacation days?",
      output: GOOD,
      context: SOURCES,
    });
    expect(result).toEqual({
      name: "Groundedness",
      score: 1,
      metadata: {
        grounded: true,
        unsupported: [],
        reason: "All 1 sentence(s) are supported by the sources.",
      },
    });
  });

  test("sources from metadata, and LangChain-style documents", async () => {
    const scorer = createBraintrustScorer();
    const result = await scorer({
      input: { question: "How many vacation days?" },
      output: BAD,
      metadata: { sources: SOURCES.map((pageContent) => ({ pageContent })) },
    });
    expect(result.score).toBe(0);
  });

  test("an empty answer scores 0", async () => {
    const scorer = createBraintrustScorer({ sources: SOURCES });
    expect(await scorer({ output: "  " })).toMatchObject({
      score: 0,
      metadata: { reason: "The answer is empty." },
    });
  });
});

describe("the judge option is passed to checkAnswer", () => {
  test("a paraphrase the judge supports counts as grounded", async () => {
    const judge = {
      generate: jest.fn(async () =>
        JSON.stringify([
          { claim: 1, verdict: "supported", source: "1", reason: "Same." },
        ]),
      ),
    };
    const scorer = createBraintrustScorer({ judge });
    const result = await scorer({
      output: "Lunch service starts at midday in the office canteen.",
      context: ["The office cafeteria opens at noon."],
    });
    expect(judge.generate).toHaveBeenCalledTimes(1);
    expect(result.score).toBe(1);
  });
});

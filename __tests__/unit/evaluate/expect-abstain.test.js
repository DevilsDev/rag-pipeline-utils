"use strict";

// jest.setup.js resets modules after every test, so load per test.
let runEvaluation;
let validateDataset;
let evaluationVerdict;
let EVALUATION_METRICS;

beforeEach(() => {
  ({
    runEvaluation,
    EVALUATION_METRICS,
  } = require("../../../src/evaluate/compare"));
  ({ validateDataset } = require("../../../src/evaluate/dataset"));
  ({ evaluationVerdict } = require("../../../src/evaluate/report"));
});

const SOURCE = {
  id: "vacation",
  content: "Full-time employees receive twenty days of paid vacation per year.",
};

/** A pipeline that answers each question from a fixed table. */
const pipelineAnswering = (answers) => ({
  run: async ({ query }) => ({
    success: true,
    query,
    answer: answers[query],
    results: [SOURCE],
  }),
});

const DATASET = [
  {
    id: "vacation",
    prompt: "How many vacation days do I get?",
    expectAbstain: false,
  },
  {
    id: "parental",
    prompt: "How long is parental leave?",
    expectAbstain: true,
  },
  { id: "plain", prompt: "Who approves vacation?" },
];

describe("expectAbstain", () => {
  it("is validated as a boolean", () => {
    expect(validateDataset(DATASET).valid).toBe(true);
    const report = validateDataset([{ prompt: "x", expectAbstain: "yes" }]);
    expect(report.valid).toBe(false);
    expect(report.errors[0]).toMatchObject({
      field: "expectAbstain",
      message: 'Case 1: "expectAbstain" must be true or false',
    });
  });

  it("scores abstention 1 when the answer abstains exactly when expected", async () => {
    const report = await runEvaluation(
      DATASET,
      pipelineAnswering({
        "How many vacation days do I get?":
          "Full-time employees receive twenty days of paid vacation per year.",
        "How long is parental leave?":
          "The handbook doesn't say how long parental leave is.",
        "Who approves vacation?": "I don't know.",
      }),
    );
    const [vacation, parental, plain] = report.cases;
    expect(vacation).toMatchObject({
      expectAbstain: false,
      abstained: false,
      scores: expect.objectContaining({ abstention: 1 }),
    });
    expect(parental).toMatchObject({
      expectAbstain: true,
      abstained: true,
      scores: expect.objectContaining({ abstention: 1 }),
    });
    // No expectAbstain: not scored, and no extra fields.
    expect(plain.scores.abstention).toBeUndefined();
    expect(plain).not.toHaveProperty("expectAbstain");
    expect(plain).not.toHaveProperty("abstained");
    expect(report.summary.metrics.abstention).toEqual({ mean: 1, count: 2 });
  });

  it("scores 0 for a made-up answer and for an unneeded abstention", async () => {
    const report = await runEvaluation(
      DATASET.slice(0, 2),
      pipelineAnswering({
        "How many vacation days do I get?": "I'm not sure.",
        "How long is parental leave?": "Parental leave is sixteen weeks.",
      }),
    );
    expect(report.cases.map((c) => c.scores.abstention)).toEqual([0, 0]);
    expect(report.summary.metrics.abstention).toEqual({ mean: 0, count: 2 });

    const verdict = evaluationVerdict({ report, min: { abstention: 1 } });
    expect(verdict.passed).toBe(false);
    expect(verdict.thresholds).toEqual([
      { metric: "abstention", min: 1, actual: 0, passed: false },
    ]);
  });

  it("is one of the evaluation metrics", () => {
    expect(EVALUATION_METRICS).toContain("abstention");
  });

  // KolmoPDF: an answer assembled from neighbouring facts next to an
  // abstention must not pass as one.
  it("scores 0 when the answer abstains and then claims something anyway", async () => {
    const report = await runEvaluation(
      [DATASET[1], { ...DATASET[1], id: "referral", prompt: "Referral?" }],
      pipelineAnswering({
        "How long is parental leave?":
          "The handbook doesn't say how long parental leave is. It is probably sixteen weeks, like vacation.",
        "Referral?":
          "The handbook doesn't say how long parental leave is. They cover only vacation. Please check with HR.",
      }),
    );
    const [claims, referral] = report.cases;
    expect(claims).toMatchObject({
      abstained: true,
      claimsBesideAbstention: ["It is probably sixteen weeks, like vacation."],
      scores: expect.objectContaining({ abstention: 0 }),
    });
    // Scope sentences and referrals are part of a clean abstention
    expect(referral.scores.abstention).toBe(1);
    expect(referral).not.toHaveProperty("claimsBesideAbstention");
  });

  it("a scope sentence with a number not in the retrieved sources counts as a claim", async () => {
    const report = await runEvaluation(
      [DATASET[1]],
      pipelineAnswering({
        "How long is parental leave?":
          "The handbook doesn't say how long parental leave is. They only cover vacation (twenty days, or 20 days a year).",
      }),
    );
    expect(report.cases[0].scores.abstention).toBe(0);
    const right = await runEvaluation(
      [DATASET[1]],
      pipelineAnswering({
        "How long is parental leave?":
          "The handbook doesn't say how long parental leave is. They only cover paid vacation for full-time employees.",
      }),
    );
    expect(right.cases[0].scores.abstention).toBe(1);
    const numbered = await runEvaluation([DATASET[1]], {
      run: async ({ query }) => ({
        success: true,
        query,
        answer:
          "The handbook doesn't say how long parental leave is. They only cover vacation (20 days a year).",
        results: [
          { id: "v", content: "Employees receive 20 days of vacation a year." },
        ],
      }),
    });
    expect(numbered.cases[0].scores.abstention).toBe(1);
  });
});

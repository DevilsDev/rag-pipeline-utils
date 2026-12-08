"use strict";

const {
  knownFromIndex,
  knownFromReport,
  checkSourceIds,
  describeUnmatched,
} = require("../../../src/evaluate/source-ids");
const {
  evaluationVerdict,
  renderEvaluationReport,
  reportWarnings,
} = require("../../../src/evaluate/report");

// rag-pipeline eval: a sourceId that matches no document scored 0 and the
// run still passed (4.2.1 new-user test run, F-019).
const INDEX = [
  { id: "docs/vacation.md#0", metadata: { source: "docs/vacation.md" } },
  { id: "docs/vacation.md#1", metadata: { source: "docs/vacation.md" } },
  { id: "docs/expenses.pdf#0", metadata: { source: "docs/expenses.pdf" } },
];
const report = (sourceIdCheck, cases = []) => ({
  summary: { cases: 1, failed: 0, metrics: { sourceRecall: { mean: 0 } } },
  cases,
  ...(sourceIdCheck && { sourceIdCheck }),
});

describe("checkSourceIds", () => {
  test("matches a chunk id or a source; suggests the path it ends", () => {
    const check = checkSourceIds(
      [
        { id: "a", sourceIds: ["docs/vacation.md"] },
        { id: "b", sourceIds: ["docs/expenses.pdf#0", "vacation.md"] },
        { id: "c", sourceIds: ["vacation.md", "missing.md"] },
      ],
      knownFromIndex(INDEX),
      "index",
    );
    expect(check.total).toBe(4);
    expect(check.unmatched).toEqual([
      {
        sourceId: "vacation.md",
        cases: ["b", "c"],
        suggestion: "docs/vacation.md",
      },
      { sourceId: "missing.md", cases: ["c"] },
    ]);
    expect(describeUnmatched(check)).toEqual([
      'sourceId "vacation.md" (2 cases) matches nothing in the index; did you mean "docs/vacation.md"?',
      'sourceId "missing.md" (case c) matches nothing in the index',
    ]);
  });

  test("no suggestion when two sources end the same way", () => {
    const known = knownFromIndex([
      { id: "a/x.md#0", metadata: { source: "a/x.md" } },
      { id: "b/x.md#0", metadata: { source: "b/x.md" } },
    ]);
    const check = checkSourceIds(
      [{ id: "c", sourceIds: ["x.md"] }],
      known,
      "index",
    );
    expect(check.unmatched[0].suggestion).toBeUndefined();
  });

  test("without a listable index, uses what the run retrieved", () => {
    const known = knownFromReport({
      cases: [{ retrievedIds: ["docs/vacation.md#2"] }],
    });
    expect(known.has("docs/vacation.md")).toBe(true);
    const check = checkSourceIds(
      [{ id: "a", sourceIds: ["vacation.md"] }],
      known,
      "retrieved",
    );
    expect(describeUnmatched(check)[0]).toBe(
      'sourceId "vacation.md" (case a) was never retrieved; did you mean "docs/vacation.md"?',
    );
  });
});

describe("evaluationVerdict with a sourceIdCheck", () => {
  test("fails when no sourceId matches the index", () => {
    const check = checkSourceIds(
      [{ id: "a", sourceIds: ["vacation.md"] }],
      knownFromIndex(INDEX),
      "index",
    );
    const verdict = evaluationVerdict({ report: report(check) });
    expect(verdict.passed).toBe(false);
    expect(verdict.reasons[0]).toMatch(/none of the 1 sourceIds match/);
    expect(renderEvaluationReport({ report: report(check) })).toContain(
      'did you mean "docs/vacation.md"?',
    );
  });

  test("only warns when some match, or when the check is from retrieval", () => {
    const partial = checkSourceIds(
      [{ id: "a", sourceIds: ["docs/vacation.md", "vacation.md"] }],
      knownFromIndex(INDEX),
      "index",
    );
    expect(evaluationVerdict({ report: report(partial) }).passed).toBe(true);
    const retrieved = { ...partial, from: "retrieved" };
    retrieved.unmatched = [{ sourceId: "x", cases: ["a"] }];
    retrieved.total = 1;
    expect(evaluationVerdict({ report: report(retrieved) }).passed).toBe(true);
  });
});

describe("reportWarnings", () => {
  test("names expectAbstain cases left unscored (no llm)", () => {
    const warnings = reportWarnings(
      report(null, [
        { id: "pet-policy", success: true, expectAbstain: true, scores: {} },
        {
          id: "scored",
          success: true,
          expectAbstain: true,
          scores: { abstention: 1 },
        },
      ]),
    );
    expect(warnings).toEqual([
      "1 expectAbstain case was not scored: abstention is measured on the answer, so it needs an llm stage (pet-policy)",
    ]);
  });
});

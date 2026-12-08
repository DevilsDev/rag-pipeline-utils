/**
 * rag-pipeline eval checks sourceIds against the index: warnings with the
 * likely id, and a failed run when none match (4.2.1 new-user test run,
 * F-019 and F-020).
 */

jest.mock("../../../src/evaluate/compare.js", () => {
  const actual = jest.requireActual("../../../src/evaluate/compare.js");
  return { ...actual, runEvaluation: jest.fn() };
});
const mockRetriever = { list: jest.fn() };
jest.mock("../../../src/cli/services/rag-service.js", () => ({
  createPipeline: () => ({
    pipeline: {},
    captured: {},
    retriever: mockRetriever,
  }),
}));
jest.mock("../../../src/cli/shared/config-context.js", () => ({
  loadCliConfig: () => ({ config: {}, configDir: "." }),
}));

const fs = require("fs");
const os = require("os");
const path = require("path");
const compare = require("../../../src/evaluate/compare.js");
const { handleEval } = require("../../../src/cli/handlers/eval-handler");

const INDEX = [
  { id: "docs/vacation.md#0", metadata: { source: "docs/vacation.md" } },
];

describe("eval source id check", () => {
  let dir;
  let logs;
  const write = (cases) => {
    const file = path.join(dir, "cases.json");
    fs.writeFileSync(file, JSON.stringify(cases));
    return file;
  };
  const reportFor = (cases, scores = { sourceRecall: 0 }) => ({
    summary: { cases: cases.length, failed: 0, metrics: {} },
    cases: cases.map((c) => ({
      id: c.id,
      success: true,
      scores,
      retrievedIds: ["docs/vacation.md#0"],
      ...(c.expectAbstain !== undefined && { expectAbstain: c.expectAbstain }),
    })),
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-src-"));
    logs = [];
    jest
      .spyOn(console, "log")
      .mockImplementation((...a) => logs.push(a.join(" ")));
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockRetriever.list = jest.fn(async () => INDEX);
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.exitCode = undefined;
    jest.restoreAllMocks();
  });

  test("fails when no sourceId matches the index, and suggests the id", async () => {
    const cases = [{ id: "a", prompt: "q", sourceIds: ["vacation.md"] }];
    compare.runEvaluation.mockResolvedValue(reportFor(cases));
    await handleEval({}, write(cases), {});
    expect(process.exitCode).toBe(1);
    const out = logs.join("\n");
    expect(out).toContain(
      'sourceId "vacation.md" (case a) matches nothing in the index; did you mean "docs/vacation.md"?',
    );
    expect(out).toContain("none of the 1 sourceIds match");
  });

  test("passes when they match; warns about unscored expectAbstain cases", async () => {
    const cases = [
      { id: "a", prompt: "q", sourceIds: ["docs/vacation.md"] },
      { id: "pets", prompt: "p", expectAbstain: true },
    ];
    compare.runEvaluation.mockResolvedValue(reportFor(cases, {}));
    await handleEval({}, write(cases), {});
    expect(process.exitCode).toBeUndefined();
    expect(logs.join("\n")).toContain("1 expectAbstain case was not scored");
  });

  test("without list(), checks what was retrieved and only warns", async () => {
    mockRetriever.list = undefined;
    const cases = [{ id: "a", prompt: "q", sourceIds: ["vacation.md"] }];
    compare.runEvaluation.mockResolvedValue(reportFor(cases));
    await handleEval({ quiet: true }, write(cases), { json: true });
    expect(process.exitCode).toBeUndefined();
    const json = JSON.parse(logs.join("\n"));
    expect(json.warnings).toEqual([
      'sourceId "vacation.md" (case a) was never retrieved; did you mean "docs/vacation.md"?',
    ]);
  });

  test("a list() that throws falls back to what was retrieved", async () => {
    mockRetriever.list = jest.fn(async () => {
      throw new Error("remote store down");
    });
    const cases = [{ id: "a", prompt: "q", sourceIds: ["docs/vacation.md"] }];
    compare.runEvaluation.mockResolvedValue(
      reportFor(cases, { sourceRecall: 1 }),
    );
    await handleEval({}, write(cases), {});
    expect(process.exitCode).toBeUndefined();
  });
});

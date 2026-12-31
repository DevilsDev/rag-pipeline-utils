/**
 * The answer-check release gate (benchmarks/answer-check): what blocks a
 * release, and that the test set says what it means to.
 */

"use strict";

const { score, worse } = require("../../benchmarks/answer-check/score");
const {
  compare,
  markdown,
  problems,
} = require("../../benchmarks/answer-check/run");
const { visible } = require("../../benchmarks/answer-check/generate");

const part = (errors, extra = {}) => ({
  casesSha256: "set",
  cells: { headings: { "wrong-policy": { on: [errors, 10], off: [2, 10] } } },
  ...extra,
});
const results = (version, open, heldOut) => ({
  version,
  visible: part(open, { reportedErrors: [] }),
  ...(heldOut === undefined
    ? {}
    : { heldOut: part(heldOut, { srcSha256: "src" }) }),
});
const gate = (over = {}) =>
  problems({
    version: "4.7.1",
    now: part(3, { reportedErrors: [] }),
    own: results("4.7.1", 3, 4),
    last: results("4.7.0", 5, 6),
    srcSha256: "src",
    release: true,
    ...over,
  });

describe("answer-check gate", () => {
  test("passes when no count is higher", () => {
    expect(gate()).toEqual([]);
    expect(gate({ last: results("4.7.0", 3, 4) })).toEqual([]);
  });

  test("fails when one count is higher than in the last release", () => {
    const [message, ...rest] = gate({ last: results("4.7.0", 2, 6) });
    expect(message).toMatch(/open set: headings \/ wrong-policy.*2 to 3/);
    expect(rest).toEqual([]);
  });

  test("fails when the held-out part got worse, though the open part didn't", () => {
    expect(gate({ last: results("4.7.0", 5, 3) })).toEqual([
      expect.stringMatching(/held-out set.*3 to 4/),
    ]);
  });

  test("fails when code after a release is worse than that release", () => {
    expect(
      gate({ now: part(4, { reportedErrors: [] }), release: false }),
    ).toEqual([expect.stringMatching(/3 to 4.*since 4\.7\.1/)]);
  });

  test("fails when a reported case that worked is wrong now", () => {
    expect(
      gate({ now: part(3, { reportedErrors: ["reported/x/1 (on)"] }) }),
    ).toContainEqual(expect.stringMatching(/reported\/x\/1.*right in 4\.7\.0/));
  });

  test("fails without this version's results or its held-out score", () => {
    expect(gate({ own: null })).toEqual([
      expect.stringMatching(/no results for 4\.7\.1/),
    ]);
    expect(gate({ own: results("4.7.1", 3) })).toEqual([
      expect.stringMatching(/no held-out score/),
    ]);
  });

  test("a release needs a held-out score of the code being released", () => {
    expect(gate({ srcSha256: "changed" })).toEqual([
      expect.stringMatching(/src\/ changed/),
    ]);
    // Between releases src/ changes all the time.
    expect(gate({ srcSha256: "changed", release: false })).toEqual([]);
  });

  test("fails when the test set changed and the last release wasn't rescored", () => {
    const last = results("4.7.0", 5, 6);
    last.visible.casesSha256 = "older set";
    expect(gate({ last })).toEqual([
      expect.stringMatching(/test set changed since 4\.7\.0/),
    ]);
  });

  test("a released version is not compared with the one before, except to release it", () => {
    const own = { ...results("4.7.1", 3, 4), released: true };
    const last = results("4.7.0", 5, 3);
    expect(gate({ own, last, release: false })).toEqual([]);
    expect(gate({ own, last })).toEqual([
      expect.stringMatching(/held-out set.*3 to 4/),
    ]);
    // Code after it still can't be worse than it.
    const now = part(4, { reportedErrors: [] });
    expect(gate({ own, last, now, release: false })).toHaveLength(1);
  });

  test("a cell that disappears or changes size counts as worse", () => {
    const before = part(5).cells;
    expect(worse(before, {})).toHaveLength(2);
    const smaller = {
      headings: { "wrong-policy": { on: [0, 5], off: [2, 10] } },
    };
    expect(worse(before, smaller)).toHaveLength(1);
  });

  test("orders versions by number", () => {
    expect(["4.10.0", "4.9.1", "4.7.0"].sort(compare)).toEqual([
      "4.7.0",
      "4.9.1",
      "4.10.0",
    ]);
  });
});

describe("answer-check scoring", () => {
  const set = {
    sources: { s: ["text"] },
    cases: [
      { source: "s", layout: "l", kind: "right-amount", answer: "A." },
      { source: "s", layout: "l", kind: "wrong-policy", answer: "B." },
      { source: "s", layout: "l", kind: "right-gap", answer: "C." },
      {
        source: "s",
        layout: "l",
        kind: "wrong-in-scope",
        answer: "D. E.",
        bad: "E.",
      },
    ],
  };

  test("a check that passes everything misses every wrong answer", async () => {
    const pass = async () => ({ grounded: true, unsupported: [] });
    const { cells } = await score(pass, set);
    expect(cells.l["right-amount"]).toEqual({ on: [0, 1], off: [0, 1] });
    expect(cells.l["wrong-policy"]).toEqual({ on: [1, 1], off: [1, 1] });
    // A right "the documents don't say" isn't scored with abstention off.
    expect(cells.l["right-gap"]).toEqual({ on: [0, 1] });
  });

  test("the sentence with the mistake must be the one flagged", async () => {
    const flagFirst = async ({ answer }) => ({
      grounded: false,
      unsupported: [answer.split(" ")[0]],
    });
    const { cells } = await score(flagFirst, set);
    expect(cells.l["wrong-policy"].on).toEqual([0, 1]);
    expect(cells.l["wrong-in-scope"].on).toEqual([1, 1]);
    expect(cells.l["right-amount"].on).toEqual([1, 1]);
  });

  test("tables compare a version with the one before it", () => {
    const text = markdown(results("4.7.1", 3, 4), results("4.7.0", 5, 6));
    expect(text).toContain("50.0% (5 of 10) → 30.0% (3 of 10)");
    expect(text).toContain("60.0% (6 of 10) → 40.0% (4 of 10)");
  });
});

describe("answer-check test set", () => {
  const { cases, sources } = visible();

  test("no answer is both right and wrong about the same documents", () => {
    const seen = new Map();
    for (const c of cases) {
      const key = `${c.source}\0${c.answer}`;
      const right = c.kind.startsWith("right-");
      if (seen.has(key)) expect([c.id, seen.get(key)]).toEqual([c.id, right]);
      seen.set(key, right);
    }
  });

  test("ids are unique, documents exist, and `bad` is in the answer", () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      expect(sources[c.source]?.length).toBeGreaterThan(0);
      if (c.bad) expect(c.answer).toContain(c.bad);
    }
  });
});

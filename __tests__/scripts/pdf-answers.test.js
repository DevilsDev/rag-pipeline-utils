/**
 * The PDF-to-answer-check gate (benchmarks/pdf-answers): how answers and
 * loading are counted, and that the test set says what it means to. The rules
 * that block a release are answer-check's (answer-check.test.js).
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { loadSet, score } = require("../../benchmarks/pdf-answers/score");
const { markdown } = require("../../benchmarks/pdf-answers/run");

const dir = path.join(__dirname, "../../benchmarks/pdf-answers");
const chunk = (page, content, extra = {}) => ({
  id: `a.pdf#${page}`,
  content,
  metadata: { source: "a.pdf", page, ...extra },
});
const answer = (id, kind, extra = {}) => ({
  id,
  layout: "l",
  kind,
  files: ["a.pdf"],
  file: "a.pdf",
  page: 2,
  question: "Q?",
  answer: "A.",
  ...extra,
});
const set = (over) => ({
  docs: dir,
  tidy: { t: ["tidy"] },
  cases: [],
  loads: [],
  ...over,
});
const library = (chunks, wrong, warnings = []) => ({
  loadDocuments: async () => {
    // Jest's `process` is a copy, which process.emitWarning doesn't reach
    for (const [code, message] of warnings)
      process.emit("warning", { code, message });
    return chunks;
  },
  // Flags the answer unless one of the sources makes it wrong
  checkAnswer: async ({ sources }) => {
    const flagged = !sources.some((s) =>
      wrong.includes(s.content ?? s.pageContent),
    );
    return { grounded: !flagged, unsupported: flagged ? ["A."] : [] };
  },
});

describe("pdf-answers scoring", () => {
  test("one page gives only the chunks of the page with the amount", async () => {
    const { cells } = await score(
      library([chunk(1, "one"), chunk(2, "two")], ["one"]),
      set({ cases: [answer("t/1", "other-owner")] }),
    );
    expect(cells.l["other-owner"]).toEqual({ whole: [1, 1], page: [0, 1] });
  });

  test("a mistake is lost in reading only when a tidy table is judged rightly", async () => {
    const cases = [answer("t/1", "other-owner")];
    const chunks = [chunk(2, "two")];
    const reading = await score(library(chunks, ["two"]), set({ cases }));
    expect(reading.tidy.l["other-owner"].tidy).toEqual([0, 1]);
    expect(reading.lost.l["other-owner"].whole).toEqual([1, 1]);
    const check = await score(library(chunks, ["two", "tidy"]), set({ cases }));
    expect(check.tidy.l["other-owner"].tidy).toEqual([1, 1]);
    expect(check.lost.l["other-owner"].whole).toEqual([0, 1]);
  });

  test("a page break is blamed only when the one-page twin is judged rightly", async () => {
    const twin = answer("t/1", "other-owner", { page: 1 });
    const split = answer("t/2", "other-owner", { twin: "t/1" });
    const { breaks } = await score(
      library([chunk(1, "one"), chunk(2, "two")], ["two"]),
      set({ cases: [twin, split] }),
    );
    // With the whole file both are wrong; with one page only the split one.
    expect(breaks.l["other-owner"]).toEqual({ whole: [0, 1], page: [1, 1] });
  });

  test("a scan counts as reported when a warning names its page", async () => {
    const load = (page, kind) => ({
      id: `${kind}${page}`,
      layout: "l",
      kind,
      file: "a.pdf",
      page,
    });
    const loads = [
      load(2, "scan-not-reported"),
      load(4, "scan-not-reported"),
      load(3, "false-scan-warning"),
    ];
    const { cells } = await score(
      library([], [], [["RAG_PAGES_LIKELY_SCAN", "a.pdf: pages 1-3, 5 look"]]),
      set({ loads }),
    );
    expect(cells.l["scan-not-reported"].load).toEqual([1, 2]);
    expect(cells.l["false-scan-warning"].load).toEqual([1, 1]);
  });
});

describe("pdf-answers test set", () => {
  const { cases, loads, tidy, docs } = loadSet(dir);
  const recorded = JSON.parse(
    fs.readFileSync(path.join(dir, "../results/pdf-answers/4.7.2.json")),
  );

  test("ids are unique, and files, twins and tidy tables exist", () => {
    const ids = new Set(cases.map((c) => c.id));
    expect(ids.size).toBe(cases.length);
    const files = new Set(fs.readdirSync(docs));
    const bad = cases.filter(
      (c) =>
        !c.files.includes(c.file) ||
        c.files.some((f) => !files.has(f)) ||
        (c.twin && !ids.has(c.twin)) ||
        (c.kind !== "amount-only-in-scan" &&
          !tidy[c.id.split("/")[0]] &&
          c.files.some((f) => !tidy[f])),
    );
    expect(bad).toEqual([]);
    expect(loads.filter((l) => !files.has(l.file))).toEqual([]);
  });

  test("no answer is both right and wrong about the same file", () => {
    const seen = new Map();
    for (const c of cases) {
      const key = `${c.files}\0${c.question}\0${c.answer}`;
      const right = c.kind.startsWith("right-");
      if (seen.has(key)) expect([c.id, seen.get(key)]).toEqual([c.id, right]);
      seen.set(key, right);
    }
  });

  test("the report has a row for every layout and kind that was scored", () => {
    const text = markdown(recorded, null);
    const { LAYOUTS, KINDS, LOADS } = require(path.join(dir, "run"));
    for (const [layout, kinds] of Object.entries(recorded.visible.cells)) {
      if (Object.keys(kinds).some((kind) => !(kind in LOADS)))
        expect(text).toContain(LAYOUTS[layout]);
      for (const kind of Object.keys(kinds))
        if (!kind.startsWith("right-"))
          expect(text).toContain(KINDS[kind] ?? LOADS[kind]);
    }
  });
});

"use strict";

// F-035 and F-036 in the 4.3.4 verification (DevilsDev/rag-test#13): a scope
// sentence next to an abstention counts as part of it only when the sources
// state each of its numbers for what it ties them to. A number on another
// policy ("a home office allowance of up to 180 euros", the hotel rate) or a
// number word no source holds ("fifty days") makes it a claim; "20 days" in
// digits matches "twenty days" in a source. Suggested by KolmoPDF: assert
// the amount and its policy together.

const { isScope } = require("../../../src/grounding/abstention");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const { CitationTracker } = require("../../../src/citation/citation-tracker");

// The handbook fixtures the verification used, one chunk per section
const SOURCES = [
  "Remote work is allowed two days per week with manager approval. New employees work from the office for their first month.",
  "The company pays up to 300 euros once for a home office setup. Employees must use the company VPN when working remotely.",
  "Working from another country is allowed for up to ten working days per year with HR approval.",
  "Full-time employees receive twenty days of paid vacation per year. Part-time employees receive vacation in proportion to their contracted hours. Unused vacation days can be carried over to the next year, up to a maximum of five days.",
  "Employees receive ten days of paid sick leave per year. A doctor's note is required for sick leave longer than three consecutive days.",
  "Primary caregivers receive sixteen weeks of paid parental leave. Secondary caregivers receive four weeks of paid parental leave.",
  "Meals on business travel are reimbursed up to 60 euros per day. Hotels are reimbursed up to 180 euros per night, or 250 euros per night in London, Paris and New York.",
  "Expenses must be submitted within 30 days of the trip with receipts attached. Expenses over 1,000 euros need approval from a director before the trip.",
].map((content, i) => ({ id: `handbook#${i}`, content }));

const LEAD =
  "The reference documents don't say anything about bringing a dog to the office.";
const TAIL = "For an answer, you'd need to check with your manager or HR.";

// [id, scope sentence, counts as part of the abstention]
const CASES = [
  [
    "release example",
    "They only cover remote work (a one-time home office allowance of up to 300 euros, mandatory VPN use, and remote work of two days per week with manager approval) and paid vacation.",
    true,
  ],
  [
    "number not in the sources",
    "They only cover remote work (a one-time home office allowance of up to 500 euros, mandatory VPN use, and remote work of two days per week with manager approval) and paid vacation.",
    false,
  ],
  ["no numbers", "They only cover remote work and paid vacation.", true],
  [
    "right policies, words",
    "They only cover remote work (two days per week with manager approval) and paid vacation of twenty days per year.",
    true,
  ],
  [
    "right policies, digits for words (F-035)",
    "They only cover remote work (2 days per week with manager approval) and paid vacation of 20 days per year.",
    true,
  ],
  [
    "number word in no source (F-035)",
    "They only cover remote work (two days per week with manager approval) and paid vacation of fifty days per year.",
    false,
  ],
  [
    "hotel rate as home office allowance (F-036)",
    "They only cover remote work (a one-time home office allowance of up to 180 euros, mandatory VPN use, and remote work of two days per week with manager approval) and paid vacation.",
    false,
  ],
  [
    "vacation days as remote work (F-036)",
    "They only cover remote work (a one-time home office allowance of up to 300 euros, and remote work of twenty days per year with manager approval) and paid vacation.",
    false,
  ],
  [
    "vacation days as remote work, digits (F-036)",
    "They only cover remote work (a one-time home office allowance of up to 300 euros, and remote work of 20 days per year with manager approval) and paid vacation.",
    false,
  ],
  [
    "sick leave as vacation (F-036)",
    "They only cover remote work (two days per week with manager approval) and paid vacation of ten days per year.",
    false,
  ],
  [
    "parental leave as vacation (F-036)",
    "They only cover remote work (two days per week with manager approval) and paid vacation of sixteen days per year.",
    false,
  ],
  [
    "working abroad as working from home (F-036)",
    "They only cover remote work (a one-time home office allowance of up to 300 euros, and working from home for up to ten days per year) and paid vacation.",
    false,
  ],
  [
    "numbers swapped between policies (F-036)",
    "They only cover remote work (twenty days per week with manager approval) and paid vacation of two days per year.",
    false,
  ],
  [
    "right number, wrong unit",
    "They cover paid vacation of twenty weeks per year.",
    false,
  ],
  [
    "bracket with no subject of its own",
    "They cover remote work (up to 300 euros for a home office) and expenses (over 1,000 euros with a director's approval).",
    true,
  ],
  [
    "two sentences on the same subject",
    "They cover sick leave of ten days and working from another country for up to ten working days.",
    true,
  ],
];

describe("scope sentences: each number with what it belongs to", () => {
  test.each(CASES)("%s", (_id, scope, counts) => {
    expect(isScope(scope, SOURCES)).toBe(counts);
  });

  test.each(CASES)("checkAnswer: %s", async (_id, scope, counts) => {
    const result = await checkAnswer({
      answer: `${LEAD} ${scope} ${TAIL}`,
      sources: SOURCES,
      allowAbstention: true,
      allowFraming: true,
      evaluate: false,
    });
    expect(result.grounded).toBe(counts);
    expect(result.unsupported).toEqual(counts ? [] : [scope]);
  });

  test("CitationTracker agrees", () => {
    const track = (scope) =>
      new CitationTracker({ allowAbstention: true, allowFraming: true }).track(
        `${LEAD} ${scope} ${TAIL}`,
        SOURCES,
      ).hallucinationReport.hallucinationRate;
    expect(track(CASES[0][1])).toBe(0);
    expect(track(CASES[4][1])).toBe(0);
    expect(track(CASES[5][1])).toBeGreaterThan(0);
    expect(track(CASES[6][1])).toBeGreaterThan(0);
  });

  test("a scope sentence with a number still needs sources", () => {
    expect(isScope(CASES[3][1])).toBe(false);
    expect(isScope(CASES[3][1], [])).toBe(false);
  });
});

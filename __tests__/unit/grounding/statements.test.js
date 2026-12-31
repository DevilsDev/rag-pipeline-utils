"use strict";

/**
 * Amounts belong to a policy and a coverage, also when a heading, a table's
 * row or column, or an earlier part of the sentence names them. From
 * KolmoPDF's test: two policies with the same amounts in reverse order, so a
 * correct number attached to the wrong policy or coverage must still fail.
 */
const { readStatements } = require("../../../src/grounding/statements");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const { computeFaithfulness } = require("../../../src/evaluate/faithfulness");

const LAYOUTS = {
  "one sentence per policy": [
    "The Standard policy covers theft up to 500 euros and water damage up to 900 euros.",
    "The Premium policy covers theft up to 900 euros and water damage up to 500 euros.",
  ],
  "one document": [
    "The Standard policy covers theft up to 500 euros and water damage up to 900 euros. The Premium policy covers theft up to 900 euros and water damage up to 500 euros.",
  ],
  "one coverage per sentence": [
    "Theft is covered up to 500 euros under the Standard policy and up to 900 euros under the Premium policy. Water damage is covered up to 900 euros under the Standard policy and up to 500 euros under the Premium policy.",
  ],
  respectively: [
    "Under the Standard policy, theft and water damage are covered up to 500 and 900 euros respectively.",
    "Under the Premium policy, theft and water damage are covered up to 900 and 500 euros respectively.",
  ],
  headings: [
    "# Standard policy\n\nTheft is covered up to 500 euros.\n\nWater damage is covered up to 900 euros.",
    "# Premium policy\n\nTheft is covered up to 900 euros.\n\nWater damage is covered up to 500 euros.",
  ],
  "headings without marks": [
    "Standard policy\n\nTheft is covered up to 500 euros. Water damage is covered up to 900 euros.\n\nPremium policy\n\nTheft is covered up to 900 euros. Water damage is covered up to 500 euros.",
  ],
  lists: [
    "Standard policy:\n- Theft: 500 euros\n- Water damage: 900 euros\n\nPremium policy:\n- Theft: 900 euros\n- Water damage: 500 euros",
  ],
  "named in the first sentence": [
    "This page describes the Standard policy. Theft is covered up to 500 euros. Water damage is covered up to 900 euros.",
    "This page describes the Premium policy. Theft is covered up to 900 euros. Water damage is covered up to 500 euros.",
  ],
  "it covers": [
    "The Standard policy is for students. It covers theft up to 500 euros. It covers water damage up to 900 euros.",
    "The Premium policy is for families. It covers theft up to 900 euros. It covers water damage up to 500 euros.",
  ],
  "table, a column per policy": [
    "| Coverage | Standard policy | Premium policy |\n|---|---|---|\n| Theft | 500 euros | 900 euros |\n| Water damage | 900 euros | 500 euros |",
  ],
  "table, a row per policy, unit in the header": [
    "| Policy | Theft (euros) | Water damage (euros) |\n|---|---|---|\n| Standard | 500 | 900 |\n| Premium | 900 | 500 |",
  ],
  "table, a row per amount, policy named once": [
    "| Policy | Coverage | Limit |\n|---|---|---|\n| Standard | Theft | 500 euros |\n| | Water damage | 900 euros |\n| Premium | Theft | 900 euros |\n| | Water damage | 500 euros |",
  ],
  "table with a cell per line, as from a Word file": [
    "Coverage\nStandard\nPremium\nTheft\n500 euros\n900 euros\nWater damage\n900 euros\n500 euros",
  ],
};
const LIMITS = {
  Standard: { theft: 500, "water damage": 900 },
  Premium: { theft: 900, "water damage": 500 },
};
const other = (n) => 1400 - n;
const ANSWERS = [
  (p, c, n) => `The ${p} policy covers ${c} up to ${n} euros.`,
  (p, c, n) => `Under the ${p} policy, ${c} is covered up to ${n} euros.`,
  (p, c, n) => `With ${p}, the limit for ${c} is ${n} euros.`,
  (p, c, n) => `${p} pays €${n} for ${c}.`,
];

const check = (answer, docs, options = {}) =>
  checkAnswer({
    answer,
    sources: docs.map((content, i) => ({ id: `d${i}`, content })),
    evaluate: false,
    ...options,
  });

describe.each(Object.entries(LAYOUTS))("%s", (_name, docs) => {
  const cases = Object.entries(LIMITS).flatMap(([policy, limits]) =>
    Object.entries(limits).flatMap(([coverage, limit]) =>
      ANSWERS.map((answer) => [
        answer(policy, coverage, limit),
        answer(policy, coverage, other(limit)),
      ]),
    ),
  );
  test.each(cases)("right: %s / wrong: %s", async (right, wrong) => {
    expect((await check(right, docs)).unsupported).toEqual([]);
    expect((await check(wrong, docs)).unsupported).toEqual([wrong]);
  });

  test("two amounts in one answer", async () => {
    const right =
      "The Standard policy covers theft up to 500 euros and water damage up to 900 euros.";
    const wrong =
      "The Standard policy covers theft up to 900 euros and water damage up to 500 euros.";
    expect((await check(right, docs)).grounded).toBe(true);
    expect((await check(wrong, docs)).grounded).toBe(false);
  });

  test("the faithfulness score agrees", () => {
    const results = docs.map((content) => ({ content }));
    const score = (answer) => computeFaithfulness(answer, results).score;
    expect(score(ANSWERS[0]("Premium", "theft", 900))).toBe(1);
    expect(score(ANSWERS[0]("Premium", "theft", 500))).toBe(0);
  });

  test("saying that a covered thing isn't covered is flagged", async () => {
    for (const answer of [
      "The Premium policy doesn't cover theft.",
      "Water damage isn't covered under the Standard policy.",
      "The documents don't mention theft under the Premium policy.",
    ]) {
      const { unsupported } = await check(answer, docs, {
        allowAbstention: true,
      });
      expect(unsupported).toEqual([answer]);
    }
    const gap = "The documents don't mention bicycles.";
    const { grounded } = await check(gap, docs, { allowAbstention: true });
    expect(grounded).toBe(true);
  });
});

describe("the answer's own headings and pronouns", () => {
  const docs = LAYOUTS.headings;
  test.each([
    ["The Premium policy is broader. It covers theft up to 500 euros.", 1],
    ["## Premium policy\n\n- Theft: 500 euros\n- Water damage: 500 euros", 1],
    ["## Premium policy\n\n- Theft: 900 euros\n- Water damage: 500 euros", 0],
  ])("%j", async (answer, wrong) => {
    const { unsupported } = await check(answer, docs);
    expect(unsupported.filter((s) => /\d/.test(s))).toHaveLength(wrong);
  });
});

describe("a table with a cell that says not covered", () => {
  const docs = [
    "| Coverage | Standard | Basic |\n|---|---|---|\n| Theft | 500 euros | 250 euros |\n| Storm damage | 1500 euros | Not covered |",
  ];
  test.each([
    ["The Standard policy covers theft up to 500 euros.", true],
    ["The Basic policy doesn't cover storm damage.", true],
    ["The Basic policy covers storm damage up to 1500 euros.", false],
    ["The Standard policy doesn't cover storm damage.", false],
  ])("%s %s", async (answer, grounded) => {
    expect((await check(answer, docs)).grounded).toBe(grounded);
  });
});

describe("a gap the sources don't have", () => {
  const docs = [
    "# Leave\n\nParental leave is sixteen weeks. The policy is reviewed by HR.",
    "Fire drills take place every four weeks. Wages are paid on the 25th of each month.",
  ];
  test.each([
    ["The rules don't mention fire drills.", true],
    ["The documents don't say how long parental leave is.", true],
    ["I couldn't find any information about when wages are paid.", true],
    // Open questions, and kinds of answer that the sources don't have
    ["The documents don't say who can take parental leave part-time.", false],
    ["The documents don't say how parental leave affects bonuses.", false],
    ["The documents don't say when the parental leave policy started.", false],
    ["The documents don't say how this applies to parental leave.", false],
    ["I don't know.", false],
  ])("%s contradicted: %s", async (answer, contradicted) => {
    const result = await check(answer, docs, { allowAbstention: true });
    expect(result.grounded).toBe(!contradicted);
    expect(result.abstention.contradicted).toEqual(
      contradicted ? [answer] : undefined,
    );
  });
});

test("times, dates and identifiers are not amounts", () => {
  const amounts = readStatements(
    "Open from 9:00 to 17:00. Order A-1042 arrives on December 10, 2026. Founded in 1992.",
  ).filter((s) => s.amount);
  expect(amounts).toEqual([]);
});

test.each(["( ", "* ", "- a\n", "a | b\n", "Theft: ", "5 kg ", "x, "])(
  "%j repeated is read in linear time",
  (part) => {
    const start = Date.now();
    readStatements(`${part.repeat(20000)} 5 kg`);
    expect(Date.now() - start).toBeLessThan(5000);
  },
);

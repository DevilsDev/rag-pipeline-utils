"use strict";

/**
 * Amounts belong to a policy and a coverage, also when a heading, a table's
 * row or column, or an earlier part of the sentence names them. From
 * KolmoPDF's test: two policies with the same amounts in reverse order, so a
 * correct number attached to the wrong policy or coverage must still fail.
 */
const { readStatements } = require("../../../src/grounding/statements");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const { isAbstention } = require("../../../src/grounding/abstention");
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

test("times and dates are compared, years and codes are names", () => {
  const read = readStatements(
    "Open from 9:00 to 5 pm. Order A-1042 arrives on December 10, 2026. Founded in 1992.",
  );
  expect(
    read.filter((s) => s.amount).map(({ amount: a }) => `${a.value} ${a.unit}`),
  ).toEqual(["900 clock", "1700 clock", "1210 dated"]);
});

// From the wider test on rag-test: right for one thing, wrong for the other
describe("what an amount belongs to, beyond policies", () => {
  test.each([
    [
      ["Revenue was 38 million euros in 2024 and 52 million euros in 2025."],
      "Revenue was 38 million euros in 2024.",
      "Revenue was 38 million euros in 2025.",
    ],
    [
      [
        "HX-200 Heat Pump\n\nWeight: 135 kg.",
        "HX-300 Heat Pump\n\nWeight: 172 kg.",
      ],
      "The HX-200 has a weight of 135 kg.",
      "The HX-200 weighs 172 kg.",
    ],
    [
      [
        "The Severity 1 has a response time of 15 minutes and a resolution time of 240 minutes. The Severity 2 has a response time of 60 minutes and a resolution time of 480 minutes.",
      ],
      "Severity 2 has a resolution time of 480 minutes.",
      "Severity 2 has a resolution time of 240 minutes.",
    ],
    [
      [
        "Band A homes pay 1,100 pounds a year.",
        "Band B homes pay 1,300 pounds a year.",
      ],
      "Band A's homes pay 1,100 pounds a year.",
      "Band A homes pay 1,300 pounds a year.",
    ],
    [
      [
        "The Basic plan has a setup fee of 49 euros and an overage charge of 5 euros. The Team plan has a setup fee of 5 euros and an overage charge of 12 euros.",
      ],
      "The Basic plan has an overage charge of 5 euros.",
      "The Team plan has an overage charge of 5 euros.",
    ],
    [
      ["Item,Adults,Children\nIbuprofen,400 mg,200 mg\nCetirizine,10 mg,5 mg"],
      "For adults, the dose of ibuprofen is 400 mg.",
      "For adults, the dose of ibuprofen is 200 mg.",
    ],
    [
      ["Check-in is at 3 pm. Check-out is at 11 am."],
      "Check-out is at 11:00.",
      "Check-out is at 15:00.",
    ],
    [
      [
        "The spring term starts on 15 January. The autumn term starts on 1 September.",
      ],
      "The spring term starts on January 15.",
      "The spring term starts on 1 September.",
    ],
    [
      [
        "The Lisbon office has a score of 412. The Porto office has a score of 287.",
      ],
      "The score of the Lisbon office is 412.",
      "The score of the Lisbon office is 287.",
    ],
  ])("%j", async (sources, right, wrong) => {
    expect((await checkAnswer({ answer: right, sources })).unsupported).toEqual(
      [],
    );
    expect((await checkAnswer({ answer: wrong, sources })).unsupported).toEqual(
      [wrong],
    );
  });

  test.each([
    "mg",
    "g",
    "ml",
    "mm",
    "km/h",
    "g/L",
    "°C",
    "kW",
    "V",
    "dB",
    "mg/kg",
  ])("in %s", async (unit) => {
    const sources = [
      `# Alpha plan\n\nThe limit is 5 ${unit}.`,
      `# Beta plan\n\nThe limit is 9 ${unit}.`,
    ];
    const answer = (n) => `The limit for the Alpha plan is ${n} ${unit}.`;
    expect((await checkAnswer({ answer: answer(5), sources })).grounded).toBe(
      true,
    );
    expect((await checkAnswer({ answer: answer(9), sources })).grounded).toBe(
      false,
    );
  });
});

describe("saying that the sources lack something", () => {
  const sources = [
    "| Item | Day pass | Annual pass |\n| --- | --- | --- |\n| Guest visits | 12 pounds | 4 pounds |",
  ];
  const wordings = [
    (t) => `The membership rules never mention ${t}.`,
    (t) => `The membership rules leave out ${t}.`,
    (t) => `I wasn't able to find anything on ${t}.`,
    (t) => `I have no information about ${t}.`,
    (t) => `No mention is made of ${t}.`,
    (t) => `Nowhere in the membership rules is ${t} mentioned.`,
    (t) => `I looked for ${t}, but the membership rules don't list it.`,
    (t) => `Details on ${t} are not provided.`,
    (t) => `The question about ${t} is not answered by the membership rules.`,
  ];
  test.each(wordings.map((w) => [w("…"), w]))("%s", async (_, wording) => {
    const check = (answer) =>
      checkAnswer({ answer, sources, allowAbstention: true });
    expect((await check(wording("a sauna"))).grounded).toBe(true);
    const denied = wording("guest visits");
    expect((await check(denied)).unsupported).toEqual([denied]);
  });

  test.each([
    "Refunds are not available after 30 days.",
    "Visitors cannot find parking on site.",
    "No information is shared with third parties.",
    "Sales data is missing from March.",
    "Theft isn't covered by the Basic policy.",
    "It is not covered.",
    "None of the rooms have a balcony.",
  ])("a claim, not an abstention: %s", (sentence) => {
    expect(isAbstention(sentence)).toBe(false);
  });

  test("how to, when the sources say how", async () => {
    const answer = "The leaflet doesn't say how to store the tablets.";
    const check = await checkAnswer({
      answer,
      sources: ["Store the tablets below 25 °C."],
      allowAbstention: true,
    });
    expect(check.unsupported).toEqual([answer]);
  });
});

test.each(["( ", "* ", "- a\n", "a | b\n", "Theft: ", "5 kg ", "x, "])(
  "%j repeated is read in linear time",
  (part) => {
    const start = Date.now();
    readStatements(`${part.repeat(20000)} 5 kg`);
    expect(Date.now() - start).toBeLessThan(5000);
  },
);

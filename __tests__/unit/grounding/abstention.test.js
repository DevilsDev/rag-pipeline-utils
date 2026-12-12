"use strict";

const {
  checkAbstention,
  isAbstention,
  questionCoverage,
} = require("../../../src/grounding/abstention");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const main = require("../../../src/index");
const evalPackage = require("../../../src/packages/eval");
const edge = require("../../../src/edge");

const HANDBOOK = [
  "Full-time employees receive twenty days of paid vacation per year.",
  "Remote work is allowed two days per week with manager approval.",
];
const PARENTAL = "How long is parental leave?";
const VACATION = "How many vacation days do full-time employees get?";

describe("isAbstention", () => {
  test.each([
    "I don't know.",
    "Sorry, I don't know.",
    "I'm not sure.",
    "I could not find information about parental leave in the provided documents.",
    "The handbook doesn't say how parental leave works.",
    "The provided context does not mention parental leave.",
    "The documents don't specify a deadline.",
    "The sources do not contain any details on pricing.",
    "There is no information about parental leave in the sources.",
    "That is not mentioned in the provided documents.",
    "I can't answer that based on the provided context.",
    "I don't have information about that.",
    "No information about parental leave was found.",
  ])("abstains: %s", (sentence) => {
    expect(isAbstention(sentence)).toBe(true);
  });

  test.each([
    "Guests are not allowed in the lab.",
    "Employees do not receive bonuses in their first year.",
    "The policy does not apply to contractors.",
    "Managers don't approve leave longer than two weeks.",
    "No employee may work more than forty hours.",
    "There is no fee for the first visit.",
    "No data on EU customers is kept.",
    "Expense reports are due within thirty days.",
  ])("makes a claim: %s", (sentence) => {
    expect(isAbstention(sentence)).toBe(false);
  });
});

describe("questionCoverage", () => {
  test("is the share of the question's content words found in the sources", () => {
    expect(questionCoverage(VACATION, HANDBOOK)).toBe(1);
    expect(questionCoverage(PARENTAL, HANDBOOK)).toBe(0);
    expect(questionCoverage("What is it?", HANDBOOK)).toBeNull();
  });

  test("matches plurals and reads LangChain-style documents", () => {
    expect(
      questionCoverage("Which employee gets a vacation?", [
        { pageContent: HANDBOOK[0] },
      ]),
    ).toBe(1);
  });
});

describe("checkAbstention", () => {
  test("a right abstention, a missed answer, and an answer that should have abstained", () => {
    expect(
      checkAbstention({
        question: PARENTAL,
        answer: "The handbook doesn't say.",
        sources: HANDBOOK,
      }),
    ).toEqual({
      abstained: true,
      partial: false,
      sentences: ["The handbook doesn't say."],
      coverage: 0,
      covered: false,
      verdict: "correct_abstention",
    });
    expect(
      checkAbstention({
        question: VACATION,
        answer: "I don't know.",
        sources: HANDBOOK,
      }).verdict,
    ).toBe("unneeded_abstention");
    expect(
      checkAbstention({
        question: PARENTAL,
        answer: "Parental leave is sixteen weeks.",
        sources: HANDBOOK,
      }).verdict,
    ).toBe("should_abstain");
    expect(
      checkAbstention({
        question: VACATION,
        answer: "Twenty days.",
        sources: HANDBOOK,
      }).verdict,
    ).toBe("answered");
  });

  test("a partial abstention", () => {
    const check = checkAbstention({
      question: PARENTAL,
      answer: `${HANDBOOK[0]} The handbook doesn't mention parental leave.`,
      sources: HANDBOOK,
    });
    expect(check).toMatchObject({
      abstained: true,
      partial: true,
      verdict: "correct_abstention",
    });
  });

  test("without a question: answered or abstained", () => {
    expect(checkAbstention({ answer: "I don't know." }).verdict).toBe(
      "abstained",
    );
    expect(checkAbstention({ answer: HANDBOOK[0] }).verdict).toBe("answered");
    expect(checkAbstention({ answer: "" }).abstained).toBe(false);
  });

  test("minCoverage sets when the sources cover the question", () => {
    const question =
      "How many vacation days do seasonal contractors in Canada get?";
    expect(
      checkAbstention({ question, answer: "I don't know.", sources: HANDBOOK })
        .covered,
    ).toBe(false);
    expect(
      checkAbstention({
        question,
        answer: "I don't know.",
        sources: HANDBOOK,
        minCoverage: 0.3,
      }).covered,
    ).toBe(true);
  });

  test("rejects a non-string answer", () => {
    expect(() => checkAbstention({ answer: null })).toThrow(TypeError);
  });

  test("is exported from the main package, @devilsdev/rag-eval and /edge", () => {
    expect(main.checkAbstention).toBe(checkAbstention);
    expect(evalPackage.checkAbstention).toBe(checkAbstention);
    expect(edge.checkAbstention).toBe(checkAbstention);
  });
});

describe("checkAnswer and abstentions", () => {
  test("reports the abstention; by default the abstaining sentence still counts as unsupported", async () => {
    const check = await checkAnswer({
      question: PARENTAL,
      answer: "I don't know.",
      sources: HANDBOOK,
      evaluate: false,
    });
    expect(check.grounded).toBe(false);
    expect(check.unsupported).toEqual(["I don't know."]);
    expect(check.abstention.verdict).toBe("correct_abstention");
  });

  test("allowAbstention: an answer that only abstains is grounded", async () => {
    const check = await checkAnswer({
      question: PARENTAL,
      answer: "I don't know.",
      sources: HANDBOOK,
      evaluate: false,
      allowAbstention: true,
    });
    expect(check).toMatchObject({
      grounded: true,
      groundedness: 1,
      unsupported: [],
    });
  });

  test("allowAbstention: claims are still checked, and groundedness counts only them", async () => {
    const wrong = await checkAnswer({
      question: PARENTAL,
      answer:
        "Full-time employees receive thirty days of paid vacation per year. " +
        "I'm not sure about parental leave.",
      sources: HANDBOOK,
      evaluate: false,
      allowAbstention: true,
    });
    expect(wrong.grounded).toBe(false);
    expect(wrong.groundedness).toBe(0);
    expect(wrong.unsupported).toEqual([
      "Full-time employees receive thirty days of paid vacation per year.",
    ]);
    const right = await checkAnswer({
      answer: `${HANDBOOK[0]} The handbook doesn't mention parental leave.`,
      sources: HANDBOOK,
      evaluate: false,
      allowAbstention: true,
    });
    expect(right).toMatchObject({ grounded: true, groundedness: 1 });
  });

  test("an empty answer reports no abstention", async () => {
    const check = await checkAnswer({ answer: " ", sources: HANDBOOK });
    expect(check.abstention).toMatchObject({
      abstained: false,
      verdict: "answered",
    });
  });
});

// KolmoPDF: a near miss, a source on the right topic without the date the
// question asks for. Abstaining is right; an answer from neighbouring facts
// is not.
describe("near miss: right topic, no date", () => {
  const {
    checkAbstention,
    askedFor,
  } = require("../../../src/grounding/abstention");
  const QUESTION =
    "When did the sixteen-week parental leave policy take effect?";
  const NO_DATE = [
    "Employees receive sixteen weeks of paid parental leave. The policy is reviewed every year by HR.",
  ];
  const DATED = [
    "Employees receive sixteen weeks of paid parental leave. The policy took effect on 1 March 2024.",
  ];

  test.each([
    ["When did the policy take effect?", "date"],
    ["What year was remote work introduced?", "date"],
    ["Since when are dogs allowed?", "date"],
    ["When can I work remotely?", null],
    ["When is the expense deadline?", null],
    ["How long is parental leave?", null],
  ])("askedFor(%s) is %s", (question, kind) => {
    expect(askedFor(question)).toBe(kind);
  });

  test("abstaining is a correct abstention", () => {
    expect(
      checkAbstention({
        question: QUESTION,
        sources: NO_DATE,
        answer:
          "The documents don't say when the parental leave policy took effect.",
      }),
    ).toMatchObject({
      covered: false,
      missing: "date",
      verdict: "correct_abstention",
    });
  });

  test("an answer from neighbouring facts should have abstained", () => {
    expect(
      checkAbstention({
        question: QUESTION,
        sources: NO_DATE,
        answer:
          "The parental leave policy took effect when HR reviewed it last year.",
      }).verdict,
    ).toBe("should_abstain");
  });

  test("with the date in the sources, answering is right", () => {
    const check = checkAbstention({
      question: QUESTION,
      sources: DATED,
      answer: "It took effect on 1 March 2024.",
    });
    expect(check).toMatchObject({ covered: true, verdict: "answered" });
    expect(check).not.toHaveProperty("missing");
  });

  test("'to the next year' and a version number are not dates", () => {
    // The rag-test handbook's vacation page: parental leave, no date
    const VACATION = [
      "Unused vacation days can be carried over to the next year, up to a maximum of five days. Primary caregivers receive sixteen weeks of paid parental leave. See handbook 4.3.3.",
    ];
    expect(
      checkAbstention({ question: QUESTION, sources: VACATION, answer: "x" })
        .missing,
    ).toBe("date");
  });

  test("'every year' is not a date", () => {
    expect(
      checkAbstention({ question: QUESTION, sources: NO_DATE, answer: "x" })
        .covered,
    ).toBe(false);
  });
});

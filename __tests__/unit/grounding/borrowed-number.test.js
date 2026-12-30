"use strict";

/**
 * F-036 in the 4.4.0 verification (DevilsDev/rag-test#15): a claim must not
 * take its number from something else in the sources.
 */
const { borrowedNumber } = require("../../../src/grounding/borrowed-number");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const { isScope } = require("../../../src/grounding/abstention");
const { computeFaithfulness } = require("../../../src/evaluate/faithfulness");

// The handbook fixtures as loadDocuments chunks them, headings included
const SOURCES = [
  "# Vacation and leave\n\n## Paid vacation\n\nFull-time employees receive twenty days of paid vacation per year.\nPart-time employees receive vacation in proportion to their contracted hours.\nUnused vacation days can be carried over to the next year, up to a maximum of five days.",
  "# Vacation and leave\n\n## Sick leave\n\nEmployees receive ten days of paid sick leave per year.\nA doctor's note is required for sick leave longer than three consecutive days.",
  "# Vacation and leave\n\n## Parental leave\n\nPrimary caregivers receive sixteen weeks of paid parental leave.\nSecondary caregivers receive four weeks of paid parental leave.",
  "Travel and expenses Limits Meals on business travel are reimbursed up to 60 euros per day. Hotels are reimbursed up to 180 euros per night, or 250 euros per night in London, Paris and New York. Economy class is required for flights shorter than six hours. Submitting expenses Expenses must be submitted within 30 days of the trip with receipts attached. Expenses over 1,000 euros need approval from a director before the trip.",
  "Remote work policy How often Remote work is allowed two days per week with manager approval. New employees work from the office for their first month.",
  "Remote work policy Equipment at home The company pays up to 300 euros once for a home office setup. Employees must use the company VPN when working remotely.",
  "Remote work policy Working abroad Working from another country is allowed for up to ten working days per year with HR approval.",
].map((content, i) => ({ id: `handbook#${i}`, content }));

const check = (answer, sources = SOURCES) => checkAnswer({ answer, sources });

describe("a number that belongs to something else", () => {
  test.each([
    "Full-time employees receive ten days of paid vacation per year.",
    "Full-time employees get 10 days of paid vacation per year.",
    "Meals are reimbursed up to 250 euros per day.",
    "Meals are reimbursed up to €250 per day.",
    "The company pays a one-time home office allowance of up to 300 days.",
  ])("is unsupported: %s", async (claim) => {
    const result = await check(claim);
    expect(result.unsupported).toEqual([claim]);
    expect(result.evaluation.scores.faithfulness).toBe(0);
    expect(computeFaithfulness(claim, SOURCES).score).toBe(0);
  });

  test("is a number mismatch, so no judge is asked", async () => {
    const generate = jest.fn();
    const result = await checkAnswer({
      answer: "Meals are reimbursed up to 250 euros per day.",
      sources: SOURCES,
      judge: { generate },
    });
    expect(result.grounded).toBe(false);
    expect(result.judge.verdicts[0].lexicalReason).toBe("number_mismatch");
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("correct claims stay supported", () => {
  test.each([
    "Full-time employees receive twenty days of paid vacation per year.",
    "Full-time employees receive 20 days of paid vacation per year.",
    "Employees receive ten days of paid sick leave per year.",
    "Meals are reimbursed up to 60 euros per day.",
    "Meals on business travel are reimbursed up to €60 per day.",
    "Hotels are reimbursed up to 180 euros per night.",
    "Hotels are reimbursed up to 250 euros per night in London.",
    "Expenses over 1,000 euros need approval from a director before the trip.",
    "Primary caregivers receive sixteen weeks of paid parental leave.",
    "Secondary caregivers receive four weeks of paid parental leave.",
    "Up to five unused vacation days can be carried over to the next year.",
    "Working from another country is allowed for up to ten working days per year with HR approval.",
  ])("%s", async (claim) => {
    expect((await check(claim)).unsupported).toEqual([]);
  });

  test("an amount in another unit, or stated by a second source, is not borrowed", () => {
    const sources = [
      "Standard support tickets are answered within 2 weeks.",
      "Priority support tickets are answered within 14 days.",
      "Standard support tickets are answered within 10 days in May.",
    ];
    expect(
      borrowedNumber(
        "Standard support tickets are answered within 10 days.",
        sources,
      ),
    ).toBeNull();
    expect(
      borrowedNumber(
        "Standard support tickets are answered within 14 days.",
        sources.slice(0, 2),
      ),
    ).toBeNull();
  });

  test("nothing is decided when no source sentence covers the subject", () => {
    expect(
      borrowedNumber("Contractors in Paris receive 250 euros for travel.", [
        "Contractors receive 60 euros.",
        "In Paris travel costs up to 250 euros.",
      ]),
    ).toBeNull();
  });
});

test("a number word no source has is missing, like the same number in digits", async () => {
  const sources = ["Support is offered through the staff portal every day."];
  for (const amount of ["ten days", "10 days"]) {
    const claim = `Support is offered through the staff portal for ${amount}.`;
    expect((await check(claim, sources)).unsupported).toEqual([claim]);
  }
});

test("a scope sentence doesn't borrow the working-abroad limit for working from home", () => {
  expect(
    isScope(
      "They only cover remote work (a one-time home office allowance of up to 300 euros, and working from home for up to ten days per year) and paid vacation.",
      SOURCES,
    ),
  ).toBe(false);
  expect(
    isScope(
      "They only cover remote work (a one-time home office allowance of up to 300 euros, and working from another country for up to ten days per year) and paid vacation.",
      SOURCES,
    ),
  ).toBe(true);
});

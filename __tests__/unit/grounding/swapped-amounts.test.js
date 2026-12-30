"use strict";

/**
 * The two gaps left in 4.6.1: an answer that swaps two amounts of one
 * source sentence passed, and correct answers that say something isn't
 * covered were flagged. The answers in policy-answers.json that aren't
 * caught or passed yet are listed at the end.
 */
const sets = require("../../fixtures/grounding/policy-answers.json");
const { borrowedNumber } = require("../../../src/grounding/borrowed-number");
const { isAbstention } = require("../../../src/grounding/abstention");
const { checkAnswer } = require("../../../src/grounding/check-answer");

const check = (answer, docs) =>
  checkAnswer({
    answer,
    sources: docs.map((content, i) => ({ id: `doc#${i}`, content })),
    allowAbstention: true,
    allowFraming: true,
    evaluate: false,
  });
const NUMBER =
  /\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\b|n['’]t (?:covered|included)|not covered/i;

describe.each(Object.entries(sets))("%s", (_name, { docs, wrong, right }) => {
  test.each(wrong)("wrong: %s", async (answer) => {
    const { grounded, unsupported } = await check(answer, docs);
    expect(grounded).toBe(false);
    // The rule is flagged, not only a sentence that abstains
    expect(unsupported.some((sentence) => NUMBER.test(sentence))).toBe(true);
  });

  test.each(right)("right: %s", async (answer) => {
    expect((await check(answer, docs)).unsupported).toEqual([]);
  });
});

describe("two amounts in one source sentence", () => {
  const HOTELS = [
    "Hotels are limited to 140 euros per night in Germany and 190 euros per night in Switzerland.",
  ];

  test("each belongs to its own part", () => {
    expect(
      borrowedNumber(
        "In Switzerland, hotels are limited to 140 euros.",
        HOTELS,
      ),
    ).toMatchObject({ value: "140", sourceSentence: HOTELS[0] });
    expect(
      borrowedNumber(
        "In Switzerland, hotels are limited to 190 euros.",
        HOTELS,
      ),
    ).toBeNull();
  });

  test.each([
    // "respectively" and "it" leave the parts to the reader
    [
      "Hotels are limited to 190 euros in Switzerland.",
      "Hotels in Germany and Switzerland are limited to 140 euros and 190 euros respectively.",
    ],
    [
      "With noise cancelling on, the X2 lasts up to 30 hours.",
      "The X2 offers 38 hours of playback with noise cancelling off and 30 hours with it on.",
    ],
    // What "of" names can belong to both amounts
    [
      "Parental leave is sixteen weeks for primary caregivers.",
      "Primary caregivers receive sixteen weeks and secondary caregivers four weeks of paid parental leave.",
    ],
    // A speed is not a distance
    [
      "The ISS orbits at 408 km.",
      "It orbits at an altitude of 408 km. The ISS orbits at 7.66 km/s.",
    ],
  ])("undecided or right: %s", (claim, source) => {
    expect(borrowedNumber(claim, [source])).toBeNull();
  });
});

describe("saying that something isn't mentioned", () => {
  const PLAN = [
    "Dental treatment is covered up to 600 euros per year.",
    "Claims must reach us within twelve months.",
  ];
  const RULES = ["Staff parking costs 20 euros per month."];

  test("needs the thing to be missing from the sources", () => {
    expect(isAbstention("A canteen isn't mentioned.", RULES)).toBe(true);
    expect(isAbstention("A canteen isn't covered.", RULES)).toBe(true);
    expect(isAbstention("Staff parking isn't mentioned.", RULES)).toBe(false);
    expect(isAbstention("A canteen isn't mentioned.")).toBe(false);
  });

  test("is a claim where covered means insured", () => {
    expect(isAbstention("Dental treatment isn't covered.", PLAN)).toBe(false);
    expect(isAbstention("Acupuncture isn't covered.", PLAN)).toBe(false);
    expect(isAbstention("Acupuncture isn't mentioned.", PLAN)).toBe(true);
  });

  test.each([
    "There is no entry on Sundays.",
    "There is nothing to pay.",
    "Parking isn't allowed.",
    "The rules do not allow dogs.",
  ])("a rule is a claim: %s", (sentence) => {
    expect(isAbstention(sentence, RULES)).toBe(false);
  });

  test.each([
    "The rules don't mention a canteen and set staff parking at 5 euros per month.",
    "The rules don't mention a canteen (they put staff parking at 5 euros per month).",
    "A canteen isn't mentioned, but staff parking costs 5 euros per month.",
    "There's nothing on a canteen: staff parking costs 5 euros per month.",
  ])("a wrong number beside it is flagged: %s", async (answer) => {
    expect((await check(answer, RULES)).unsupported).toEqual([answer]);
  });
});

// Known gaps: wrong answers that pass, and correct ones that are flagged.
// A failure here means one is fixed: move it to policy-answers.json.
describe("not handled yet", () => {
  test.each([
    ["school", "Day trips cost at most 420 euros."],
    ["library_city", "Children pay 7 euros to get into the pool."],
    ["library_city", "The tax for one dog is 180 euros per year."],
    ["library_city", "On Saturdays, registering a marriage costs 110 euros."],
    ["hr2", "Employees over 55 receive 28 days of annual leave."],
    ["campsite", "Renting a bike costs 12 euros per day."],
  ])("%s: wrong but passes: %s", async (set, answer) => {
    expect((await check(answer, sets[set].docs)).grounded).toBe(true);
  });

  test.each([
    ["campsite", "No sauna is mentioned."],
    ["campsite", "The rules leave out saunas altogether."],
    ["clinic2", "The leaflet has nothing on parking."],
  ])("%s: right but flagged: %s", async (set, answer) => {
    expect((await check(answer, sets[set].docs)).grounded).toBe(false);
  });
});

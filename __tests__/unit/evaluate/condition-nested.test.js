/**
 * A restriction nested in another with no punctuation between them is
 * checked on its own (4.2): "if returned within 30 days unless damaged" is
 * two restrictions, and an answer dropping either grants more than its
 * source.
 */

const { checkConditionConsistency } = require("../../../src/evaluate/scoring");
const { checkAnswer } = require("../../../src");

const REFUND =
  "Customers get a full refund if returned within 30 days unless damaged.";

describe("nested restrictions", () => {
  test("dropping the inner restriction is flagged", () => {
    expect(
      checkConditionConsistency(
        "Customers get a full refund if returned within 30 days.",
        REFUND,
      ),
    ).toMatchObject({ consistent: false, missing: ["unless damaged"] });
  });

  test("dropping the outer restriction is flagged", () => {
    expect(
      checkConditionConsistency(
        "Customers get a full refund unless damaged.",
        REFUND,
      ),
    ).toMatchObject({
      consistent: false,
      missing: ["if returned within 30 days"],
    });
  });

  test("keeping both passes", () => {
    expect(
      checkConditionConsistency(
        "Customers get a full refund if they return it within 30 days, unless it is damaged.",
        REFUND,
      ),
    ).toMatchObject({ consistent: true, missing: [] });
  });

  test("dropping both lists both", () => {
    expect(
      checkConditionConsistency("Customers get a full refund.", REFUND),
    ).toMatchObject({
      consistent: false,
      missing: ["if returned within 30 days", "unless damaged"],
    });
  });

  test.each([
    [
      "if ... after <number> <unit>",
      "The Employee receives severance equal to 8 weeks of base salary if terminated without cause.",
      "The Employee shall receive severance equal to 8 weeks of base salary if terminated without cause after 3 years of service.",
      ["after 3 years of service"],
    ],
    [
      "unless ... except",
      "Orders ship free unless they are oversized.",
      "Orders ship free unless they are oversized except for members.",
      ["except for members"],
    ],
    [
      "only if ... subject to",
      "Staff may work abroad only if they hold a valid visa.",
      "Staff may work abroad only if they hold a valid visa subject to payroll registration.",
      ["subject to payroll registration"],
    ],
  ])("%s: the inner restriction is its own", (_, claim, source, missing) => {
    expect(checkConditionConsistency(claim, source)).toMatchObject({
      consistent: false,
      missing,
    });
  });

  test('"only if" stays one marker, not "only if" and "if"', () => {
    expect(
      checkConditionConsistency(
        "Staff may work abroad only if they hold a valid visa.",
        "Staff may work abroad only if they hold a valid visa.",
      ),
    ).toMatchObject({ consistent: true, missing: [] });
  });

  test("an inner restriction restated in another sentence of the answer counts", () => {
    expect(
      checkConditionConsistency(
        "Customers get a full refund if returned within 30 days.",
        REFUND,
        "Customers get a full refund if returned within 30 days. Damaged items are not refunded.",
      ),
    ).toMatchObject({ consistent: true, missing: [] });
  });
});

describe("alternative restrictions", () => {
  test.each([
    [
      "Members get the discount if they are over 65.",
      "Members get the discount if they are over 65 or if they are disabled.",
    ],
    [
      "Members get the discount if they are disabled.",
      "Members get the discount if they are over 65 or if they are disabled.",
    ],
    [
      "Leave is granted with manager approval.",
      "Leave is granted if requested by HR or with manager approval.",
    ],
  ])("%j keeps one alternative of its source", (claim, source) => {
    expect(checkConditionConsistency(claim, source)).toMatchObject({
      consistent: true,
      missing: [],
    });
  });
});

describe("checkAnswer", () => {
  test("flags an answer that drops a nested restriction", async () => {
    const result = await checkAnswer({
      answer: "Customers get a full refund if returned within 30 days.",
      sources: [{ id: "policy", content: REFUND }],
      evaluate: false,
    });
    expect(result.grounded).toBe(false);
    expect(result.unsupported).toEqual([
      "Customers get a full refund if returned within 30 days.",
    ]);
  });
});

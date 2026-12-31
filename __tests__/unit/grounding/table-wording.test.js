/**
 * Amounts from a table when the answer words the column another way than its
 * header, and when only a heading says which policy the table is about.
 */

const { checkAnswer } = require("../../../src/grounding/check-answer");

const grounded = async (source, answer) =>
  (await checkAnswer({ answer, sources: [source], evaluate: false })).grounded;

const prices = (a, b) =>
  `| Ticket | ${a} | ${b} |\n| --- | --- | --- |\n| Student | 15 euros | 19 euros |\n| Adult | 22 euros | 27 euros |`;

describe.each([
  ["Weekday", "Weekend"],
  ["Weekday price", "Weekend price"],
])('columns "%s" and "%s"', (a, b) => {
  test.each([
    ["The weekend price of a student ticket is 19 euros.", true],
    ["A student ticket costs 19 euros at the weekend.", true],
    ["Student tickets cost 19 euros on a weekend.", true],
    ["On weekends, students pay 19 euros.", true],
    ["A student ticket costs 15 euros on weekdays.", true],
    ["The weekend price of a student ticket is 15 euros.", false],
    ["A student ticket costs 15 euros at the weekend.", false],
    ["Student tickets cost 15 euros on a weekend.", false],
    ["On weekends, students pay 15 euros.", false],
    ["An adult ticket costs 22 euros at weekends.", false],
  ])("%s %s", async (answer, right) => {
    expect(await grounded(prices(a, b), answer)).toBe(right);
  });
});

describe("a policy that no source names", () => {
  const TABLE =
    "# Premium policy\n\n| Coverage | Limit | Excess |\n| --- | --- | --- |\n| Storm | 3,000 euros | 14 euros |";
  const SENTENCE =
    "The Premium policy pays up to 3,000 euros for storm damage.";
  const TRAVEL =
    "# Travel policy\n\nHotels are reimbursed up to 180 euros a night.";

  test.each([
    [TABLE, "The Standard policy has a storm limit of 3,000 euros."],
    [TABLE, "Under the Standard policy, the storm limit is 3,000 euros."],
    [SENTENCE, "The Standard policy pays up to 3,000 euros for storm damage."],
  ])("flags its amount", async (source, answer) => {
    expect(await grounded(source, answer)).toBe(false);
  });

  test.each([
    [TABLE, "The Premium policy has a storm limit of 3,000 euros."],
    [TABLE, "The storm limit is 3,000 euros."],
    [TABLE, "Your policy has a storm limit of 3,000 euros."],
    [TRAVEL, "The Company policy reimburses hotels up to 180 euros a night."],
  ])("passes a right answer", async (source, answer) => {
    expect(await grounded(source, answer)).toBe(true);
  });
});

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

const limits = (theft, storm) =>
  `| Coverage | Limit | Excess |\n| --- | --- | --- |\n| Theft | ${theft} |\n| Storm | ${storm} |`;
const BASIC = limits("500 euros | 50 euros", "3,000 euros | 14 euros");
const PLUS = limits("900 euros | 25 euros", "7,000 euros | 10 euros");

describe("which policy a table is about", () => {
  const caption = (name, end) =>
    `The table below sets out what the ${name} policy pays for each kind of damage in one insurance year, with the excess that customers pay themselves${end}\n\n`;
  const captions = (end) =>
    `${caption("Basic", end)}${BASIC}\n\n${caption("Plus", end)}${PLUS}`;
  const rows = (table) => table.split("\n").slice(2).join("\n");
  const GROUPED = `${BASIC.split("\n").slice(0, 2).join("\n")}\n| Basic policy | | |\n${rows(BASIC)}\n| Plus policy | | |\n${rows(PLUS)}`;

  describe.each([
    ["a long caption", captions("")],
    ["a long caption with a period", captions(".")],
    ["a row of its own", GROUPED],
  ])("from %s", (_, source) => {
    test.each([
      ["The theft limit of the Basic policy is 500 euros.", true],
      ["The theft limit of the Plus policy is 900 euros.", true],
      ["Under the Plus policy, the excess for storm is 10 euros.", true],
      ["The Basic policy covers theft up to 900 euros.", false],
      ["The Plus policy covers theft up to 500 euros.", false],
      ["Under the Plus policy, the excess for storm is 14 euros.", false],
    ])("%s %s", async (answer, right) => {
      expect(await grounded(source, answer)).toBe(right);
    });
  });

  test("a caption that names both columns tells neither apart", async () => {
    const source =
      "The table compares what Basic and Premium pay\n\n| Coverage | Basic | Premium |\n| --- | --- | --- |\n| Theft | 500 euros | 900 euros |";
    expect(await grounded(source, "Basic pays 500 euros for theft.")).toBe(
      true,
    );
    expect(await grounded(source, "Basic pays 900 euros for theft.")).toBe(
      false,
    );
  });
});

describe("another column of the row", () => {
  const BIKES =
    "| Hire period | Price | Deposit |\n| --- | --- | --- |\n| One day | 22 euros | 80 euros |";
  test.each([
    [BASIC, "Theft is covered up to 500 euros.", true],
    [BASIC, "The excess for theft is 50 euros.", true],
    [BASIC, "Theft is covered up to 50 euros.", false],
    [BASIC, "The policy pays up to 14 euros for storm.", false],
    [BIKES, "Hiring a bike for one day costs 22 euros.", true],
    [BIKES, "The deposit for one day is 80 euros.", true],
    [BIKES, "Hiring a bike for one day costs 80 euros.", false],
  ])("%#: %s %s", async (source, answer, right) => {
    expect(await grounded(source, answer)).toBe(right);
  });
});

describe("a table in thousands", () => {
  const table = (title) =>
    `${title}\n\n| Agency | Salaries | Travel |\n| --- | --- | --- |\n| Parks | $1,200 | $85 |\n| Roads | $4,300 | $210 |`;

  describe.each([
    "Table 3: Budget by agency, dollars in thousands",
    "Budget by agency (in thousands of dollars)",
    "Budget by agency (US$ 000s)",
  ])("%s", (title) => {
    test.each([
      ["Parks spent $1.2 million on salaries.", true],
      ["The travel budget of Roads is $210,000.", true],
      ["The travel budget of Roads is $210 thousand.", true],
      ["The travel budget of Parks is $210,000.", false],
      ["The salaries budget of Roads is $1,200,000.", false],
      ["The travel budget of Roads is $210 million.", false],
    ])("%s %s", async (answer, right) => {
      expect(await grounded(table(title), answer)).toBe(right);
    });
  });

  test("only where the table says so", async () => {
    const source = table("Budget by agency, seen by thousands of visitors");
    expect(
      await grounded(source, "The travel budget of Roads is $210,000."),
    ).toBe(false);
  });
});

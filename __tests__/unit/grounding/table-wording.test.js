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
    "Budget by agency ($'000)",
    "Budget by agency ($1,000)",
    "Budget by agency (000 omitted)",
    "Budget by agency (USD thousand)",
    "Budget by agency (Thousands)",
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

  test("a year in the title is no unit", async () => {
    const source = table(
      "Budget by agency for the year ended June 30, 2004 (dollars in thousands)",
    ).replace("$210", "210");
    expect(
      await grounded(source, "The travel budget of Roads is $210,000."),
    ).toBe(true);
    expect(
      await grounded(source, "The travel budget of Parks is $210,000."),
    ).toBe(false);
  });

  test("in the header, in dollars of a year", async () => {
    const source =
      "| Fiscal year | Aid in billions of constant 2004 $s |\n| --- | --- |\n| 1956 | $30.59 |\n| 1957 | $29.53 |";
    const answer = (amount) =>
      `In 1956, aid came to ${amount} billion in constant 2004 dollars.`;
    expect(await grounded(source, answer("$30.59"))).toBe(true);
    expect(await grounded(source, answer("$29.53"))).toBe(false);
  });

  test("only where the table says so", async () => {
    const source = table("Budget by agency, seen by thousands of visitors");
    expect(
      await grounded(source, "The travel budget of Roads is $210,000."),
    ).toBe(false);
  });
});

describe("an amount from the column that a claim isn't about", () => {
  const table = (head, ...rows) =>
    [head, "| --- | --- | --- |", ...rows].join("\n");
  const TREATMENTS = table(
    "| Treatment | Yearly limit | Excess |",
    "| Dental care | €300 | €45 |",
    "| Surgery | €4,000 | €250 |",
  );
  const PLANS = table(
    "| Plan | Monthly price | Joining fee |",
    "| Full | €42 | €30 |",
    "| Student | €19 | €5 |",
  );
  const DRONES = table(
    "| Model | Weight | Maximum load |",
    "| Skylark | 1.8 kg | 0.6 kg |",
    "| Condor | 7.4 kg | 3.2 kg |",
  );
  const FREEZERS = table(
    "| Type | Lowest temperature | Highest temperature |",
    "| Lab chest | -86 °C | -50 °C |",
    "| Ice box | -18 °C | -6 °C |",
  );
  const SALES = table(
    "| Region | Target | Actual |",
    "| North | $2.4 million | $2.1 million |",
    "| South | $1.8 million | $1.9 million |",
  );
  // The same on its side: a column per policy
  const ON_ITS_SIDE =
    "| | Basic | Plus |\n| --- | --- | --- |\n| Yearly limit | €300 | €850 |\n| Excess | €45 | €20 |";

  test.each([
    [
      TREATMENTS,
      "You can claim at most {} a year for surgery.",
      "€4,000",
      "€250",
    ],
    [
      TREATMENTS,
      "For dental care, you pay the first {} yourself.",
      "€45",
      "€300",
    ],
    [PLANS, "The Full plan costs {} a month.", "€42", "€30"],
    [PLANS, "You pay {} once to sign up for the Student plan.", "€5", "€19"],
    [DRONES, "The Condor weighs {}.", "7.4 kg", "3.2 kg"],
    [DRONES, "The Skylark can lift {}.", "0.6 kg", "1.8 kg"],
    [FREEZERS, "The lab chest cools down to {}.", "-86 °C", "-50 °C"],
    [SALES, "The North region aimed for {}.", "$2.4 million", "$2.1 million"],
    [
      SALES,
      "The South region ended up with {}.",
      "$1.9 million",
      "$1.8 million",
    ],
    [ON_ITS_SIDE, "The Plus policy pays up to {} a year.", "€850", "€20"],
    [ON_ITS_SIDE, "The Basic policy has an excess of {}.", "€45", "€300"],
  ])("%#: %s %s", async (source, answer, right, wrong) => {
    expect(await grounded(source, answer.replace("{}", right))).toBe(true);
    expect(await grounded(source, answer.replace("{}", wrong))).toBe(false);
  });

  test.each([
    [TREATMENTS, "You pay €45 of each dental care bill."],
    [PLANS, "The Student plan costs €19, plus the joining fee."],
    [PLANS, "The Full plan costs €42 a month, plus the joining fee."],
    [
      SALES,
      "The North region was meant to sell more, but reached $2.1 million.",
    ],
  ])("%#: a right answer that hints at both: %s %s", async (source, answer) => {
    expect(await grounded(source, answer)).toBe(true);
  });
});

describe("rows that a code, a group or a sign tells apart", () => {
  const AIR =
    "| Area | CO2 (ppm) | Humidity (%) |\n| --- | --- | --- |\n| Morning | | |\n| AHU#1 | 530 | 42 |\n| AHU #7 | 459 | 38 |\n| Outside | 353 | 45 |\n| Afternoon | | |\n| AHU#1 | 863 | 40 |\n| AHU #7 | 798 | 37 |\n| Outside | 344 | 43 |";
  const STATIONS =
    "| Station # | Depth (fm) |\n| --- | --- |\n| 4 | 16 |\n| 5 | 15 |\n| 14 | 27 |";
  const TRADE =
    "| | 2008 | 2009 |\n| --- | --- | --- |\n| Total imports | 55 | 65 |\n| Trade balance | -55 | -65 |";

  test.each([
    [AIR, "In the morning, CO2 at AHU#1 was 530 ppm.", true],
    [AIR, "In the morning, CO2 at AHU#7 was 459 ppm.", true],
    [AIR, "In the afternoon, CO2 at AHU#7 was 798 ppm.", true],
    [AIR, "In the morning, CO2 at AHU#1 was 459 ppm.", false],
    [AIR, "In the afternoon, CO2 at AHU#1 was 530 ppm.", false],
    [AIR, "In the afternoon, CO2 outside was 353 ppm.", false],
    [STATIONS, "The depth at station 4 was 16 fathoms.", true],
    [STATIONS, "The depth at station 4 was 15 fathoms.", false],
    [STATIONS, "Station 14 was 15 fathoms deep.", false],
    [TRADE, "The trade balance for 2009 is -65.", true],
    [TRADE, "The trade balance for 2009 was a deficit of 65.", true],
    [TRADE, "The trade balance for 2009 is 65.", false],
    [TRADE, "Total imports for 2009 are 65.", true],
    [TRADE, "Total imports for 2009 are -65.", false],
  ])("%#: %s %s", async (source, answer, right) => {
    expect(await grounded(source, answer)).toBe(right);
  });

  test("a longer code is another one", async () => {
    const phones =
      "| Phone | Price |\n| --- | --- |\n| Nova 8 | 300 euros |\n| Nova 8 Max | 450 euros |";
    expect(await grounded(phones, "The Nova 8 Max costs 450 euros.")).toBe(
      true,
    );
    expect(await grounded(phones, "The Nova 8 costs 300 euros.")).toBe(true);
    expect(await grounded(phones, "The Nova 8 Max costs 300 euros.")).toBe(
      false,
    );
  });

  test("an answer that counts as the table does", async () => {
    const source =
      "## Exports (US$ 000s)\n\n| Country | US | EU |\n| --- | --- | --- |\n| Aruba | 167 | 229 |\n| Haiti | 323 | 410 |";
    const say = (n) =>
      `In thousands of US dollars, exports from the EU to Aruba were ${n}.`;
    expect(await grounded(source, say(229))).toBe(true);
    expect(await grounded(source, say(410))).toBe(false);
  });
});

describe("an extra charge is no price", () => {
  const table = (extra, amount) =>
    `| Room | Room rate | ${extra} |\n| --- | --- | --- |\n| Double room | $140 | ${amount} |\n| Suite | $260 | $40 |`;

  test.each([
    ["Resort fee", "The resort fee for the double room is $25."],
    ["Linen", "Linen for the double room costs $25."],
    ["Parking per night", "Parking with the double room costs $25 a night."],
    ["Deposit", "You pay a deposit of $25 for the double room."],
  ])("%s", async (extra, right) => {
    const source = table(extra, "$25");
    expect(await grounded(source, right)).toBe(true);
    expect(await grounded(source, "The double room costs $140.")).toBe(true);
    expect(await grounded(source, "The double room costs $25.")).toBe(false);
    expect(await grounded(source, "You pay $25 for the double room.")).toBe(
      false,
    );
  });
});

describe("a table over two pages", () => {
  const head = "| Item | Basic | Plus |\n| --- | --- | --- |\n";
  const pages = (lead) => [
    `${lead}\n\n${head}| Theft | €500 | €900 |\n| Storm | €900 | €1,400 |`,
    `${head}| Fire | €3,000 | €500 |`,
  ];
  const check = async (sources, answer) =>
    (
      await checkAnswer({
        answer,
        sources: sources.map((content, i) => ({ id: `page-${i}`, content })),
        evaluate: false,
      })
    ).grounded;

  test.each([
    "The table shows the most we pay under each policy.",
    "The most we pay for theft, storm and fire under the Basic and Plus policies.",
  ])("a sentence above the first part: %s", async (lead) => {
    const say = (amount) =>
      `The limit for fire is ${amount} under the Basic policy.`;
    expect(await check(pages(lead), say("€3,000"))).toBe(true);
    expect(await check(pages(lead), say("€500"))).toBe(false);
  });
});

test("a table that counts things in thousands", async () => {
  const source =
    "Grain exports (1,000 metric tons)\n\n| Country | Grain |\n| --- | --- |\n| France | 4,300 |\n| Canada | 1,410 |";
  const say = (n) => `France exported ${n} metric tons of grain.`;
  expect(await grounded(source, say("4.3 million"))).toBe(true);
  expect(await grounded(source, say("4,300,000"))).toBe(true);
  expect(await grounded(source, say("1.41 million"))).toBe(false);
});

describe("a scale on a line of its own, below the title", () => {
  const table =
    "| Agency | 2003 | 2004 |\n| --- | --- | --- |\n| Defense | 3,900 | 4,300 |\n| Labor | 210 | 305 |";
  const say = (n) => `In 2004, Defense spent $${n} million on foreign aid.`;

  test.each([
    "# Foreign aid by agency, fiscal years 2003-2005\n\nAmounts in millions of dollars (unaudited)",
    "Table 12. Foreign aid by agency\n\nFigures in millions of US dollars (see note 1)",
    "What the agencies spent on foreign aid\nValues are in millions of dollars (rounded)",
    "What the agencies spent on foreign aid\n\nBudget authority in millions of dollars (discretionary)",
  ])("%j", async (above) => {
    expect(await grounded(`${above}\n\n${table}`, say("4,300"))).toBe(true);
    expect(await grounded(`${above}\n\n${table}`, say("305"))).toBe(false);
  });
});

test("a code column before the names of the rows", async () => {
  const source =
    "| | Description | 2002 | 2003 |\n| --- | --- | --- | --- |\n| Oilseeds 1206 | SUNFLOWER SEEDS | 85,715 | 291,965 |\n| 1205 | RAPE SEEDS | 19,665 | 25,961 |\n| 1201 | 1201 SOYBEANS | 83 | 1,076 |";
  const say = (n) =>
    `In 2002, exports of sunflower seeds were ${n} metric tons.`;
  expect(await grounded(source, say("85,715"))).toBe(true);
  expect(await grounded(source, say("19,665"))).toBe(false);
});

describe("what the documents don't say, about a table", () => {
  const HALLS =
    "# Room hire\n\n| Hours | Small hall | Large hall |\n| --- | --- | --- |\n| 2 hours | $40 | $75 |\n| 4 hours | $70 | $130 |\n| 1 day | $120 | $220 |";
  const BIKES =
    "# Touring bikes\n\n| Hire period | Price | Deposit |\n| --- | --- | --- |\n| One day | $31 | $50 |\n| Two weeks | $149 | $210 |";
  const DEPOSITS =
    "# Touring bikes\n\n| Hire period | Deposit |\n| --- | --- |\n| One day | $50 |\n| Two weeks | $210 |";
  const AID =
    "# Foreign aid by agency, in millions of dollars\n\n| Agency | 2003 | 2004 |\n| --- | --- | --- |\n| Defense | 4,100 | 4,300 |\n| Labor | 290 | 305 |";
  const TENTS =
    "# Tents\n\n| Tent | Weight | Price |\n| --- | --- | --- |\n| Lyra 2 | 2.1 kg | $240 |\n| Corvus 3 | 3.4 kg | $310 |";

  test.each([
    [BIKES, "give a price for hiring a touring bike for two weeks", false],
    [BIKES, "give a price for hiring a touring bike for three weeks", true],
    [DEPOSITS, "give a price for hiring a touring bike for two weeks", true],
    [HALLS, "say what the small hall costs for two hours", false],
    [HALLS, "say what the small hall costs for three hours", true],
    [HALLS, "say what the large hall costs for one day", false],
    [HALLS, "say what the large hall costs for one week", true],
    [HALLS, "give the deposit for the large hall for 4 hours", true],
    [AID, "say how much Defense spent on foreign aid in 2004", false],
    [AID, "say what Labor spent on foreign aid in 2003", false],
    [AID, "say how much Defense spent on foreign aid in 2009", true],
    [AID, "say what Defense spent on roads in 2004", true],
    [TENTS, "say how much the Lyra 2 weighs", false],
    [TENTS, "say how high the Lyra 2 is", true],
  ])("%j: %s", async (source, gap, right) => {
    const { grounded: passes } = await checkAnswer({
      answer: `The documents don't ${gap}.`,
      sources: [source],
      allowAbstention: true,
      evaluate: false,
    });
    expect(passes).toBe(right);
  });
});

test.each([
  "## Values in millions of dollars (net): foreign aid by agency",
  "Congress passes a budget. It has thirteen parts.\nForeign aid by agency, 2003-2004\nOutlays in millions of dollars (net)",
])("a scale beside the title: %j", async (above) => {
  const source = `${above}\n\n| | 2003 | 2004 |\n| --- | --- | --- |\n| Defense | 3,900 | 4,300 |\n| Labor | 210 | 305 |`;
  const say = (n) => `Foreign aid by Labor was $${n} million in 2004.`;
  expect(await grounded(source, say("305"))).toBe(true);
  expect(await grounded(source, say("4,300"))).toBe(false);
});

describe("rows named by a date and a time", () => {
  test.each([
    [
      "in two columns",
      "| Date | Time | Temperature (°C) |\n| --- | --- | --- |\n| 8/14/2003 | 0830 | 12.4 |\n| 8/14/2003 | 1415 | 15.1 |\n| 8/15/2003 | 0830 | 11.8 |",
    ],
    [
      "with the date written once",
      "| Date | Time | Temperature (°C) |\n| --- | --- | --- |\n| 14 Aug 2003 | 8:30 | 12.4 |\n| | 14:15 | 15.1 |\n| 15 Aug 2003 | 8:30 | 11.8 |",
    ],
    [
      "in one column",
      "| Sample | Temperature (°C) |\n| --- | --- |\n| 2003-08-14 08:30 | 12.4 |\n| 2003-08-14 14:15 | 15.1 |\n| 2003-08-15 08:30 | 11.8 |",
    ],
    [
      "under each date",
      "| Time | Temperature (°C) | pH |\n| --- | --- | --- |\n| Aug 14 | | |\n| 8:30 am | 12.4 | 6.9 |\n| 2:15 pm | 15.1 | 7.2 |\n| Aug 15 | | |\n| 8:30 am | 11.8 | 6.7 |",
    ],
  ])("%s", async (_, source) => {
    const say = (when, n) => `The temperature ${when} was ${n} °C.`;
    const morning = "on August 14 at 8:30 am";
    expect(await grounded(source, say(morning, 12.4))).toBe(true);
    expect(await grounded(source, say("at 1415 on August 14", 15.1))).toBe(
      true,
    );
    expect(await grounded(source, say(morning, 15.1))).toBe(false);
    expect(await grounded(source, say(morning, 11.8))).toBe(false);
  });
});

describe("years that are each split into two columns", () => {
  const rows =
    "| --- | --- | --- | --- | --- |\nBELOW| Japan | 512 | 31 | 498 | 44 |\n| Canada | 120 | 410 | 133 | 455 |";
  test.each([
    [
      "| Country | 2003 | | 2004 | |",
      "| | Imports | Exports | Imports | Exports |\n",
    ],
    [
      "| | 2003 | 2003 | 2004 | 2004 |",
      "| Country | Imports | Exports | Imports | Exports |\n",
    ],
    ["| | 2003: imports | 2003: exports | 2004: imports | 2004: exports |", ""],
  ])("%s", async (head, below) => {
    const source = `${head}\n${rows.replace("BELOW", below)}`;
    const say = (n) => `Japan's exports in 2003 were ${n}.`;
    expect(await grounded(source, say(31))).toBe(true);
    for (const other of [512, 498, 44, 410]) {
      expect(await grounded(source, say(other))).toBe(false);
    }
  });
});

describe("what the documents don't say, about places in a table", () => {
  const HALLS =
    "# Room hire\n\n| Venue | Half day | Full day |\n| --- | --- | --- |\n| Library hall | $60 | $110 |\n| Town hall | $120 | $200 |";
  const POOLS =
    "# Swimming pools\n\n| Pool | Length | Lanes |\n| --- | --- | --- |\n| Elm Street | 25 m | 6 |\n| Riverside | 50 m | 8 |";
  test.each([
    [HALLS, "give a price for booking half a day in the library hall", false],
    [HALLS, "say what it costs to rent the town hall for a full day", false],
    [HALLS, "give the half-day rate for the library hall", false],
    [HALLS, "give a price for cleaning the library hall", true],
    [HALLS, "give the monthly rate for the library hall", true],
    [HALLS, "say how many people the library hall holds", true],
    [POOLS, "say how long the pool at Elm Street is", false],
    [POOLS, "say how deep the pool at Elm Street is", true],
  ])("%j: %s", async (source, gap, right) => {
    const { grounded: passes } = await checkAnswer({
      answer: `The documents don't ${gap}.`,
      sources: [source],
      allowAbstention: true,
      evaluate: false,
    });
    expect(passes).toBe(right);
  });
});

describe("two numbers with a hyphen, each in its own sentence", () => {
  const DESKS =
    "Reception answers on 020-7946-0318. The night desk has its own number, 020-7946-0355.";
  const ORDERS =
    "Order 4471-A went out on Monday. It contains a desk. Order 4471-B contains a lamp.";
  const POLICIES =
    "Policy AB-1001 covers theft. Policy AB-1002 covers fire. All policies cover storms.";
  const TABLE =
    "| Desk | Phone |\n| --- | --- |\n| Sales | 020-7946-0001 |\n| Repairs | 020-7946-0002 |";
  const HEADINGS =
    "# Sales\n\nPhone: 020-7946-0001\n\n# Repairs\n\nPhone: 020-7946-0002\n\nOpen on Saturdays.";
  test.each([
    [DESKS, "Reception's number is 020-7946-0318.", true],
    [DESKS, "Reception's number is 020-7946-0355.", false],
    [DESKS, "Call the night desk on 020-7946-0318.", false],
    [ORDERS, "Order 4471-A contains a desk.", true],
    [ORDERS, "Order 4471-A contains a lamp.", false],
    [ORDERS, "The lamp is in order 4471-A.", false],
    [POLICIES, "Policy AB-1001 covers storms.", true],
    [POLICIES, "Policy AB-1001 covers fire.", false],
    [TABLE, "The number for repairs is 020-7946-0002.", true],
    [TABLE, "The number for repairs is 020-7946-0001.", false],
    [HEADINGS, "The phone number for repairs is 020-7946-0002.", true],
  ])("%j %s", async (source, answer, right) => {
    expect(await grounded(source, answer)).toBe(right);
  });
});

describe("how many people something is for, without the word", () => {
  const TENT = "The Lyra tent weighs 2.4 kg and sleeps two.";
  test.each([
    [TENT, "how many people the Lyra tent sleeps", false],
    [TENT, "how many poles the Lyra tent has", true],
    [
      "The van seats 9 and costs 80 euros a day.",
      "how many people the van seats",
      false,
    ],
    ["The boat carries two kayaks.", "how many people the boat carries", true],
    [
      "The Lyra is light, but the Corvus tent sleeps three.",
      "how many people the Lyra tent sleeps",
      true,
    ],
  ])("%j %s", async (source, gap, right) => {
    const { grounded: passes } = await checkAnswer({
      answer: `The documents don't mention ${gap}.`,
      sources: [source],
      allowAbstention: true,
      evaluate: false,
    });
    expect(passes).toBe(right);
  });
});

describe("tables that only their titles tell apart", () => {
  const FRUIT =
    "## Norway: all apples\n\n| | 2004 | 2005 |\n| --- | --- | --- |\n| Harvest | 410 | 455 |\n| Dom. Use | 350 | 362 |\n\n" +
    "## Norway: cider apples\n\n| | 2004 | 2005 |\n| --- | --- | --- |\n| Harvest | 38 | 41 |\n| Dom. Use | 22 | 27 |";
  const ROOMS =
    "## Readings in the morning\n\n| | temperature | humidity |\n| --- | --- | --- |\n| Room 1 | 20.1 | 41 |\n| Room 2 | 21.4 | 44 |\n\n" +
    "## Readings in the afternoon\n\n| | temperature | humidity |\n| --- | --- | --- |\n| Room 1 | 21.4 | 47 |\n| Room 2 | 23.8 | 49 |";
  test.each([
    [FRUIT, "The harvest of cider apples in Norway was 41 in 2005.", true],
    [FRUIT, "The harvest of cider apples in Norway was 455 in 2005.", false],
    [FRUIT, "For all apples in Norway, Dom. Use in 2004 was 350.", true],
    [FRUIT, "For all apples in Norway, Dom. Use in 2004 was 22.", false],
    [ROOMS, "In the afternoon, the temperature in Room 2 was 23.8 °C.", true],
    [ROOMS, "In the afternoon, the temperature in Room 2 was 21.4 °C.", false],
    [ROOMS, "In the morning, the temperature in Room 2 was 21.4 °C.", true],
  ])("%j %s", async (source, answer, right) => {
    expect(await grounded(source, answer)).toBe(right);
  });
});

describe("a day in the title, with years as columns", () => {
  const FUND =
    "## Harbour Fund: position on March 31\n\nDollars in millions\n\n| | 2003 | 2002 |\n| --- | --- | --- |\n| Total assets | 512 | 498 |\n| Total debts | 61 | 74 |";
  test.each([
    ["On March 31, 2003, the fund had total assets of $512 million.", true],
    ["On March 31, 2003, the fund had total assets of $498 million.", false],
    ["On March 31, 2002, the fund had total debts of $74 million.", true],
    ["On March 31, 2002, the fund had total debts of $61 million.", false],
  ])("%s", async (answer, right) => {
    expect(await grounded(FUND, answer)).toBe(right);
  });
});

describe("ranges, signs, units of a sample and numbers in a title", () => {
  const DEPTHS =
    "| Haul | Depth (metres) | Catch (kg) |\n| --- | --- | --- |\n| 1 | 27-28 | 14 |\n| 2 | 31-35 | 9 |";
  const STOCKS =
    "| | change in 2008 | change in 2009 |\n| --- | --- | --- |\n| Trade balance | -55 | -71 |\n| Other imports | -65 | -40 |";
  const RIVER =
    "## Elm River 2.5 kilometers above mouth\n\n| Date | Time | Calcium, mg/L | Sulfate, mg/L |\n| --- | --- | --- | --- |\n| 6/8/2004 | 1530 | 12.4 | 11.8 |\n| 7/13/2004 | 1500 | 11.8 | 9.6 |";
  test.each([
    [DEPTHS, "Haul 1 was made at a depth of 27-28 metres.", true],
    [DEPTHS, "Haul 1 was made at a depth of 31-35 metres.", false],
    [STOCKS, "The trade balance changed by -71 in 2009.", true],
    [STOCKS, "The trade balance changed by -55 in 2009.", false],
    [
      RIVER,
      "On June 8, 2004 at 15:30, Elm River 2.5 kilometers above mouth had 12.4 mg/L of calcium.",
      true,
    ],
    [
      RIVER,
      "On June 8, 2004 at 15:30, Elm River 2.5 kilometers above mouth had 12.4 milligrams per liter of calcium.",
      true,
    ],
    [
      RIVER,
      "On June 8, 2004 at 15:30, Elm River 2.5 kilometers above mouth had 11.8 mg/L of calcium.",
      false,
    ],
  ])("%j %s", async (source, answer, right) => {
    expect(await grounded(source, answer)).toBe(right);
  });
});

describe("a unit written against its number, or in the header", () => {
  const units = ["kg", "m", "cm", "ml", "GB", "W"];
  const prose = (a, b) =>
    `The North kit is rated ${a}. The South kit is rated ${b}.`;
  const table = (a, b) =>
    `| Kit | Rating |\n| --- | --- |\n| North | ${a} |\n| South | ${b} |`;
  test.each(
    units.flatMap((unit) =>
      [prose, table].flatMap((source) =>
        [" ", ""].flatMap((there) =>
          [" ", ""].map((here) => [
            source(`14${there}${unit}`, `9${there}${unit}`),
            `${here}${unit}`,
          ]),
        ),
      ),
    ),
  )("%j, answered with %j", async (source, unit) => {
    expect(await grounded(source, `The North kit is rated 14${unit}.`)).toBe(
      true,
    );
    expect(await grounded(source, `The North kit is rated 9${unit}.`)).toBe(
      false,
    );
  });

  test.each(["metres", "kilometers", "litres", "grams", "volts", "hectares"])(
    "a column in %s",
    async (unit) => {
      const source = `| Site | Reach (${unit}) | Width (${unit}) |\n| --- | --- | --- |\n| North | 14 | 30 |\n| South | 9 | 22 |`;
      const say = (n) => `The reach at the North site is ${n} ${unit}.`;
      expect(await grounded(source, say(14))).toBe(true);
      expect(await grounded(source, say(9))).toBe(false);
      expect(await grounded(source, say(30))).toBe(false);
    },
  );
});

describe("things named after one of something", () => {
  const source = (one, two) =>
    ["Oak", "Elm"].map((name, i) => ({
      id: name,
      content: `# ${name} centre\n\nA ${one} costs ${i ? 9 : 3} euros.\n\nA ${two} costs ${i ? 3 : 9} euros.`,
    }));
  test.each([
    ["one-hour lesson", "two-hour lesson"],
    ["one-hour ticket", "day ticket"],
    ["one-bedroom flat", "two-bedroom flat"],
    ["one-day course", "five-day course"],
    ["1-year warranty", "2-year warranty"],
  ])("%s and %s", async (one, two) => {
    const passes = async (thing, n) =>
      (
        await checkAnswer({
          answer: `At the Oak centre, a ${thing} costs ${n} euros.`,
          sources: source(one, two),
          evaluate: false,
        })
      ).grounded;
    expect(await passes(one, 3)).toBe(true);
    expect(await passes(one, 9)).toBe(false);
    expect(await passes(two, 9)).toBe(true);
    expect(await passes(two, 3)).toBe(false);
  });
});

describe("the same table in two files, cut into parts", () => {
  const ROWS = [
    ["Theft", 500, 900],
    ["Fire", 700, 1200],
    ["Storm", 300, 650],
    ["Flood", 400, 820],
  ];
  const table = (rows, at) =>
    `| Cover | Limit (euros) |\n| --- | --- |\n${rows
      .map((r) => `| ${r[0]} | ${r[at]} |`)
      .join("\n")}`;
  const sources = ["Standard", "Premium"].flatMap((name, i) => [
    `## ${name} policy\n\n${table(ROWS.slice(0, 2), i + 1)}`,
    table(ROWS.slice(2), i + 1),
  ]);
  test.each(ROWS)("%s", async (cover, standard, premium) => {
    for (const [name, n] of [
      ["Standard", standard],
      ["Premium", premium],
    ]) {
      const { grounded: passes } = await checkAnswer({
        answer: `Under the ${name} policy, the limit for ${cover.toLowerCase()} is ${n} euros.`,
        sources: sources.map((content, i) => ({ id: `f${i}`, content })),
        evaluate: false,
      });
      expect(passes).toBe(true);
    }
  });
});

describe("things named by two capital letters under a plain heading", () => {
  test.each([
    ["AC", "DC"],
    ["IT", "HR"],
    ["US", "UK"],
  ])("%s and %s", async (a, b) => {
    const page = (name, x, y) =>
      `${name}\n\n${a} is limited to ${x}kW. ${b} is limited to ${y}kW.`;
    const sources = `${page("NORTH SITE", 22, 11)}\n\n${page("SOUTH SITE", 11, 22)}`;
    const say = (n) => `At the North site, ${a} is limited to ${n}kW.`;
    expect(await grounded(sources, say(22))).toBe(true);
    expect(await grounded(sources, say(11))).toBe(false);
  });
});

describe("the same table in two files, with a code in the title", () => {
  test.each([
    ["Schedule 3566-7567", "Schedule 2534-5277", "4247-8639", "1545-5189"],
    ["Order KX-204", "Order KX-318", "KP-12", "KP-13"],
    ["Permit No. E-1", "Permit No. E-2", "S-3", "S-4"],
    ["Policy no. 77-A", "Policy no. 77-B", "10-A", "10-B"],
    ["Contract NO. GS-07F-1001", "Contract NO. GS-07F-1002", "MW-1", "MW-2"],
  ])("%s", async (one, two, first, second) => {
    const kind = one.split(" ")[0];
    const table = (title, a, b) =>
      `${title}\n\n| ${kind} item | Service | Amount |\n| --- | --- | --- |\n| ${first} | Travel expenses | ${a} |\n| ${second} | Office supplies | ${b} |`;
    const sources = [
      table(one, "1,240", "3,415"),
      table(two, "1,506", "4,120"),
    ];
    const passes = async (title, amount) =>
      (
        await checkAnswer({
          answer: `Under ${title}, office supplies is $${amount}.`,
          sources: sources.map((content, i) => ({ id: `f${i}`, content })),
          evaluate: false,
        })
      ).grounded;
    expect(await passes(one, "3,415")).toBe(true);
    expect(await passes(two, "4,120")).toBe(true);
    expect(await passes(one, "1,240")).toBe(false);
  });
});

describe("columns whose names have a number in them", () => {
  const YEARS =
    "| | 1999 Old | 1999 New | 2000 Old | 2000 New |\n| --- | --- | --- | --- | --- |\n| Harvest | 238 | 226 | 262 | 249 |\n| Exports | 100 | 77 | 104 | 90 |";
  const sales = (last) =>
    `| | Weekly exports | Outstanding sales | ${last} |\n| --- | --- | --- | --- |\n| Winter wheat | 104.6 | 1530.2 | 3400.5 |\n| Soft wheat | 88.1 | 760.3 | 1200.8 |`;
  test.each([
    [YEARS, "The new figure for exports in 1999 is 77.", true],
    [YEARS, "The new figure for exports in 1999 is 100.", false],
    [YEARS, "The new figure for exports in 1999 is 90.", false],
    ...[
      "Total million bushels",
      "Total exports (1000 metric tons)",
      "Value ($000)",
    ].flatMap((last) => [
      [sales(last), "Outstanding sales of winter wheat were 1530.2.", true],
      [sales(last), "Outstanding sales of winter wheat were 104.6.", false],
    ]),
    [
      sales("Total million bushels"),
      "The total for soft wheat was 1200.8 million bushels.",
      true,
    ],
    [
      "| Alpha fund | 5 million euros |\n| --- | --- |\n| Beta fund | 7 million euros |",
      "The Alpha fund has 7 million euros.",
      false,
    ],
  ])("%j %s", async (source, answer, right) => {
    expect(await grounded(source, answer)).toBe(right);
  });
});

describe("the Free plan, and headings that are ordinary words", () => {
  const SOURCES = {
    table:
      "| | Free | Pro |\n| --- | --- | --- |\n| Storage | 5 GB | 50 GB |\n| Projects | 3 | 20 |",
    rows: "| Plan | Storage | Projects |\n| --- | --- | --- |\n| Free | 5 GB | 3 |\n| Pro | 50 GB | 20 |",
    headings:
      "## Free\n\nYou get 5 GB of storage and 3 projects.\n\n## Pro\n\nYou get 50 GB of storage and 20 projects.",
    prose:
      "The Free plan includes 5 GB of storage. The Pro plan includes 50 GB of storage.",
    list: "- Free: 5 GB of storage\n- Pro: 50 GB of storage",
  };
  test.each(Object.entries(SOURCES))("%s", async (_, source) => {
    for (const say of [
      (n) => `The Free plan includes ${n} GB of storage.`,
      (n) => `With the free plan, you get ${n} GB of storage.`,
    ]) {
      expect(await grounded(source, say(5))).toBe(true);
      expect(await grounded(source, say(50))).toBe(false);
    }
  });

  test.each(["PLUS", "PLUS PLAN", "Plus", "# Plus", "MAX"])(
    "%s",
    async (heading) => {
      const page = (name, music, video) =>
        `${name}\n\nYou get ${music} GB of music data each month.\nYou get ${video} GB of video data each month.`;
      const source = `${page("LIGHT", 10, 30)}\n\n${page(heading, 30, 10)}`;
      const name = /max/i.test(heading) ? "Max" : "Plus";
      const say = (n) =>
        `The ${name} plan gives you ${n} GB of music data per month.`;
      expect(await grounded(source, say(30))).toBe(true);
      expect(await grounded(source, say(10))).toBe(false);
    },
  );
});

describe("a code after 'Case No.' in a title in capitals", () => {
  test.each([
    ["XB12-501", "XB12-502", "XC12-744"],
    ["AB-501", "AB-502", "CD-744"],
    ["RF-300-1", "RF-300-2", "RR-272-10"],
  ])("%s", async (one, two, row) => {
    const table = (code, amount) =>
      `Appendix - Grant Case No. ${code}\n\n| Case No. | Firm | Volume | Grant |\n| --- | --- | --- | --- |\n| ${row} | HARBOR FOODS | 41,300 | ${amount} |`;
    const say = (code) => `HARBOR FOODS gets $5,200.00 in case ${code}.`;
    const source = `${table(one, "$5,200.00")}\n\n${table(two, "$4,790.00")}`;
    expect(await grounded(table(one, "$5,200.00"), say(one))).toBe(true);
    expect(await grounded(source, say(one))).toBe(true);
    expect(await grounded(source, say(two))).toBe(false);
  });
});

describe("a day and a time in one cell, with the month in the title", () => {
  const table = (title, separator, time = (t) => t) =>
    `## ${title}\n\n| | latitude | pressure |\n| --- | --- | --- |\n| 14${separator}${time("0600")} | 21.4 | 1004 |\n| 14${separator}${time("1200")} | 22.0 | 1001 |\n| 15${separator}${time("1200")} | 23.5 | 988 |`;
  const say = (n) =>
    `At 1200 UTC on 14 June, the pressure of the storm was ${n} mb.`;

  test.each([
    ["14 / 1200", table("Track of the storm, June 2011", " / ")],
    ["14/1200", table("Track of the storm, June 2011", "/")],
    [
      "14/12:00",
      table("Storm, June 2011", "/", (t) => `${t.slice(0, 2)}:${t.slice(2)}`),
    ],
    ["two months", table("Storm, 28 May to 15 June 2011", " / ")],
    ["no month", table("Track of the storm", " / ")],
  ])("%s", async (_, source) => {
    expect(await grounded(source, say(1001))).toBe(true);
    expect(await grounded(source, say(1004))).toBe(false);
    expect(await grounded(source, say(988))).toBe(false);
  });
});

describe("readings under the name of a place", () => {
  const HEAD =
    "| Date Time | Alkalinity | Calcium | Dissolved Solids |\n| --- | --- | --- | --- |";
  const table = (one, two) =>
    `${HEAD}\n| ${one} |  |  |  |\n| 6/9/2004 1430 | 12 | 6.6 | 43 |\n| 7/14/2004 1200 | 14 | 7.1 | 39 |\n| ${two} |  |  |  |\n| 6/9/2004 1420 | 19 | 9.0 | 41 |`;
  const say = (what, n, place) =>
    `The ${what} in ${place} was ${n} mg/L at 14:30 on June 9, 2004.`;

  test.each([
    ["Moss Lake", "Moss Lake", "Fern Creek"],
    ["Moss Lake", "Moss Lake (site 3)", "Fern Creek (site 4)"],
    ["Upper Moss Lake", "Upper.Moss.Lake.(site.3)", "Fern.Creek.(site.4)"],
    [
      "Moss River 2.5 kilometers above mouth",
      "Moss River 2.5 kilometers above mouth (site 3)",
      "Moss River above Fern Creek (site 4)",
    ],
  ])("%s as %s", async (place, one, two) => {
    const source = table(one, two);
    expect(await grounded(source, say("alkalinity", 12, place))).toBe(true);
    expect(await grounded(source, say("dissolved solids", 43, place))).toBe(
      true,
    );
    expect(await grounded(source, say("alkalinity", 43, place))).toBe(false);
    expect(await grounded(source, say("alkalinity", 14, place))).toBe(false);
    expect(await grounded(source, say("calcium", 12, place))).toBe(false);
    expect(await grounded(source, say("dissolved solids", 39, place))).toBe(
      false,
    );
  });
});

describe("a company's name with two abbreviations", () => {
  test.each(["REEF TOOLS PTY. LTD.", "Reef Tools Co. Inc.", "Reef & Co. KG"])(
    "%s",
    async (name) => {
      const table = (code, amount) =>
        `## Grant Case No. ${code}\n\n| | grant |\n| --- | --- |\n| ${name} | ${amount} |\n| OAK DAIRY INC. | $990.00 |`;
      const source = `${table("XB12-501", "$5,200.00")}\n\n${table("XB12-502", "$710.00")}`;
      const say = (amount) =>
        `In grant case XB12-502, the grant for ${name} is ${amount}.`;
      expect(await grounded(source, say("$710.00"))).toBe(true);
      expect(await grounded(source, say("$5,200.00"))).toBe(false);
    },
  );
});

describe("columns named by a full date", () => {
  const table = (one, two, over = "Dollars in Millions") =>
    `# Reef Fund Balance Sheet\n\n| ${over} | ${one} | ${two} |\n| --- | --- | --- |\n| Cash | $4,029 | $806 |\n| Total Assets | 33,572 | 32,107 |`;

  test.each([
    ["March 31, 2003", "March 31, 2002"],
    ["(Unaudited) March 31 2003", "(Unaudited) March 31 2002"],
    ["31 March 2003", "31 March 2002"],
    ["3/31/2003", "3/31/2002"],
    ["March 31, 2003", "December 31, 2002"],
  ])("%s and %s", async (one, two) => {
    const source = table(one, two);
    const say = (what, n) =>
      `On March 31, 2003, the Reef Fund had ${what} of $${n} million.`;
    expect(await grounded(source, say("cash", "4,029"))).toBe(true);
    expect(await grounded(source, say("total assets", "33,572"))).toBe(true);
    expect(await grounded(source, say("cash", "806"))).toBe(false);
    expect(await grounded(source, say("total assets", "32,107"))).toBe(false);
    expect(await grounded(source, say("cash", "33,572"))).toBe(false);
  });

  test("without a scale, by the day alone, and beside a sentence", async () => {
    const source = `${table("March 31, 2003", "June 30, 2003", "Item")}\n\nOn March 31, 2003, the Reef Fund insured 1,240 banks.`;
    for (const [answer, right] of [
      ["Total assets were $32,107 on June 30.", true],
      ["Total assets were $33,572 on June 30.", false],
      ["Total assets were $33,572 on March 31, 2003.", true],
      ["Total assets were $33,572 on April 30, 2003.", false],
      ["On March 31, 2003, the Reef Fund insured 1,240 banks.", true],
      ["On June 30, 2003, the Reef Fund insured 1,240 banks.", false],
    ]) {
      expect([answer, await grounded(source, answer)]).toEqual([answer, right]);
    }
  });
});

test("another row's amount, with a word that only a paragraph has", async () => {
  const source =
    "Table 4. Export Data, Metric Tons\n\n| | Description | 2002 | 2003 |\n| --- | --- | --- | --- |\n| 1507 | SOYBEAN OIL | 3,337 | 791 |\n| 1108 | CORN STARCH | 1,174 | 3,743 |\n\n# Outlook\n\nPeru exported soybean oil and sunflower oil in 2002.";
  const say = (n) => `Peru exported ${n} metric tons of soybean oil in 2002.`;
  expect(await grounded(source, say("3,337"))).toBe(true);
  expect(await grounded(source, say("1,174"))).toBe(false);
});

describe("the day of an amount in a sentence", () => {
  const SOURCE =
    "On March 31, 2003, the Reef Fund insured 1,240 banks. The Reef Fund met on June 30, 2003.";
  test.each([
    ["On March 31, 2003, the Reef Fund insured 1,240 banks.", true],
    ["The Reef Fund insured 1,240 banks on 31 March 2003.", true],
    ["On June 30, 2003, the Reef Fund insured 1,240 banks.", false],
    ["The Reef Fund insured 1,240 banks on 30 June 2003.", false],
  ])("%s %s", async (answer, right) => {
    expect(await grounded(SOURCE, answer)).toBe(right);
  });
});

describe("rows and columns with names alike", () => {
  test("several readings for one unit, and none of another", async () => {
    const source =
      "Table 1 Air readings\n\n| Area | CO2 (ppm) | Humidity (%) |\n| --- | --- | --- |\n| Morning |  |  |\n| AHU#1 | 530 | 42.8 |\n| AHU#2 | 459 | 41.2 |\n| AHU#2 | 496 | 41.5 |\n| AHU #7 | 656 | 40.3 |";
    const say = (n) =>
      `The first morning reading of humidity at AHU#2 was ${n}%.`;
    expect(await grounded(source, say("41.2"))).toBe(true);
    expect(await grounded(source, say("42.8"))).toBe(false);
  });

  test("a table that goes on under another heading", async () => {
    const part = (heading, rows) =>
      `# ${heading}\n\nTable 4. Export Data, Metric Tons\n\n| | Description | 2002 | 2003 |\n| --- | --- | --- | --- |\n${rows}`;
    const source = `${part("Outlook", "| 1206 | SUNFLOWER SEEDS | 85,715 | 291,965 |\n| 1205 | RAPE SEEDS | 19,665 | 25,961 |")}\n\nPeru exported corn in 2002.\n\n${part("Oils and corn", "| 1108 | CORN STARCH | 1,174 | 3,743 |\n| 1005 | CORN (MAIZE) | 1,687 | 12,587 |")}`;
    const say = (n) =>
      `Peru exported ${n} metric tons of corn (maize) in 2002.`;
    expect(await grounded(source, say("1,687"))).toBe(true);
    expect(await grounded(source, say("85,715"))).toBe(false);
  });

  test("numbers under 'Market Year Begin' are no years", async () => {
    const source =
      "# Pork Table\n\n| Meat | 2007 Market Year Begin: Jan 2007 | 2008 Market Year Begin: Jan 2008 |\n| --- | --- | --- |\n| Production | 635 | 603 |\n| Production Change | 0 | 4 |\n| Total Imports | 11 | 55 |";
    for (const [answer, right] of [
      ["In the pork table, production was 635 in 2007.", true],
      ["In the pork table, production was 603 in 2007.", false],
      ["In the pork table, total imports were 55 in 2008.", true],
      ["In the pork table, total imports were 11 in 2008.", false],
    ]) {
      expect([answer, await grounded(source, answer)]).toEqual([answer, right]);
    }
  });
});

describe("columns named by plain numbers or times", () => {
  const table = (over, cell = (n) => n, title = "Mean track error in km") =>
    `## Errors of the models\n\n${title}\n\n| Model | ${over.join(" | ")} |\n| --- | --- | --- | --- |\n| AXON | ${[27, 52, 88].map(cell).join(" | ")} |\n| BRIO | ${[31, 60, 97].map(cell).join(" | ")} |`;

  test.each([
    ["12, 24, 36", table([12, 24, 36])],
    ["with cases", table([12, 24, 36], (n) => `${n} (10)`)],
    [
      "hours in the title",
      table([12, 24, 36], (n) => n, "Error by forecast period in hours"),
    ],
    ["12 h, 24 h, 36 h", table(["12 h", "24 h", "36 h"])],
  ])("%s", async (_, source) => {
    for (const say of [
      (n) => `The error of AXON was ${n} km at 24 hours.`,
      (n) => `AXON's 24-hour error was ${n} km.`,
    ]) {
      expect(await grounded(source, say(52))).toBe(true);
      expect(await grounded(source, say(88))).toBe(false);
      expect(await grounded(source, say(60))).toBe(false);
    }
  });

  test("prices by the length of a contract", async () => {
    const source =
      "| Plan | 12 months | 24 months |\n| --- | --- | --- |\n| Basic | €20 | €15 |\n| Plus | €30 | €24 |\n\nStudents who sign for 24 months pay €20 for Basic with a phone.";
    for (const [answer, right] of [
      ["With a 24-month contract, Plus costs €24.", true],
      ["Plus costs €24 for 12 months.", false],
      ["Students who sign for 24 months pay €20 for Basic with a phone.", true],
    ]) {
      expect([answer, await grounded(source, answer)]).toEqual([answer, right]);
    }
  });

  test("a first row of amounts is no header", async () => {
    const source =
      "| Bolts | 5 | 3 | 8 |\n| --- | --- | --- | --- |\n| Nuts | 2 | 4 | 6 |\n| Pins | 1 | 9 | 7 |";
    expect(await grounded(source, "Bolts have 5, 3 and 8.")).toBe(true);
  });
});

test("a table's own title counts more than the page heading", async () => {
  const table = (title, one, two) =>
    `# Sheep\n## Supply Tables\n\n**Supply Table Country Ruritania Commodity ${title}**\n\n| | 2009 | 2010 |\n| --- | --- | --- |\n| Total Imports | ${one} | ${two} |\n| Other Exports | 41 | 57 |`;
  const source = `${table("Animal Numbers, Sheep (1000 HEAD)", 418, 430)}\n\n${table("Meat, Lamb and Mutton (1000 MT CWE)", 337, 351)}`;
  const say = (what, n) =>
    `For ${what} in Ruritania, imports in 2009 were ${n}.`;
  expect(await grounded(source, say("sheep", 418))).toBe(true);
  expect(await grounded(source, say("sheep", 337))).toBe(false);
  expect(await grounded(source, say("lamb and mutton", 337))).toBe(true);
  expect(await grounded(source, say("lamb and mutton", 418))).toBe(false);
});

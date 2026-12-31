"use strict";

/**
 * The right amount next to the wrong thing, in the layouts and sentence
 * shapes that a check on new documents found missing: each source with an
 * answer it supports and one that borrows a neighbour's amount.
 */

const { checkAnswer } = require("../../../src/grounding/check-answer");

const grounded = async (answer, sources, question) =>
  (
    await checkAnswer({
      answer,
      sources: [sources].flat(),
      question,
      allowAbstention: true,
      allowFraming: true,
    })
  ).grounded;

const AMOUNTS = [
  [
    "bold labels, one per line",
    "**Penoril**\n\n**Loading dose:** 900 mg  \n**Maintenance dose:** 450 mg",
    "The maintenance dose of Penoril is 450 mg.",
    "The maintenance dose of Penoril is 900 mg.",
  ],
  [
    "questions and answers",
    "Q: What is the deposit for the canoe?\nA: €50.\n\nQ: What is the deposit for the kayak?\nA: €80.",
    "The deposit for the canoe is €50.",
    "The deposit for the canoe is €80.",
  ],
  [
    "questions as headings",
    "## What is the deposit for the canoe?\n\n€50.\n\n## What is the deposit for the kayak?\n\n€80.",
    "The deposit for the kayak is €80.",
    "The deposit for the kayak is €50.",
  ],
  [
    "a product and its larger version",
    ["Nova 8\n\n* Memory: 256 GB", "Nova 8 Max\n\n* Memory: 512 GB"],
    "The memory of the Nova 8 Max is 512 GB.",
    "The memory of the Nova 8 is 512 GB.",
  ],
  [
    "years in one sentence",
    "The revenue was 41 million euros in 2021, whereas in 2022 it was 47 million euros and in 2023 58 million euros.",
    "Revenue came to 58 million euros in 2023.",
    "Revenue came to 47 million euros in 2023.",
  ],
  [
    "down from another year",
    "In 2023 the city recorded 412 fires, down from 455 in 2022.",
    "There were 412 fires in 2023.",
    "There were 455 fires in 2023.",
  ],
  [
    "both years swapped",
    "In 2023 the city recorded 412 fires, down from 455 in 2022.",
    "Fires fell from 455 in 2022 to 412 in 2023.",
    "Fires rose from 412 in 2022 to 455 in 2023.",
  ],
  [
    "opening hours",
    "The Harbour branch opens at 10:00 and closes at 19:00. The Mill branch opens at 09:00 and closes at 17:00.",
    "The Harbour branch is open from 10:00 to 19:00.",
    "The Harbour branch closes at 17:00.",
  ],
  [
    "JSON",
    '[{"name":"Bronze","joining_fee":"$30","guest_fee":"$8"},{"name":"Silver","joining_fee":"$25","guest_fee":"$5"}]',
    "The joining fee for Silver is $25.",
    "The joining fee for Silver is $30.",
  ],
  [
    "an HTML table",
    "<table><tr><th>Plan</th><th>Joining fee</th></tr><tr><td>Bronze</td><td>$30</td></tr><tr><td>Silver</td><td>$25</td></tr></table>",
    "The joining fee for Bronze is $30.",
    "The joining fee for Bronze is $25.",
  ],
  [
    "HTML entities in a name",
    "<h2>Opening hours</h2><p>Shop: <b>09:00</b> to 18:00</p><p>Caf&eacute;: <b>10:30</b> to 16&#58;00</p>",
    "The café closes at 16:00.",
    "The café opens at 09:00.",
  ],
  [
    "a table under a caption",
    "Table 1: Bronze\n\n| Joining fee | Guest fee |\n| --- | --- |\n| $30 | $8 |\n\nTable 2: Silver\n\n| Joining fee | Guest fee |\n| --- | --- |\n| $25 | $5 |",
    "The guest fee for Silver is $5.",
    "The guest fee for Silver is $8.",
  ],
  [
    "tables with their captions below",
    "| Item | Fee |\n| --- | --- |\n| Pallet | $30 |\n\nTable 1: Cargo\n\n| Item | Fee |\n| --- | --- |\n| Pallet | $25 |\n\nTable 2: Post",
    "The pallet fee for Cargo is $30.",
    "The pallet fee for Cargo is $25.",
  ],
  [
    "captions below, then a caption above",
    "| Item | Fee |\n| --- | --- |\n| Pallet | $30 |\n\nTable 1: Cargo\n\nTable 2: Air\n\n| Item | Fee |\n| --- | --- |\n| Pallet | $90 |",
    "The pallet fee for Air is $90.",
    "The pallet fee for Cargo is $90.",
  ],
  [
    "JSON with codes as names",
    '{"RX-7":{"shelfLife":"90 days"},"KL-210":{"shelfLife":"400 days"}}',
    "The RX-7's shelf life is 90 days.",
    "The RX-7's shelf life is 400 days.",
  ],
  [
    "a version of a version",
    "The Orbit 5 weighs 180 g. The Orbit 5 Pro weighs 200 g. The Orbit 5 Pro Max weighs 240 g.",
    "The Orbit 5 Pro weighs 200 g.",
    "The Orbit 5 Pro weighs 240 g.",
  ],
  [
    "a sentence that presents the next thing",
    "First is the Dunmore ferry. Its last departure is at 21:30. Next is the Holm ferry. Its last departure is at 19:45.",
    "The last departure of the Holm ferry is at 19:45.",
    "The last departure of the Holm ferry is at 21:30.",
  ],
  [
    "sentences that turn to the next thing",
    "Let us look at the Parking permit. The permit fee is $35.\n\nTurning to the Building permit, the permit fee is $240. Its late fee is $60.\n\nThat leaves the Fishing permit. The permit fee is $18.",
    "The permit fee of the Parking permit is $35.",
    "The permit fee of the Parking permit is $240.",
  ],
  [
    "a name that starts a longer name",
    "Business Basic includes 50 GB. Business Basic Plus includes 250 GB.",
    "Business Basic includes 50 GB.",
    "Business Basic includes 250 GB.",
  ],
  [
    "a code that starts a longer code",
    '[{"sku":"AB-100-X","weight":"3 kg"},{"sku":"AB-100","weight":"2 kg"}]',
    "The AB-100 weighs 2 kg.",
    "The AB-100 weighs 3 kg.",
  ],
  [
    "JSON keys with underscores",
    '{"lumen_3":{"list_price":"$189"},"lumen_3_mini":{"list_price":"$129"}}',
    "The list price of the Lumen 3 Mini is $129.",
    "The list price of the Lumen 3 is $129.",
  ],
  [
    "captions without a number",
    "| Room | Price |\n| --- | --- |\n| Single | 70 euros |\n\n*Prices in the main house*\n\n| Room | Price |\n| --- | --- |\n| Single | 55 euros |\n\n*Prices in the annex*",
    "A single room in the main house costs 70 euros.",
    "A single room in the main house costs 55 euros.",
  ],
  [
    "bold labels on one line without a separator",
    "**Parking permit** **Permit fee:** $35 **Late fee:** $10\n\n**Building permit** **Permit fee:** $240 **Late fee:** $60",
    "The late fee of the Parking permit is $10.",
    "The late fee of the Parking permit is $60.",
  ],
  [
    "bold labels on one line",
    "**Holm ferry** · **First departure** 05:40 · **Last departure** 22:10\n\n**Lund ferry** · **First departure** 06:15 · **Last departure** 20:50",
    "The Holm ferry's last departure is 22:10.",
    "The Holm ferry's first departure is 22:10.",
  ],
  [
    "a word that is in the name and in the label",
    "| Subject | Exam date | Result date |\n| --- | --- | --- |\n| Biology exam | 14 May | 2 July |\n| Physics exam | 18 May | 6 July |",
    "The Biology exam's exam date is 14 May.",
    "The Biology exam's exam date is 2 July.",
  ],
  [
    "respectively",
    "The joining fee for Bronze, Silver and Gold is $30, $25 and $20 respectively.",
    "The joining fee for Silver is $25.",
    "The joining fee for Silver is $30.",
  ],
  [
    "a list in brackets",
    "Bronze (joining fee: $30; guest fee: $8). Silver (joining fee: $25; guest fee: $5).",
    "The guest fee for Bronze is $8.",
    "The guest fee for Bronze is $30.",
  ],
  [
    "a unit left out",
    "Members pay 15 euros for the workshop, non-members 25.",
    "Non-members pay 25 euros for the workshop.",
    "Non-members pay 15 euros for the workshop.",
  ],
  [
    "a verb left out",
    "The tenant gives two months' notice to leave, the landlord four months'.",
    "The landlord gives four months' notice.",
    "The landlord gives two months' notice.",
  ],
  [
    "the rate beside a surcharge",
    "| Class | Rate | Surcharge |\n| --- | --- | --- |\n| Class I | 14% | 1% |\n| Class II | 22% | 2% |",
    "The rate for Class I is 14%.",
    "The rate for Class I is 1%.",
  ],
  [
    "an amount only the other tariff has",
    "Under the Basic tariff, calls cost 9 cents a minute. Under the Flex tariff, calls cost 5 cents a minute, but there is a monthly charge of 10 euros.",
    "The Flex tariff has a monthly charge of 10 euros.",
    "The Basic tariff has a monthly charge of 10 euros.",
  ],
  [
    "numbered rounds",
    "For the Grant round 1 we quote an interview date of 14 April. For the Grant round 2 we quote an interview date of 21 July.",
    "The interview date for the Grant round 1 is 14 April.",
    "The interview date for the Grant round 1 is 21 July.",
  ],
  [
    "cents and euros",
    "Late books cost 20 cents a day, late DVDs 1 euro a day.",
    "A late DVD costs 1 euro a day.",
    "A late DVD costs 20 cents a day.",
  ],
  [
    "how often",
    "| Medicine | Adults |\n| --- | --- |\n| Penoril | 500 mg three times a day |\n| Doxamed | 100 mg twice a day |",
    "Adults take 100 mg of Doxamed twice a day.",
    "Adults take 100 mg of Doxamed three times a day.",
  ],
  [
    "days of the week",
    "| | Mon–Fri | Sat | Sun |\n|---|---|---|---|\n| Pool | 6:30–22:00 | 8:00–20:00 | 8:00–18:00 |",
    "On Sundays the pool is open from 8:00 to 18:00.",
    "On Sundays the pool is open from 8:00 to 20:00.",
  ],
];

describe.each(AMOUNTS)("%s", (_, source, right, wrong) => {
  test("the amount beside its own thing passes", async () => {
    expect(await grounded(right, source)).toBe(true);
  });
  test("a neighbour's amount is flagged", async () => {
    expect(await grounded(wrong, source)).toBe(false);
  });
});

// The object of a sentence can be what the next one is about. When that can't
// be told, a right answer isn't flagged.
describe("a sentence that names the next thing at its end", () => {
  test.each([
    ["After that comes", "Last comes"],
    ["Couples prefer", "Students go to"],
    ["Our second stop is", "We end at"],
    ["Head over to", "Finish at"],
    ["Also worth a visit:", "For rainy days:"],
    ["Down the road you find", "Further on you find"],
  ])("%s", async (second, third) => {
    const source = `Families like the Maritime Museum. Its ticket price is £11.

${second} the Toy Museum. Its ticket price is £7.

${third} the Glass Museum. Its ticket price is £9.`;
    for (const [name, price] of [
      ["Maritime", 11],
      ["Toy", 7],
      ["Glass", 9],
    ]) {
      expect(
        await grounded(
          `The ticket price of the ${name} Museum is £${price}.`,
          source,
        ),
      ).toBe(true);
    }
  });
});

describe("what the sources rule out", () => {
  const TERMS =
    "Gas and water are included in the rent. Electricity is not included.";
  test("is flagged when an answer grants it", async () => {
    expect(await grounded("Gas is included in the rent.", TERMS)).toBe(true);
    expect(await grounded("Electricity is included in the rent.", TERMS)).toBe(
      false,
    );
  });
});

describe("claims that look like “the documents don't say”", () => {
  const HOTEL =
    "# Hotel terms\n\nBreakfast costs 14 euros. The pool closes at 21:00.";
  test.each([
    "There is no information desk in the lobby.",
    "There is no reference number on the bill.",
    "There are no details left to settle at check-out.",
    "The policy says nothing can be refunded.",
    "The menu leaves out pork.",
    "The policy leaves out no one.",
    "It is not known when the hotel will reopen.",
    "It isn't stated on the door that the pool is closed.",
    "Nothing is said to guests about noise.",
  ])("%s", async (answer) => {
    expect(await grounded(answer, HOTEL, "Can I bring my dog?")).toBe(false);
  });
});

describe("every way to say it is missing is checked against the sources", () => {
  const GUIDE =
    "# Campsite guide\n\nQuiet hours run from 22:00 to 07:00. Dogs stay on a lead.";
  test.each([
    (t) => `You won't find ${t} in the guide.`,
    (t) => `It's unclear from the guide what applies to ${t}.`,
    (t) => `${t[0].toUpperCase()}${t.slice(1)}: not mentioned in the guide.`,
    (t) => `The guide leaves ${t} out.`,
    (t) => `The guide never brings up ${t}.`,
    (t) => `Nowhere does the guide mention ${t}.`,
    (t) => `The guide overlooks ${t}.`,
    (t) => `The guide is quiet on the subject of ${t}.`,
    (t) => `${t[0].toUpperCase()}${t.slice(1)} don't appear in the guide.`,
    (t) => `Not stated in the guide: ${t}.`,
    (t) => `I can't answer that, because the guide doesn't deal with ${t}.`,
  ])("%s", async (say) => {
    expect(await grounded(say("birthday parties"), GUIDE)).toBe(true);
    expect(await grounded(say("dogs"), GUIDE)).toBe(false);
  });
});

describe("a sentence on what the documents do cover", () => {
  const PASSES = [
    "# Full pass\n\nYou get 6 guest visits per month.\n\nYou get 3 massages per month.",
    "# Student pass\n\nYou get 1 guest visits per month.\n\nYou get 8 massages per month.",
  ];
  const GRANTS = [
    "# Single parents\n\nThey receive 120 euros for school supplies.\n\nThey receive 80 euros for clothing.",
    "# Foster carers\n\nThey receive 200 euros for school supplies.\n\nThey receive 150 euros for clothing.\n\nThere is no grant for trips.",
  ];
  test.each([
    [
      "an example of a kind",
      PASSES,
      (n) =>
        `The documents don't mention towels. They only cover the memberships, such as ${n} guest visits per month with the Student pass.`,
      1,
      6,
    ],
    [
      "in the same sentence",
      PASSES,
      (n) =>
        `The documents don't mention towels, but for the Student pass, they give ${n} guest visits per month.`,
      1,
      6,
    ],
    [
      "in brackets",
      PASSES,
      (n) =>
        `The documents don't mention towels; they discuss the Student pass (guest visits: ${n} per month).`,
      1,
      8,
    ],
    [
      "in the next sentence",
      PASSES,
      (n) =>
        `The documents don't mention towels. These documents only cover the Student pass. You get ${n} massages per month.`,
      8,
      3,
    ],
    [
      "sentences that all start with the same pronoun",
      GRANTS,
      (n) =>
        `The documents don't mention twins. They describe grants for foster carers, who receive ${n} euros for school supplies.`,
      200,
      150,
    ],
    [
      "a kind that another rule names",
      GRANTS,
      (n) =>
        `The documents don't mention twins. They only cover grants, such as ${n} euros for clothing for foster carers.`,
      150,
      80,
    ],
    [
      "a missing topic that looks like a rule",
      "# Domestic parcels\n\nThe compensation for damage is 30 euros. The compensation for late delivery is 5 euros.",
      (n) =>
        `There is nothing in the documents about weekend delivery. They only talk about compensation (${n} euros for damage with domestic parcels).`,
      30,
      5,
    ],
  ])("%s", async (_, sources, say, right, wrong) => {
    expect(await grounded(say(right), sources)).toBe(true);
    expect(await grounded(say(wrong), sources)).toBe(false);
  });

  test("keeps the condition of the source", async () => {
    const source =
      "Remote work Employees may work from home up to two days per week with their manager’s approval. Working from another country is allowed for up to ten days per year and must be registered with the People team before travel.";
    const say = (what) =>
      `The handbook doesn't mention pets. It only covers remote work (working from home ${what}) and travel.`;
    expect(
      await grounded(
        say("up to two days per week with manager approval"),
        source,
      ),
    ).toBe(true);
    for (const what of [
      "for up to two days per week",
      "for up to ten days per year",
      "for up to eleven days per year",
    ]) {
      expect(await grounded(say(what), source)).toBe(false);
    }
  });
});

describe("columns named after a time", () => {
  const PRICES =
    "| Boat | Half day | Day | Week |\n| --- | --- | --- | --- |\n| Kayak | free | 30 euros | 120 euros |\n| Canoe | 20 euros | 42 euros | 150 euros |";
  test.each([
    (n) => `Hiring a kayak for a week costs ${n} euros.`,
    (n) => `The kayak costs ${n} euros per week.`,
    (n) => `The kayak is ${n} euros a week.`,
    (n) => `The kayak costs ${n} euros for one week.`,
  ])("%s", async (say) => {
    expect(await grounded(say(120), PRICES)).toBe(true);
    expect(await grounded(say(30), PRICES)).toBe(false);
    expect(await grounded(say(150), PRICES)).toBe(false);
  });

  test("two of them in one sentence", async () => {
    const say = (a, b) =>
      `The canoe costs ${a} euros per day and ${b} euros per week.`;
    expect(await grounded(say(42, 150), PRICES)).toBe(true);
    expect(await grounded(say(150, 42), PRICES)).toBe(false);
  });
});

describe("the most and the least", () => {
  const TABLE =
    "| Model | Full day | Deposit |\n| --- | --- | --- |\n| City bike | €18 | €100 |\n| Gravel bike | €35 | €300 |\n| E-bike | €45 | €250 |\n| Child seat | €3 | none |";
  const LISTS =
    "## Kayak\n\n- Rental: 30 euros\n- Deposit: 100 euros\n\n## Canoe\n\n- Rental: 42 euros\n- Deposit: 80 euros";
  test.each([
    ["The e-bike is the most expensive bike for a full day, at €45.", true],
    ["The city bike is the most expensive bike for a full day, at €18.", false],
    ["The city bike is the cheapest bike for a full day, at €18.", true],
    ["The cheapest bike for a full day is the gravel bike, at €35.", false],
    ["The canoe has the highest rental, at 42 euros.", true, LISTS],
    ["The kayak has the highest rental, at 30 euros.", false, LISTS],
    ["The kayak has the highest deposit, at 100 euros.", true, LISTS],
  ])("%s", async (answer, expected, source = TABLE) => {
    expect(await grounded(answer, source)).toBe(expected);
  });
});

describe("a dose and its daily total", () => {
  const LEAFLET =
    "Adults: the usual dose is 20 mg once a day. Children aged 6 to 12 take 5 mg twice a day. Patients with kidney disease start with 10 mg once a day.";
  test.each([
    ["Children aged 6 to 12 take 10 mg a day in total.", true],
    [
      "Children aged 6 to 12 take 5 mg twice a day, 10 mg a day in total.",
      true,
    ],
    ["Children aged 6 to 12 take 20 mg a day in total.", false],
    ["Children aged 6 to 12 take 10 mg once a day.", false],
    ["Children aged 6 to 12 take 10 mg twice a day.", false],
  ])("%s", async (answer, expected) => {
    expect(await grounded(answer, LEAFLET)).toBe(expected);
  });
});

describe("names that start a longer name, in one sentence", () => {
  test.each([
    ["Plan Start", "Plan Start Plus", "Plan Start Plus Team"],
    ["Route 7", "Route 7 Express", "Route 7 Night"],
    ["TK-40", "TK-40-S", "TK-40-SX"],
  ])("%s", async (short, longer, other) => {
    const source = `The ${short} and the ${longer} both cost $320, and the ${other} costs $410. The ${longer} and the ${other} have a warranty of 36 months, the ${short} 24 months.`;
    const warranty = (name, n) => `The warranty of the ${name} is ${n} months.`;
    expect(await grounded(warranty(short, 24), source)).toBe(true);
    expect(await grounded(warranty(short, 36), source)).toBe(false);
    expect(await grounded(warranty(other, 36), source)).toBe(true);
    expect(await grounded(warranty(other, 24), source)).toBe(false);
    expect(await grounded(`The price of the ${short} is $320.`, source)).toBe(
      true,
    );
  });
});

test("a note in italics under a table isn't what the table is about", async () => {
  const table = (height, cost) =>
    `| Property | Value |\n| --- | --- |\n| Height | ${height} metres |\n| Repair cost | £${cost} |`;
  const source = `The mill:\n\n${table(12, "18,000")}\n\n*Measured in dry weather*\n\nThe granary:\n\n${table(9, "7,500")}\n\n*All figures are rounded*`;
  const say = (n) => `The height of the mill is ${n} metres.`;
  expect(await grounded(say(12), source)).toBe(true);
  expect(await grounded(say(9), source)).toBe(false);
});

describe("one dose and the day's total", () => {
  test.each([
    ["a sentence", "Take 250 mg of Penoril three times a day."],
    [
      "two sentences",
      "Penoril is for adults. Take 250 mg three times daily for 7 days.",
    ],
    [
      "cells of a row",
      "| Medicine | Single dose | Frequency |\n| --- | --- | --- |\n| Penoril | 250 mg | three times a day |\n| Vexil | 600 mg | once a day |",
    ],
  ])("%s", async (_, source) => {
    const say = (n) => `The total daily dose of Penoril is ${n} mg.`;
    expect(await grounded(say(750), source)).toBe(true);
    expect(await grounded(say(250), source)).toBe(false);
  });

  test("an amount beside another number of times isn't a dose", async () => {
    const source = "The ferry costs 3 euros and runs four times a day.";
    expect(await grounded("The ferry costs 3 euros.", source)).toBe(true);
    expect(
      await grounded("The ferry costs 3 euros and runs every day.", source),
    ).toBe(true);
    expect(await grounded("The ferry costs 12 euros a day.", source)).toBe(
      false,
    );
  });
});

describe("the most and the least of a group", () => {
  const MENU =
    "## Starters\n\n- Soup: 6 euros\n- Salad: 8 euros\n\n## Mains\n\n- Pasta: 14 euros\n- Fish: 22 euros";
  const ROOMS =
    "The attic room costs 70 euros, the garden room 95 euros and the tower room 130 euros.";
  const CABLES = "The power cable is 8 metres. The audio cable is 5 metres.";
  test.each([
    ["The most expensive starter is the salad, at 8 euros.", true, MENU],
    ["The most expensive starter is the soup, at 6 euros.", false, MENU],
    ["The cheapest main is the pasta, at 14 euros.", true, MENU],
    ["The cheapest main is the fish, at 22 euros.", false, MENU],
    ["The tower room is the most expensive, at 130 euros.", true, ROOMS],
    ["The garden room is the most expensive, at 95 euros.", false, ROOMS],
    ["The power cable is the longest, at 8 metres.", true, CABLES],
    ["The audio cable is the longest, at 5 metres.", false, CABLES],
  ])("%s", async (answer, expected, source) => {
    expect(await grounded(answer, source)).toBe(expected);
  });
});

describe("half a day, and other names for a time", () => {
  const BOATS =
    "| | Hour | Half day | Day |\n| --- | --- | --- | --- |\n| Canoe | 9 euros | 24 euros | 38 euros |\n| Pedal boat | 12 euros | 30 euros | 46 euros |";
  const LICENCES =
    "| Licence | Monthly | Yearly |\n| --- | --- | --- |\n| Solo | $12 | $120 |\n| Team | $30 | $300 |";
  const LIST =
    "## Canoe\n\n- Per day: 38 euros\n- Week: 150 euros\n\n## Pedal boat\n\n- Per day: 46 euros\n- Week: 175 euros";
  test.each([
    [(n) => `Hiring a canoe for half a day costs ${n} euros.`, 24, 38, BOATS],
    [(n) => `The Team licence costs $${n} a month.`, 30, 300, LICENCES],
    [(n) => `Hiring a canoe for a week costs ${n} euros.`, 150, 38, LIST],
  ])("%s", async (say, right, wrong, source) => {
    expect(await grounded(say(right), source)).toBe(true);
    expect(await grounded(say(wrong), source)).toBe(false);
  });
});

test.each([
  [
    "The Plan Start Plus Team costs 65 euros, the Plan Start Plus 40 euros and the Plan Start 30 euros.",
    "Plan Start Plus",
    40,
    30,
  ],
  [
    "The Route 9 and the Route 9 Night both cost 40 euros, the Route 9 Night Express 65 euros.",
    "Route 9",
    40,
    65,
  ],
  [
    "The Pro and the Pro Max both cost 50 euros, the Pro Max Ultra 90 euros.",
    "Pro",
    50,
    90,
  ],
])("names that start alike: %s", async (source, name, right, wrong) => {
  const say = (n) => `The price of the ${name} is ${n} euros.`;
  expect(await grounded(say(right), source)).toBe(true);
  expect(await grounded(say(wrong), source)).toBe(false);
});

test("each of the things in the sentence before", async () => {
  const source =
    "Our Lisbon and Porto offices follow the same calendar. Each closes on 24 December.\n\nThe Madrid office is different. It closes on 5 January.";
  const say = (day) => `The Porto office closes on ${day}.`;
  expect(await grounded(say("24 December"), source)).toBe(true);
  expect(await grounded(say("5 January"), source)).toBe(false);
});

describe("the most of a group, in other words", () => {
  const BAKERY =
    "Breads: the rye costs 4 euros, the spelt 6 euros and the corn 3 euros. Cakes: the plum costs 19 euros, the nut 25 euros and the lemon 22 euros.";
  const COLUMN =
    "| Group | Name | Price |\n| --- | --- | --- |\n| Breads | Rye | 4 euros |\n| Breads | Spelt | 6 euros |\n| Cakes | Plum | 19 euros |\n| Cakes | Nut | 25 euros |";
  const TOURS =
    "## Weekday tours\n\n- Harbour tour: 45 minutes\n- Bridge tour: 90 minutes\n\n## Weekend tours\n\n- Castle tour: 120 minutes\n- River tour: 75 minutes";
  test.each([
    ["sentence", BAKERY],
    ["column", COLUMN],
  ])("%s", async (_, source) => {
    for (const [answer, expected] of [
      [
        "Of the breads, the spelt is the most expensive: it costs 6 euros.",
        true,
      ],
      [
        "Of the breads, the rye is the most expensive: it costs 4 euros.",
        false,
      ],
      [
        "The spelt costs 6 euros, which makes it the most expensive of the breads.",
        true,
      ],
      [
        "If you want the cheapest cake, take the nut: it costs 25 euros.",
        false,
      ],
    ]) {
      expect([answer, await grounded(answer, source)]).toEqual([
        answer,
        expected,
      ]);
    }
  });

  test("undecided when the group's heading wasn't taken up", async () => {
    expect(
      await grounded(
        "Of the weekday tours, the bridge tour is the longest: it lasts 90 minutes.",
        TOURS,
      ),
    ).toBe(true);
  });
});

test.each([
  "Both the Vela and the Vela Plus cost 12 euros. The Vela Plus 2 costs 29 euros.",
  "The Vela Plus 2 costs 29 euros; the Vela Plus and the Vela are both 12 euros.",
])("a longer name that ends in a number: %s", async (source) => {
  expect(await grounded("The Vela costs 12 euros.", source)).toBe(true);
  expect(await grounded("The Vela costs 29 euros.", source)).toBe(false);
});

test("a dose with the number of times on the next line", async () => {
  const source =
    "## Cortalin\n\n- Single dose: 30 mg\n- How often: three times daily";
  for (const say of [
    (n) => `The total dose of Cortalin per day is ${n} mg.`,
    (n) => `The daily total of Cortalin is ${n} mg.`,
  ]) {
    expect(await grounded(say(90), source)).toBe(true);
    expect(await grounded(say(30), source)).toBe(false);
  }
  expect(await grounded("A single dose of Cortalin is 30 mg.", source)).toBe(
    true,
  );
});

test("labels named after a time", async () => {
  const source =
    "## Drill\n\n- Daily: 8 pounds\n- Weekly: 30 pounds\n- Monthly: 85 pounds";
  expect(await grounded("The drill costs 8 pounds a day.", source)).toBe(true);
  expect(await grounded("The drill costs 30 pounds a day.", source)).toBe(
    false,
  );
});

test("a column that is itself named Highest", async () => {
  const source =
    "| City | Highest | Lowest |\n| --- | --- | --- |\n| Oslo | 29 °C | -11 °C |\n| Bodø | 21 °C | -7 °C |";
  const say = (n) => `The highest temperature in Bodø was ${n} °C.`;
  expect(await grounded(say(21), source)).toBe(true);
  expect(await grounded(say(29), source)).toBe(false);
});

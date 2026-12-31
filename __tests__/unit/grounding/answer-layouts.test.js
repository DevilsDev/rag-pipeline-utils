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

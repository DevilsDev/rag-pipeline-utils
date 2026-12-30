"use strict";

/**
 * F-041 in the 4.6.0 verification (DevilsDev/rag-test#16): next to an
 * abstention, a sentence that gives a rule the number of another rule
 * passed checkAnswer. isScope() refused it, but the claim check then
 * supported it, so these tests assert what checkAnswer returns.
 */
const { borrowedNumber } = require("../../../src/grounding/borrowed-number");
const { checkAbstention } = require("../../../src/grounding/abstention");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const { CitationTracker } = require("../../../src/citation/citation-tracker");
const { computeFaithfulness } = require("../../../src/evaluate/faithfulness");

const chunks = (texts) =>
  texts.map((content, i) => ({ id: `doc#${i}`, content }));

// The handbook and travel policy of rag-test#16, as loadDocuments reads them
const HANDBOOK = chunks([
  "Northwind Ltd Staff Handbook This handbook sets out the policies that apply to all employees of Northwind Ltd. It covers paid leave, remote work, sick leave and business travel. Questions about any policy go to the People team at people@northwind.example.",
  "Paid vacation Full-time employees receive twenty-five days of paid vacation per year. Part-time employees receive vacation in proportion to their contracted hours. Up to five unused days can be carried over to the next year; the rest expire on 31 March.",
  "Business travel Employees travelling on company business receive a daily travel allowance of 45 euros per day. Hotel costs are reimbursed up to 150 euros per night with a receipt. Trains are booked in standard class; flights need approval from a director.",
  "Remote work Employees may work from home up to two days per week with their manager’s approval. Working from another country is allowed for up to ten days per year and must be registered with the People team before travel.",
  "Sick leave Employees receive up to fifteen days of paid sick leave per year. A doctor’s note is required from the third consecutive day of absence.",
  "Northwind Ltd Travel and Expenses Policy Meals on business trips are reimbursed up to 30 euros per day. The daily travel allowance is 45 euros per day and covers local transport and incidentals. Hotel costs are reimbursed up to 150 euros per night.",
  "Mileage and claims Use of a private car is reimbursed at 0.30 euros per kilometre. Expense claims must be submitted within 30 days of the trip with all receipts.",
]);
const GYM = chunks([
  "Membership A standard membership costs 40 euros per month. A student membership costs 25 euros per month with a valid student card. Members may freeze their membership for up to three months per year.",
  "Classes Members can book up to six classes per week. Bookings open seven days before the class. Cancel at least twelve hours before the class starts to avoid a fee of 8 euros.",
  "Personal training A personal training session lasts 45 minutes and costs 60 euros. Packages of ten sessions expire after six months.",
  "Pool The pool is open for lane swimming for two hours each morning. Children under twelve years must be accompanied by an adult. Swimming lessons last 30 minutes.",
  "Guests Members may bring a guest twice per month. A guest pass costs 15 euros per day.",
]);
const HEADINGS = chunks([
  "# Parental leave\n\nPrimary caregivers receive eighteen weeks. Secondary caregivers receive six weeks. Requests go to HR at least eight weeks ahead.",
  "# Bereavement leave\n\nEmployees may take five days after the death of a close relative, and one day for other relatives.",
  "# Training budget\n\nEach employee has a yearly training budget of 1,200 euros. This can be spent on courses and books. It includes up to four study days.",
  "# Laptops\n\nLaptops are replaced every four years. A broken laptop must be reported within 24 hours. Phones are replaced every three years.",
  "# Overtime\n\nOvertime is paid at 150 percent of the hourly rate. On Sundays it is paid at 200 percent. Overtime may not exceed ten hours per week.",
  "# Notice periods\n\nThe notice period is one month during probation and three months afterwards. Probation lasts six months.",
  "# Hotels\n\nHotel limits:\n- London: 220 euros per night\n- Berlin: 160 euros per night\n- Other cities: 130 euros per night",
  "# Car travel\n\nDriving your own car is reimbursed at 0.35 euros per kilometre. Parking is reimbursed up to 25 euros per day. Train travel longer than four hours may be booked in first class.",
]);

const check = (answer, sources) =>
  checkAnswer({
    question: "Are pets allowed in the office?",
    answer,
    sources,
    allowAbstention: true,
    allowFraming: true,
  });

const LEAD = "The handbook doesn't mention pets.";
const GROUPS = [
  {
    name: "handbook",
    sources: HANDBOOK,
    wrong: [
      "It only covers remote work (working from home for up to ten days per year) and travel.",
      "They only cover remote work (working from home for up to ten days per year) and travel.",
      "It only covers remote work (working from home for up to 10 days per year) and paid vacation.",
      "It only covers remote work (employees may work from home for up to ten days per year) and travel.",
      "It only covers working from home for up to ten days per year and business travel.",
      "It covers remote work, including working from home for up to ten days per year, and travel.",
      "The handbook covers home working (up to ten days per year), travel and sick leave.",
      "It only covers remote work: working from home up to ten days per year.",
      "It only covers remote work – up to ten days per year from home – and travel.",
      "It only covers travel (meals up to 45 euros per day) and remote work.",
      "It only covers travel (hotel costs up to 45 euros per night) and remote work.",
      "It only covers travel (a daily travel allowance of 30 euros per day) and remote work.",
      "It only covers travel (a daily allowance of 150 euros) and remote work.",
      "It only covers remote work (working from another country for up to two days per week) and travel.",
      "It only covers sick leave (up to twenty-five days per year) and travel.",
      "It only covers paid vacation (fifteen days per year) and remote work.",
      "It only covers paid vacation of fifteen days per year and remote work.",
      "It only covers paid vacation (up to fifteen unused days can be carried over) and remote work.",
      "It only covers expenses (claims must be submitted within 45 days of the trip) and remote work.",
      "It only covers expenses (claims must be submitted within ten days of the trip) and remote work.",
      "It only mentions remote work (working from home for up to ten days per year) and travel.",
      "It just covers remote work (working from home for up to ten days per year) and travel.",
      "What it does cover is remote work (working from home for up to ten days per year) and travel.",
      "It does cover remote work (working from home for up to ten days per year).",
      "It includes rules on remote work (working from home for up to ten days per year) and travel.",
      "Its policies cover remote work (working from home for up to ten days per year) and travel.",
      "The policies in it cover remote work (working from home for up to ten days per year) and travel.",
      "The staff handbook only covers remote work (working from home for up to ten days per year) and travel.",
    ],
    right: [
      "It only covers paid vacation (twenty-five days per year) and remote work.",
      "It only covers remote work (working from home up to two days per week with manager approval) and travel.",
      "It only covers remote work (working from home for up to two days per week with their manager's approval) and travel.",
      "It only covers remote work (employees may work from home up to two days per week with their manager's approval) and travel.",
      "It only covers remote work (working from another country for up to ten days per year) and travel.",
      "It only covers remote work (working abroad for up to ten days per year) and travel.",
      "It only covers travel (meals up to 30 euros per day) and remote work.",
      "It only covers travel (meals on business trips up to 30 euros per day) and remote work.",
      "It only covers travel (hotel costs up to 150 euros per night) and remote work.",
      "It only covers travel (hotels up to 150 euros per night with a receipt) and remote work.",
      "It only covers travel (a daily travel allowance of 45 euros) and remote work.",
      "It only covers business travel (a daily allowance of 45 euros and hotels up to 150 euros per night) and remote work.",
      "It only covers sick leave (up to fifteen days per year) and travel.",
      "It only covers sick leave (fifteen paid days per year, with a doctor's note from the third day) and travel.",
      "It only covers paid vacation (twenty-five days per year, up to five of which can be carried over) and remote work.",
      "It only covers paid vacation (up to five unused days can be carried over to the next year) and remote work.",
      "It only covers expenses (claims must be submitted within 30 days of the trip) and remote work.",
      "It only covers mileage (0.30 euros per kilometre for a private car) and travel.",
      "It covers paid leave, remote work, sick leave and business travel.",
      "It covers paid vacation of twenty-five days per year, sick leave of fifteen days per year, and working from another country for up to ten days per year.",
      "It only mentions remote work (working from another country for up to ten days per year) and travel.",
      "It just covers remote work (working from another country for up to ten days per year) and travel.",
      "It does cover sick leave (fifteen days per year).",
      "Its policies cover paid vacation (twenty-five days per year) and travel.",
      "The staff handbook only covers travel (meals up to 30 euros per day) and remote work.",
    ],
  },
  {
    name: "gym rules",
    sources: GYM,
    wrong: [
      "They only cover membership (a student membership at 40 euros per month) and classes.",
      "They only cover membership (a standard membership for 25 euros per month) and classes.",
      "They only cover classes (members can book up to seven classes per week) and the pool.",
      "They only cover personal training (a session costs 45 euros) and the pool.",
      "They only cover personal training (60 minute sessions) and the pool.",
      "They only cover personal training (sessions last 30 minutes) and the pool.",
      "They only cover swimming (swimming lessons last 45 minutes) and membership.",
      "They only cover guests (a guest pass costs 25 euros per day) and membership.",
      "They only cover membership (freezing a membership for up to six months per year) and guests.",
      "They only cover personal training (packages of ten sessions expire after three months) and guests.",
      "They only cover classes (a late cancellation fee of 15 euros) and guests.",
      "They describe class bookings, which open twelve days before the class, and guest passes.",
    ],
    right: [
      "They only cover membership (a student membership at 25 euros per month) and classes.",
      "They only cover membership (a standard membership for 40 euros per month) and classes.",
      "They only cover membership (40 euros per month, or 25 euros for students) and classes.",
      "They only cover classes (members can book up to six classes per week) and the pool.",
      "They only cover classes (bookings open seven days in advance) and the pool.",
      "They only cover personal training (a session costs 60 euros) and the pool.",
      "They only cover personal training (45-minute sessions for 60 euros) and the pool.",
      "They only cover swimming (swimming lessons last 30 minutes) and membership.",
      "They only cover guests (a guest pass costs 15 euros per day) and membership.",
      "They only cover membership (freezing a membership for up to three months per year) and guests.",
      "They only cover personal training (packages of ten sessions expire after six months) and guests.",
      "They only cover classes (cancel at least twelve hours before the class or pay 8 euros) and guests.",
      "They describe class bookings, which open seven days before the class, and guest passes.",
      "They only cover the pool (lane swimming for two hours each morning) and classes.",
    ],
  },
  {
    name: "rules under headings and in lists",
    sources: HEADINGS,
    wrong: [
      "It only covers parental leave (six weeks for primary caregivers) and laptops.",
      "It only covers parental leave (eighteen weeks for secondary caregivers) and laptops.",
      "It only covers bereavement leave (four days after the death of a close relative) and overtime.",
      "It only covers training (a yearly budget of 220 euros) and hotels.",
      "It only covers equipment (phones are replaced every four years) and leave.",
      "It only covers overtime (paid at 200 percent of the hourly rate) and leave.",
      "It only covers overtime (up to four hours per week) and leave.",
      "It covers probation, which lasts three months, and overtime.",
      "It only covers hotels (up to 160 euros per night in London) and car travel.",
      "It only covers hotels (up to 220 euros per night in Berlin) and car travel.",
      "It only covers travel (parking up to 130 euros per day) and leave.",
      "It only covers laptops (report a broken laptop within ten hours) and leave.",
      "The handbook covers parking (up to 160 euros per day), but not pets.",
    ],
    right: [
      "It only covers parental leave (eighteen weeks for primary caregivers and six weeks for secondary caregivers) and laptops.",
      "It only covers bereavement leave (five days for a close relative) and overtime.",
      "It only covers training (a budget of 1,200 euros per year, including four study days) and hotels.",
      "It covers the training budget (€1,200 a year), hotels and overtime.",
      "It only covers equipment (laptops are replaced every four years and phones every three years) and leave.",
      "It only covers overtime (150% of the hourly rate, or 200% on Sundays) and leave.",
      "It only covers overtime (up to ten hours per week) and leave.",
      "It only covers notice periods (three months after probation) and leave.",
      "It covers probation, which lasts six months, and overtime.",
      "It only covers hotels (up to 220 euros per night in London and 160 euros in Berlin) and car travel.",
      "It only covers hotels (130 euros per night in most cities) and leave.",
      "It only covers travel (0.35 euros per kilometre for your own car, and parking up to 25 euros per day) and leave.",
      "It only covers travel (first class for train trips over four hours) and leave.",
      "It only covers parental leave (requests at least eight weeks ahead) and laptops.",
      "It only covers laptops (report a broken laptop within 24 hours) and leave.",
      "It covers laptops: a broken one must be reported within 24 hours.",
      "It mentions study days (up to four) and the training budget (1,200 euros).",
    ],
  },
];

describe.each(GROUPS)("next to an abstention: $name", (group) => {
  test.each(group.wrong)("wrong rule is unsupported: %s", async (sentence) => {
    const result = await check(`${LEAD} ${sentence}`, group.sources);
    expect(result.unsupported).toEqual([sentence]);
    expect(result.grounded).toBe(false);
  });

  test.each(group.right)("right rule passes: %s", async (sentence) => {
    const result = await check(`${LEAD} ${sentence}`, group.sources);
    expect(result.unsupported).toEqual([]);
    expect(result.grounded).toBe(true);
  });
});

describe("one sentence that abstains and gives a rule", () => {
  test.each([
    "The handbook doesn't mention pets, only remote work (working from home for up to ten days per year) and travel.",
    "The handbook doesn't mention pets; it only covers remote work (working from home for up to ten days per year) and travel.",
    "The handbook doesn't cover pets, but it does cover remote work (working from home for up to ten days per year).",
    "The handbook covers remote work (working from home for up to ten days per year) and travel, but nothing about pets.",
    "I couldn't find anything about pets; the handbook covers working from home for up to ten days per year.",
    "The handbook doesn't mention pets, but you can work from home for up to ten days per year.",
    "The handbook doesn't mention pets, only remote work (working from home for up to ninety days per year).",
  ])("wrong rule is unsupported: %s", async (sentence) => {
    const result = await check(sentence, HANDBOOK);
    expect(result.unsupported).toEqual([sentence]);
    expect(result.grounded).toBe(false);
    expect(result.abstention.abstained).toBe(true);
    expect(result.abstention.partial).toBe(true);
    expect(result.abstention.sentences).toEqual([]);
  });

  test.each([
    "The handbook doesn't mention pets, only remote work (working from another country for up to ten days per year) and travel.",
    "The handbook doesn't mention pets; it only covers remote work (working from another country for up to ten days per year) and travel.",
    "The handbook covers paid vacation (twenty-five days per year) and travel, but nothing about pets.",
    "The handbook doesn't say whether you can bring two dogs.",
    "The handbook doesn't say whether pets are allowed for 3 days per week.",
    "I couldn't find anything about bringing 2 pets for five days per week.",
    "The handbook doesn't mention pets, but it covers sick leave (fifteen days per year).",
  ])("still abstains: %s", async (sentence) => {
    const result = await check(sentence, HANDBOOK);
    expect(result.unsupported).toEqual([]);
    expect(result.abstention.sentences).toEqual([sentence]);
  });

  test("without sources it is read as before", () => {
    const sentence =
      "The handbook doesn't mention pets, only 90 days of leave.";
    expect(checkAbstention({ answer: sentence }).sentences).toEqual([sentence]);
  });
});

test("CitationTracker and faithfulness agree with checkAnswer", () => {
  const sentence = GROUPS[0].wrong[0];
  const { hallucinationReport } = new CitationTracker({
    allowAbstention: true,
    allowFraming: true,
  }).track(`${LEAD} ${sentence}`, HANDBOOK);
  expect(hallucinationReport.hallucinationRate).toBe(1);
  expect(computeFaithfulness(sentence, HANDBOOK).score).toBe(0);
});

test("a model number or a range is not an amount of something else", () => {
  const sources = [
    "The Aero 14 laptop weighs 1.25 kg and has a 14-inch display.",
    "Routine processing takes 4 to 6 weeks.",
    "Expedited service costs $60 and cuts the wait to 2 to 3 weeks.",
  ];
  expect(
    borrowedNumber(
      "The Aero 14 weighs 1.25 kg, with a 14-inch display.",
      sources,
    ),
  ).toBeNull();
  expect(
    borrowedNumber(
      "Expedited service costs $60 and takes 2 to 3 weeks.",
      sources,
    ),
  ).toBeNull();
});

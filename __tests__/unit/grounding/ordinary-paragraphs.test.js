/**
 * Answers about ordinary paragraphs, without tables, lists or headings: "the
 * documents don't say" when they do, a wrong name or day, and a right or
 * wrong "not covered".
 */

const { checkAnswer } = require("../../../src/grounding/check-answer");

const grounded = async (source, answer) =>
  (
    await checkAnswer({
      answer,
      sources: Array.isArray(source) ? source : [source],
      evaluate: false,
      allowAbstention: true,
      allowFraming: true,
    })
  ).grounded;

const each = (source, right, wrong) => {
  test.each(right)("passes: %s", async (answer) => {
    expect(await grounded(source, answer)).toBe(true);
  });
  test.each(wrong)("flags: %s", async (answer) => {
    expect(await grounded(source, answer)).toBe(false);
  });
};

describe('"the documents don\'t say", about a paragraph', () => {
  each(
    "Every trainee gets a laptop on the first day. Mentors meet their trainees each Friday. Sara Holm runs the programme from the Bergen office. The bridge is 312 metres long. It took three years to build and cost 48 million euros.",
    [
      "The staff guide doesn't say who pays for the exam.",
      "The documents don't specify how long the programme lasts.",
      "It isn't stated how high the bridge is.",
      "I couldn't find who designed the bridge.",
      "The guide leaves open whether trainees can work from home.",
      "Nothing in the documents covers holidays for trainees.",
      "No price for the exam is given in the documents.",
    ],
    [
      "The staff guide doesn't say who runs the programme.",
      "The documents don't specify when mentors meet their trainees.",
      "It isn't stated how long the bridge is.",
      "I couldn't find what the bridge cost.",
      "The guide leaves open whether trainees get a laptop.",
      "The context doesn't provide enough information to say how long the bridge took to build.",
    ],
  );

  each(
    "The pool charges adults 6 euros. Lessons run on Tuesdays; the sauna is extra at 4 euros a visit. Guided tours start at 11:00. The committee meets every other month in the library. Anna Weber chairs it.",
    [
      "The rules don't say what lessons cost.",
      "The rules don't say how long a guided tour lasts.",
      "The rules don't say how the chair is elected.",
    ],
    [
      "The rules don't say when lessons run.",
      "The rules don't say when guided tours start.",
      "The rules don't say who chairs the committee.",
      "The rules don't say where the committee meets.",
      "The rules don't say how often the committee meets.",
    ],
  );

  each(
    "## Theft\n\nBasic: 500 euros.\nPlus: 900 euros.\n\n## Water damage\n\nBasic: 300 euros.\nPlus: 700 euros.",
    ["The documents don't say how to report theft."],
    [
      "The documents don't say what the limit for theft is.",
      "The documents don't mention the theft allowance.",
      "The documents give no figure for water damage.",
    ],
  );
});

describe("another name, day or place", () => {
  each(
    "Dr Osei leads the heart unit and Dr Lindqvist the lung unit. Heating is billed yearly, water monthly.",
    [
      "Dr Lindqvist leads the lung unit.",
      "Dr Osei leads the heart unit.",
      "Water is billed monthly.",
    ],
    [
      "Dr Osei leads the lung unit.",
      "Heating is billed monthly.",
      "Water is billed yearly.",
    ],
  );

  each(
    "Lessons run on Tuesdays. Entry is free on Sundays. The museum café closes an hour before the museum. Photography is allowed without flash. The society was founded in Leiden. Anyone over 16 can join.",
    [
      "Lessons run on Tuesdays.",
      "Entry is free on Sundays.",
      "Photography without flash is allowed.",
      "The society was founded in Leiden.",
    ],
    [
      "Lessons run on Fridays.",
      "Entry is free on Mondays.",
      "The museum café closes an hour after the museum.",
      "Photography is allowed with flash.",
      "The society was founded in Utrecht.",
      "Anyone under 16 can join.",
    ],
  );

  each(
    "The lift is out of service from Monday to Thursday. The library has a Mill branch and a Park branch. Both branches are closed on Mondays. Benefits are paid if the U.S. economy grows. Some antibiotics can be taken with food.",
    [
      "The lift is out of service on Wednesday.",
      "The Mill branch is closed on Mondays.",
      "Benefits are paid if the US economy grows.",
    ],
    ["All antibiotics can be taken with food."],
  );
});

describe('"not covered"', () => {
  each(
    "The Basic policy covers theft up to 500 euros and storm damage up to 900 euros, but not legal expenses. The Premier policy covers legal expenses up to 1,800 euros.",
    [
      "The Basic policy doesn't cover legal expenses.",
      "No, legal expenses are not included in the Basic policy.",
      "The Basic policy offers no protection against legal expenses.",
    ],
    [
      "The Basic policy doesn't cover theft.",
      "Theft is excluded from the Basic policy.",
      "No, legal expenses are not included in the Premier policy.",
    ],
  );

  each(
    "| Name | Phone support | File backups |\n| --- | --- | --- |\n| Starter | not available | 7 units |\n| Team | 8 units | 30 units |",
    [
      "The Starter plan comes without phone support.",
      "Phone support is not part of the Starter plan.",
      "Starter customers don't get phone support.",
    ],
    [
      "The Team plan comes without phone support.",
      "Phone support is not part of the Team plan.",
    ],
  );

  each(
    "**Managers**\n\n- Annual leave: 30 days\n- No car allowance",
    ["Managers aren't eligible for a car allowance."],
    ["Managers aren't eligible for annual leave."],
  );
});

describe("tables", () => {
  each(
    "| Availability | Gold customers | Standard customers |\n| --- | --- | --- |\n| Below 99.9 percent | 10 percent credit | 5 percent credit |\n| Below 99 percent | 25 percent credit | 15 percent credit |",
    [
      "Below 99 percent availability, Gold customers get a 25 percent credit.",
      "Gold customers get a 25 percent credit when availability is below 99 percent.",
    ],
    [
      "Below 99 percent availability, Gold customers get a 15 percent credit.",
      "Below 99.9 percent availability, Gold customers get a 25 percent credit.",
      "Below 99 percent availability, Gold customers get a 99 percent credit.",
    ],
  );

  each(
    "| Model | Weight | Sound level | Night sound level |\n| --- | --- | --- | --- |\n| HX-200 | 135 kg | 42 dB | 35 dB |\n| HX-300 | 172 kg | 47 dB | 39 dB |",
    [
      "The weight of the HX-200 is 135 kg.",
      "The HX-200 weighs 135 kg and has a sound level of 42 dB.",
      "The night sound level of the HX-200 is 35 dB.",
    ],
    [
      "The weight of the HX-200 is 42 dB.",
      "The sound level of the HX-200 is 135 kg.",
      "The sound level of the HX-200 is 35 dB.",
    ],
  );

  const head = "| Test | Lower limit |\n| --- | --- |\n";
  each(
    [`${head}| Haemoglobin | 120 g/L |`, `${head}| Glucose | 4 mmol/L |`],
    ["The lower limit for glucose is 4 mmol/L."],
    ["The lower limit for glucose is 120 g/L."],
  );

  each(
    "| Option | Price |\n| --- | --- |\n| Basic \\| Lite | 10 euros |\n| Pro \\| Max | 30 euros |",
    ["The Pro Max option costs 30 euros."],
    ["The Pro Max option costs 10 euros."],
  );
});

describe("two names, and prices in one line", () => {
  each(
    "Both the Tarif Go and the Tarif Go Plus cost 12 euros. The Tarif Go Max costs 29 euros.",
    ["The Tarif Go and the Tarif Go Plus both cost 12 euros."],
    ["The Tarif Go Plus and the Tarif Go Max both cost 12 euros."],
  );

  each(
    "Student. Per day: 6 euros, Monthly: 25 euros, Yearly: 240 euros.",
    ["Student costs 25 euros a month."],
    ["Student costs 240 euros a month.", "Student costs 25 euros a day."],
  );

  test("long lines are read quickly", async () => {
    const start = Date.now();
    await grounded(
      `a. ${"b: 1, daily: 2, ".repeat(20000)}`,
      "Student costs 5 euros a month.",
    );
    expect(Date.now() - start).toBeLessThan(5000);
  });
});

describe("numbers with a hyphen", () => {
  each(
    "The phone number of Repairs is 555-0142. The phone number of Billing is 555-0187. The policy number is 1234-5678.",
    [
      "The phone number of Repairs is 555-0142.",
      "Call Repairs on 555-0142.",
      "The policy number is 1234-5678.",
    ],
    [
      "The phone number of Repairs is 555-0187.",
      "Call Repairs on 555-0187.",
      "The phone number of Repairs is 555-0199.",
      "The policy number is 1234-9999.",
    ],
  );

  each(
    "The course lasts 10-12 weeks. Delivery takes 3 to 5 days.",
    [
      "The course lasts 10-12 weeks.",
      "The course lasts 10 to 12 weeks.",
      "The course lasts 10–12 weeks.",
      "Delivery takes 3-5 days.",
    ],
    [
      "The course lasts 10-14 weeks.",
      "The course lasts 8-12 weeks.",
      "Delivery takes 3-6 days.",
    ],
  );
});

describe('"the documents don\'t say", in more wordings', () => {
  each(
    "The minutes are published within two weeks. The laundry room is on the second floor. Quiet hours run from 22:00 to 07:00. The board approved the budget of 80,000 euros. Work on the roof will be carried out by Tellus Bau. The café opened in 2014.",
    [
      "The rules don't say when the café opens.",
      "The rules don't say how long the work on the roof will take.",
      "The rules don't say who approved the minutes.",
    ],
    [
      "The rules don't mention when the minutes are published.",
      "The rules don't say where the laundry room is.",
      "The rules don't say when quiet hours start.",
      "The rules don't say how large the budget is.",
      "The rules don't say who will carry out the work on the roof.",
      "According to the rules, it is not stated when the café opened.",
    ],
  );

  each(
    "## Sauna visits\n\nDay: 2 a month. Evening: 5 a month.\n\n## Theft\n\nBasic: 400 pounds. Plus: 900 pounds.",
    ["The guide doesn't say how high the limit for hail is."],
    [
      "The guide doesn't say how many sauna visits Evening members get.",
      "The guide doesn't say how high the limit for theft is.",
      "The guide doesn't state the maximum payout for theft with Plus.",
      "The guide doesn't mention payouts for theft.",
    ],
  );
});

describe.each(["none", "n/a", "–", "excluded", "not available", "no cover"])(
  'a list that says "%s"',
  (no) => {
    each(
      `Go tariff:\n- Roaming: 3 euros\n- A second SIM: ${no}\n\nMax tariff:\n- Roaming: ${no}\n- A second SIM: 4 euros`,
      [
        "The Go tariff does not include a second SIM.",
        "Go customers have to do without a second SIM.",
        "The Max tariff doesn't come with roaming.",
        "Roaming falls outside the Max tariff.",
        "Roaming is not something the Max tariff includes.",
      ],
      [
        "The Go tariff does not include roaming.",
        "Go customers have to do without roaming.",
        "The Go tariff doesn't come with roaming.",
        "A second SIM is not something the Max tariff includes.",
      ],
    );
  },
);

describe("two kinds of one thing", () => {
  each(
    "Trainees:\n- Paid leave: 5 days\n- Care leave: none",
    ["Trainees have no right to care leave."],
    [
      "Trainees have no right to paid leave.",
      "Trainees are not given paid leave.",
    ],
  );
});

describe("a list without marks that starts with what is missing", () => {
  each(
    "## Family tariff\n\nRoaming: none\nData: 25 euros",
    [
      "Family leaves out roaming.",
      "The Family tariff includes data for 25 euros.",
    ],
    ["The Family tariff does not include data."],
  );
});

describe('"the documents don\'t say", about amounts in a paragraph', () => {
  each(
    "The Basic policy is meant for students. It pays up to 500 euros for theft. The Premier policy, which costs 14 euros a month, raises the limit to 2,000 euros. Boats are rented out by the hour: 9 euros for a canoe, 14 for a pedal boat. Transfers cost nothing. The deposit is due before moving in. First class is allowed on journeys of more than four hours.",
    [
      "The rules don't say what the Basic policy costs.",
      "The rules don't say who rents out the boats.",
      "The rules don't say how long a boat can be rented.",
      "The rules don't say what happens to the deposit.",
      "The rules don't say how much the deposit is.",
    ],
    [
      "The rules don't say who the Basic policy is for.",
      "The rules don't say what the Premier policy costs.",
      "The rules don't say what a pedal boat costs.",
      "The rules don't say whether transfers are free.",
      "The rules don't say when the deposit is due.",
      "The rules don't say when first class is allowed.",
    ],
  );

  each(
    "The dam holds 72 million cubic metres of water. It was finished in 1964 and is 110 metres high. Children under 14 are only allowed in with a parent. Opening an account is free. Sick pay is 80 percent of the salary.",
    [
      "The rules don't say how long the dam is.",
      "The rules don't say who finished the dam.",
      "The rules don't say how to open an account.",
      "The rules don't say who plans night work.",
    ],
    [
      "The rules don't say how high the dam is.",
      "The rules don't say who children under 14 must come with.",
      "The rules don't say how much it costs to open an account.",
      "The rules don't say how high sick pay is.",
    ],
  );
});

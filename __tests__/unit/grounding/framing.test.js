/**
 * allowFraming: lead-ins, bare verdicts and referrals make no claim
 * (F-028 of the 4.2.1 new-user test run). The answers are Claude's, recorded
 * by `rag-pipeline query --json` on the test run's handbook.
 */
const { isFraming } = require("../../../src/grounding/framing");
const { isAbstention } = require("../../../src/grounding/abstention");
const { checkAnswer } = require("../../../src/grounding/check-answer");
const { CitationTracker } = require("../../../src/citation/citation-tracker");
const { toBeGroundedIn } = require("../../../src/testing/matchers");

const RETURNS = {
  id: "docs/returns.md#0",
  content:
    "# Equipment returns\n## Returning company equipment\n\nLaptops can be returned to IT for a replacement within 30 days of issue, unless they are damaged. Damaged equipment must be reported to IT within 48 hours. Employees leaving the company must return all equipment on their last working day.",
};

const LAPTOP =
  "Yes, with some conditions. According to the equipment returns policy, you can return a laptop to IT for a replacement if you do so within 30 days of issue, unless it is damaged.\n\nA few related points:\n- Damaged equipment must be reported to IT within 48 hours.\n- If you are leaving the company, all equipment must be returned on your last working day.\n\nThe documents don't say what happens if the laptop is damaged or if more than 30 days have passed, beyond the points above. For those cases, you would need to check with IT.";

const PETS =
  "The reference documents don't say anything about bringing a dog (or any pet) to the office. They cover remote work, vacation and leave, and equipment returns, but nothing on pets or animals in the workplace. I'd suggest checking with your manager or HR for the answer.";

describe("isFraming", () => {
  test.each([
    "Yes, with some conditions.",
    "Yes.",
    "No, with a few exceptions.",
    "It depends.",
    "A few related points:",
    "Here's what the handbook says:",
    "For those cases, you would need to check with IT.",
    "I'd suggest checking with your manager or HR for the answer.",
    "Please check with HR about this.",
    "You may want to confirm with your manager first.",
    "For an answer, I'd suggest checking with your manager or HR, or looking for a separate workplace or office policy that covers pets.",
    // F-032 of the 4.3.1 recheck: bare imperatives and "not here" clauses
    "Check with HR.",
    "Check with your manager or HR.",
    "For those cases, check with IT.",
    "For an answer, check with your manager or HR, or look for a separate workplace or pet policy.",
    "To find out, I'd suggest checking with your manager or HR, or looking for a separate workplace or pet policy that isn't included here.",
    "Ask HR, which is not covered in these documents.",
  ])("frames: %s", (sentence) => {
    expect(isFraming(sentence)).toBe(true);
  });

  test.each([
    "No, guests are not allowed.",
    "Yes, you get 20 days.",
    "Contact HR within 2 days.",
    "Check with your manager before working abroad.",
    "You should check with your manager before working abroad.",
    "Employees must ask their manager for approval.",
    "Remote work is allowed two days per week with manager approval.",
    "These are the steps for returning equipment to the IT office in person:",
    "Please check with HR, or looking for a policy that says you get 30 days.",
    "Ask your manager for approval before travelling.",
    "Contact HR to file the claim.",
    "Check the laptop for damage before returning it.",
    "Check with HR because pets are not allowed.",
  ])("is a claim: %s", (sentence) => {
    expect(isFraming(sentence)).toBe(false);
  });
});

test("'They cover X, but nothing on pets' abstains", () => {
  expect(
    isAbstention(
      "They cover remote work, vacation and leave, and equipment returns, but nothing on pets or animals in the workplace.",
    ),
  ).toBe(true);
  expect(isAbstention("Nothing on the desk may be left overnight.")).toBe(
    false,
  );
});

// Claude's live answer to the out-of-scope question in the 4.3.0 recheck
const PETS_LIVE =
  "The reference documents don't say anything about bringing a dog (or any pet) to the office. They cover only remote work (equipment allowance, VPN use, how often you can work remotely) and paid vacation and leave.\n\nFor an answer, I'd suggest checking with your manager or HR, or looking for a separate workplace or office policy that covers pets.";

describe("scope sentences next to an abstention", () => {
  const {
    checkAbstention,
    isScope,
  } = require("../../../src/grounding/abstention");

  test("count as part of the abstention", () => {
    expect(checkAbstention({ answer: PETS_LIVE }).sentences).toEqual([
      "The reference documents don't say anything about bringing a dog (or any pet) to the office.",
      "They cover only remote work (equipment allowance, VPN use, how often you can work remotely) and paid vacation and leave.",
    ]);
  });

  test("don't on their own, or with a number", () => {
    expect(isScope("The handbook covers remote work and paid leave.")).toBe(
      true,
    );
    expect(
      checkAbstention({ answer: "They cover only remote work and leave." })
        .sentences,
    ).toEqual([]);
    expect(isScope("They cover 20 days of vacation.")).toBe(false);
    expect(isScope("Employees cover their own travel.")).toBe(false);
  });

  test("the live answer is grounded with both options", () => {
    const t = new CitationTracker({
      allowAbstention: true,
      allowFraming: true,
    }).track(PETS_LIVE, [RETURNS]);
    expect(t.groundednessScore).toBe(1);
    expect(t.hallucinationReport.hallucinationRate).toBe(0);
  });
});

describe("checkAnswer allowFraming", () => {
  test("a correct answer with framing and a referral is grounded", async () => {
    const base = { answer: LAPTOP, sources: [RETURNS], evaluate: false };
    const before = await checkAnswer({ ...base, allowAbstention: true });
    expect(before.unsupported).toEqual([
      "Yes, with some conditions.",
      "A few related points:",
      "For those cases, you would need to check with IT.",
    ]);
    const after = await checkAnswer({
      ...base,
      allowAbstention: true,
      allowFraming: true,
    });
    expect(after.unsupported).toEqual([]);
    expect(after.grounded).toBe(true);
    expect(after.groundedness).toBe(1);
  });

  test("a correct abstention with a referral is grounded", async () => {
    const check = await checkAnswer({
      answer: PETS,
      sources: [RETURNS],
      evaluate: false,
      allowAbstention: true,
      allowFraming: true,
    });
    expect(check.unsupported).toEqual([]);
    expect(check.grounded).toBe(true);
  });

  test("a wrong claim is still unsupported", async () => {
    const check = await checkAnswer({
      answer:
        "Yes, with some conditions. Laptops can be returned within 90 days. Please check with IT.",
      sources: [RETURNS],
      evaluate: false,
      allowFraming: true,
    });
    expect(check.unsupported).toEqual([
      "Laptops can be returned within 90 days.",
    ]);
    expect(check.groundedness).toBe(0);
  });

  test("off by default", async () => {
    const check = await checkAnswer({
      answer: "A few related points: Please check with IT.",
      sources: [RETURNS],
      evaluate: false,
    });
    expect(check.grounded).toBe(false);
  });
});

describe("CitationTracker allowFraming", () => {
  test("classifies framing and leaves it out of the scores", () => {
    const t = new CitationTracker({
      allowAbstention: true,
      allowFraming: true,
    }).track(LAPTOP, [RETURNS]);
    expect(t.groundednessScore).toBe(1);
    expect(t.hallucinationReport.hallucinationRate).toBe(0);
    expect(t.hallucinationReport.summary.framing).toBe(3);
    expect(t.hallucinationReport.summary.abstention).toBe(1);
    expect(
      t.hallucinationReport.sentences
        .filter((s) => s.classification === "framing")
        .map((s) => s.text),
    ).toEqual([
      "Yes, with some conditions.",
      "A few related points:",
      "For those cases, you would need to check with IT.",
    ]);
  });

  test("an answer that only abstains and refers scores 1", () => {
    const t = new CitationTracker({
      allowAbstention: true,
      allowFraming: true,
    }).track(PETS, [RETURNS]);
    expect(t.groundednessScore).toBe(1);
    expect(t.hallucinationReport.hallucinationRate).toBe(0);
  });
});

test("toBeGroundedIn takes allowFraming", () => {
  const opts = { allowAbstention: true };
  expect(toBeGroundedIn(LAPTOP, [RETURNS], opts).pass).toBe(false);
  expect(
    toBeGroundedIn(LAPTOP, [RETURNS], { ...opts, allowFraming: true }).pass,
  ).toBe(true);
});

// Claude's live answers to the out-of-scope question in the 4.3.1 recheck
// (F-032): each scored hallucinationRate 1 on 4.3.1
describe.each([
  "The reference documents don't say anything about bringing a dog (or any pet) to the office. They cover only remote work (equipment allowance, VPN use, how many days you can work remotely) and vacation and leave. For an answer, check with your manager or HR, or look for a separate workplace or pet policy.",
  "The reference documents don't say anything about bringing a dog (or any other pet) to the office. They cover only remote work (home office equipment, VPN use, how often remote work is allowed) and vacation and leave.\n\nTo find out, I'd suggest checking with your manager or HR, or looking for a separate workplace or pet policy that isn't included here.",
  "The reference documents don't say anything about bringing a dog (or any pet) to the office. They only cover remote work (equipment allowance, VPN use, and how many days per week you can work remotely) and vacation and leave.\n\nFor an answer, you'd need to check with your manager or HR, or look for a separate workplace or pets policy that isn't included here.",
])("4.3.1 live answer %#", (answer) => {
  test("is grounded with both options", async () => {
    const t = new CitationTracker({
      allowAbstention: true,
      allowFraming: true,
    }).track(answer, [RETURNS]);
    expect(t.hallucinationReport.hallucinationRate).toBe(0);
    const r = await checkAnswer({
      answer,
      sources: [RETURNS],
      allowAbstention: true,
      allowFraming: true,
    });
    expect(r.grounded).toBe(true);
  });
});

// KolmoPDF's regression pair: the same valid referral in two wordings
// scores alike; a referral that also claims something about the department
// fails. Whether the department fits the question is not judged (see the
// Evaluation page): "Check with payroll." makes no claim either.
describe("referral regression pair", () => {
  const SOURCES = [RETURNS];
  const ABSTAIN =
    "The documents don't say anything about bringing a dog to the office.";
  const score = (referral) =>
    checkAnswer({
      answer: `${ABSTAIN} ${referral}`,
      sources: SOURCES,
      allowAbstention: true,
      allowFraming: true,
    });

  test("two wordings of the same referral score alike", async () => {
    const polite = await score("I'd suggest checking with HR for the answer.");
    const bare = await score("Check with HR.");
    for (const check of [polite, bare]) {
      expect(check).toMatchObject({
        grounded: true,
        groundedness: 1,
        unsupported: [],
      });
    }
  });

  test.each([
    "Check with the HR department.",
    "Ask the legal team.",
    "Please check with the relevant department.",
  ])("a team or department is a referral too: %s", async (referral) => {
    expect((await score(referral)).grounded).toBe(true);
  });

  test("a referral that says what the department does is checked as a claim", async () => {
    const check = await score(
      "Check with facilities, who handle pet requests for the office.",
    );
    expect(check.grounded).toBe(false);
    expect(check.unsupported).toEqual([
      "Check with facilities, who handle pet requests for the office.",
    ]);
  });

  test("whether the department fits is not judged", async () => {
    expect((await score("Check with payroll.")).grounded).toBe(true);
  });
});

// F-028 in the 4.3.3 verification: Claude's correct out-of-scope answer
// summarises what the sources cover, with their numbers. The numbers are
// checked against the sources instead of ruling the sentence out.
describe("a scope sentence with numbers", () => {
  const {
    checkAbstention,
    isScope,
  } = require("../../../src/grounding/abstention");
  const REMOTE = {
    id: "remote-work.docx#0",
    content:
      "Remote work is allowed two days per week with manager approval. The company pays up to 300 euros once for a home office setup. Employees must use the company VPN when working remotely.",
  };
  const VACATION = {
    id: "vacation.md#0",
    content:
      "Full-time employees receive twenty days of paid vacation per year. Expenses over 1000 euros need approval.",
  };
  const SCOPE =
    "They only cover remote work (a one-time home office allowance of up to 300 euros, mandatory VPN use, and remote work of two days per week with manager approval) and paid vacation.";
  const LIVE = `The reference documents don't say anything about bringing a dog (or any pet) to the office. ${SCOPE} For an answer, you'd need to check with your manager or HR, or look for a separate workplace or pet policy.`;

  test("counts when every number is in the sources", () => {
    expect(isScope(SCOPE, [REMOTE, VACATION])).toBe(true);
    expect(isScope("They cover expenses up to 1,000 euros.", [VACATION])).toBe(
      true,
    );
  });

  test("doesn't when a number isn't, or without sources", () => {
    expect(isScope(SCOPE.replace("300", "500"), [REMOTE, VACATION])).toBe(
      false,
    );
    expect(isScope(SCOPE)).toBe(false);
    expect(isScope("Remote work costs 300 euros.", [REMOTE])).toBe(false);
  });

  test("the live answer is grounded; with a wrong number it is not", async () => {
    const opts = { allowAbstention: true, allowFraming: true };
    const right = await checkAnswer({
      answer: LIVE,
      sources: [REMOTE, VACATION],
      ...opts,
    });
    expect(right).toMatchObject({ grounded: true, unsupported: [] });
    const wrong = await checkAnswer({
      answer: LIVE.replace("300", "500"),
      sources: [REMOTE, VACATION],
      ...opts,
    });
    expect(wrong.grounded).toBe(false);
    expect(wrong.unsupported).toEqual([SCOPE.replace("300", "500")]);
    expect(
      checkAbstention({ answer: LIVE, sources: [REMOTE, VACATION] }).sentences,
    ).toHaveLength(2);
  });

  test("CitationTracker agrees", () => {
    const t = new CitationTracker({
      allowAbstention: true,
      allowFraming: true,
    }).track(LIVE, [REMOTE, VACATION]);
    expect(t.hallucinationReport.hallucinationRate).toBe(0);
  });
});

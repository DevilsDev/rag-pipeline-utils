"use strict";

const { checkAnswer } = require("../../../src/grounding/check-answer");
const { repairAnswer } = require("../../../src/grounding/repair-answer");
const {
  LocalModels,
  DEFAULT_CONFIG,
  bestSpan,
} = require("../../../src/grounding/local-models");
const {
  isProse,
  windowsOf,
  partsOf,
} = require("../../../src/grounding/prose-check");
const index = require("../../../src/index");
const evalPackage = require("../../../src/packages/eval");

const SOURCE = {
  id: "bakery",
  content:
    "Marlow Bakery opened in Hull in 1974. Bread is baked before dawn. " +
    "A loaf costs 4 euros. Tomas makes the bread with his own hands. " +
    "Orders for cakes close on Fridays.",
};

/**
 * Models that say what the test wants: `infer` and `answer` give a result for
 * a pair, or undefined for "neutral" and "no answer".
 */
function fakeModels({ infer = () => {}, answer = () => {}, ...extra } = {}) {
  const calls = { inference: [], answers: [] };
  return {
    calls,
    models: ["fake-nli", "fake-qa"],
    async inference(pairs) {
      calls.inference.push(pairs);
      return pairs.map((pair) => ({
        entailment: 0.1,
        contradiction: 0.1,
        ...infer(...pair),
      }));
    },
    async answers(pairs) {
      calls.answers.push(pairs);
      return pairs.map((pair) => ({
        text: "",
        margin: -12,
        ...answer(...pair),
      }));
    },
    ...extra,
  };
}

const ALLOW = { allowAbstention: true, allowFraming: true, evaluate: false };
const check = (answer, localModels, more = {}) =>
  checkAnswer({ answer, sources: [SOURCE], localModels, ...ALLOW, ...more });

describe("checkAnswer with localModels", () => {
  test("is off by default", async () => {
    const result = await check("The bakery opened in Hull.", undefined);
    expect(result.grounded).toBe(true);
    expect(result).not.toHaveProperty("localModels");
  });

  test("leaves a sentence as it is when the models have nothing to say", async () => {
    const result = await check("The bakery opened in Hull.", fakeModels());
    expect(result).toMatchObject({
      grounded: true,
      localModels: {
        used: true,
        verdicts: [],
        models: ["fake-nli", "fake-qa"],
      },
    });
  });

  test("flags a sentence that a passage contradicts and none entails", async () => {
    const answer = "The bakery opened in Hull. Bread is baked before dawn.";
    const models = (scores) =>
      fakeModels({
        infer: (_, sentence) =>
          sentence.startsWith("Bread") ? scores : undefined,
      });
    const result = await check(answer, models({ contradiction: 0.95 }));
    expect(result).toMatchObject({
      grounded: false,
      groundedness: 0.5,
      unsupported: ["Bread is baked before dawn."],
      localModels: {
        verdicts: [
          {
            sentence: "Bread is baked before dawn.",
            verdict: "unsupported",
            decidedBy: "inference",
            sourceId: "bakery",
          },
        ],
      },
    });
    for (const scores of [
      { contradiction: 0.7 },
      { contradiction: 0.95, entailment: 0.6 },
    ]) {
      expect((await check(answer, models(scores))).grounded).toBe(true);
    }
  });

  test("supports a paraphrase, but not one with another number", async () => {
    const models = fakeModels({ infer: () => ({ entailment: 0.97 }) });
    const right = "Ovens are lit while customers still sleep.";
    expect((await check(right, undefined)).grounded).toBe(false);
    expect(await check(right, models)).toMatchObject({
      grounded: true,
      groundedness: 1,
      localModels: {
        verdicts: [{ verdict: "supported", decidedBy: "inference" }],
      },
    });
    const wrong = "Ovens are lit while 30 customers still sleep.";
    expect((await check(wrong, models)).unsupported).toEqual([wrong]);
  });

  describe('"the documents don\'t say"', () => {
    const question = "Who bakes the bread?";
    const gap = "The documents don't say who bakes the bread.";
    const answer = () => ({ text: "Tomas", margin: 9 });

    test("is unsupported when the question has an answer there", async () => {
      const result = await check(gap, fakeModels({ answer }), { question });
      expect(result).toMatchObject({
        grounded: false,
        groundedness: 0,
        unsupported: [gap],
        abstention: {
          sentences: [],
          contradicted: [gap],
          verdict: "unneeded_abstention",
        },
      });
    });

    test("stands when there is none, or a weak one", async () => {
      for (const margin of [-12, 3]) {
        const weak = fakeModels({ answer: () => ({ text: "Tomas", margin }) });
        expect((await check(gap, weak, { question })).grounded).toBe(true);
      }
    });

    test("needs a clearer answer for a yes or no, and without a shared word", async () => {
      const grounded = async (question, gap, text, margin) => {
        const models = fakeModels({ answer: () => ({ text, margin }) });
        return (await check(gap, models, { question })).grounded;
      };
      const yesNo = [
        "Is bread sold at noon?",
        "The documents don't say whether bread is sold at noon.",
        "before dawn",
      ];
      expect(await grounded(...yesNo, 7)).toBe(true);
      expect(await grounded(...yesNo, 9)).toBe(false);
      const elsewhere = [
        "Why is the shop quiet?",
        "The documents don't say why the shop is quiet.",
        "before dawn",
      ];
      expect(await grounded(...elsewhere, 9)).toBe(true);
      expect(await grounded(...elsewhere, 11)).toBe(false);
    });

    test.each([
      ["When do lessons start?", "when lessons start", "with Tomas", true],
      ["When do lessons start?", "when lessons start", "before dawn", false],
      ["Who gives lessons?", "who gives lessons", "4 euros", true],
      ["Who gives lessons?", "who gives lessons", "Tomas", false],
    ])("%s %s: %s", async (question, topic, text, grounded) => {
      const models = fakeModels({ answer: () => ({ text, margin: 12 }) });
      const result = await check(`The documents don't say ${topic}.`, models, {
        question,
      });
      expect(result.grounded).toBe(grounded);
    });

    test("needs a quantity where the question asks for one", async () => {
      const asked = { question: "How much do lessons cost?" };
      const say = "The documents don't say how much lessons cost.";
      const found = (text) =>
        fakeModels({ answer: () => ({ text, margin: 12 }) });
      expect((await check(say, found("his own hands"), asked)).grounded).toBe(
        true,
      );
      expect((await check(say, found("4 euros"), asked)).grounded).toBe(false);
    });

    test("is asked about without a question too", async () => {
      const models = fakeModels({ answer });
      expect((await check(gap, models)).grounded).toBe(false);
      expect(models.calls.answers[0][0][0]).toMatch(/^Who bakes the bread\?$/i);
    });

    test("is unsupported anyway without allowAbstention", async () => {
      const models = fakeModels({ answer });
      const result = await check(gap, models, {
        question,
        allowAbstention: false,
      });
      expect(result.unsupported).toEqual([gap]);
      expect(models.calls.answers).toEqual([]);
    });
  });

  describe("another answer than the documents give", () => {
    /** Finds `inSource` in the documents, and `inAnswer` in the sentence. */
    const finds = (inSource, inAnswer, scores) =>
      fakeModels({
        infer: () => scores,
        answer: (_, passage) =>
          passage.length > 100
            ? { text: inSource, margin: 12 }
            : inAnswer && { text: inAnswer, margin: 8 },
      });
    const source = {
      id: "museum",
      content:
        "The museum charges 12 euros at the gate and 9 euros online. It opens daily " +
        "at ten. It owns 6,000 clocks, of which 400 are on show. " +
        "Basic members pay 9 euros, and Premium members get in first. " +
        "The roof garden is open on Fridays. Basic members pay 5 euros for a " +
        "tour. Premium members pay 7 euros for a tour. Guided tours run for 14 days in May.",
    };
    const ask = (question, answer, models) =>
      check(answer, models, { question, sources: [source] });

    test.each([
      // [question, answer, found in the documents, in the answer, scores, grounded]
      [
        "How many clocks are on show?",
        "About 6,000 clocks are on show.",
        "400",
        "6,000",
        { entailment: 0.9 },
        false,
      ],
      [
        "What does a ticket cost at the gate?",
        "At the gate the museum charges 12 euros.",
        "12 euros",
        "12 euros",
        {},
        true,
      ],
      // Not an answer to the question
      [
        "What does a ticket cost at the gate?",
        "The museum opens daily at ten.",
        "12 euros",
        "",
        {},
        true,
      ],
      // Another case, and another thing that the documents name
      [
        "What does a ticket cost?",
        "For members, the museum charges 9 euros.",
        "12 euros",
        "9 euros",
        {},
        true,
      ],
      [
        "What does a ticket cost?",
        "The museum lets Basic members pay 9 euros.",
        "12 euros",
        "9 euros",
        {},
        true,
      ],
      [
        "How long do tours run?",
        "Guided tours run for two weeks in May.",
        "14 days",
        "two weeks",
        {},
        true,
      ],
      [
        "When is the roof garden open?",
        "The roof garden is open daily.",
        "Fridays",
        "daily",
        { entailment: 0.9 },
        false,
      ],
      // A source states it in full
      [
        "What does a tour cost?",
        "Premium members pay 7 euros for a tour.",
        "5 euros",
        "7 euros",
        {},
        true,
      ],
      // Other words can mean the same
      [
        "What is open on Fridays?",
        "The garden of the museum is open.",
        "the terrace",
        "the garden",
        { entailment: 0.9 },
        true,
      ],
      [
        "What is open on Fridays?",
        "The garden of the museum is open.",
        "the terrace",
        "the garden",
        {},
        false,
      ],
      [
        "Is the garden open on Fridays?",
        "The garden of the museum is open.",
        "the terrace",
        "the garden",
        {},
        true,
      ],
    ])("%#: %s %s", async (question, answer, found, own, scores, grounded) => {
      expect((await ask(question, answer, undefined)).grounded).toBe(true);
      const result = await ask(question, answer, finds(found, own, scores));
      expect(result.grounded).toBe(grounded);
      if (!grounded) {
        expect(result.unsupported).toEqual([answer]);
        expect(result.localModels.verdicts[0]).toMatchObject({
          decidedBy: "question",
          sourceId: "museum",
        });
      }
    });
  });

  test("a sentence with the very answer isn't contradicted", async () => {
    const answer = "Bread is baked before dawn.";
    const models = (text) =>
      fakeModels({
        infer: () => ({ contradiction: 0.95 }),
        answer: () => ({ text, margin: 6 }),
      });
    const question = "When is bread baked?";
    const grounded = async (text, more) =>
      (await check(answer, models(text), { question, ...more })).grounded;
    expect(await grounded("before dawn")).toBe(true);
    expect(await grounded("on Fridays")).toBe(false);
    expect(await grounded("before dawn", { question: undefined })).toBe(false);
  });

  test('supports "isn\'t allowed" for "is banned"', async () => {
    const sources = ["Water comes from the brook, and hoses are banned."];
    const models = (entailment) =>
      fakeModels({ infer: () => ({ entailment }) });
    const answer = "Hoses aren't allowed.";
    expect((await check(answer, undefined, { sources })).grounded).toBe(false);
    expect((await check(answer, models(0.97), { sources })).grounded).toBe(
      true,
    );
    expect((await check(answer, models(0.9), { sources })).grounded).toBe(
      false,
    );
  });

  test("doesn't read tables, lists and headings", async () => {
    const models = fakeModels({ infer: () => ({ contradiction: 1 }) });
    for (const content of [
      "| Loaf | Price |\n| --- | --- |\n| Rye | 4 euros |",
      "# Bread\nA rye loaf costs 4 euros.",
      "- A rye loaf costs 4 euros.",
      "Bread:\nA rye loaf costs 4 euros.",
    ]) {
      const result = await check("A rye loaf costs 4 euros.", models, {
        sources: [SOURCE, content],
      });
      expect(result.localModels).toMatchObject({ used: false, verdicts: [] });
    }
    expect(models.calls.inference).toEqual([]);
  });

  test("keeps what the paraphrase check and the judge decided", async () => {
    const answer = "Ovens are lit while customers still sleep.";
    const models = fakeModels({
      infer: () => ({ contradiction: 1, entailment: 0 }),
    });
    const paraphrase = { entailment: async (p) => p.map(() => 0.97) };
    const judge = {
      generate: async () =>
        JSON.stringify({
          verdicts: [{ claim: 1, verdict: "supported", source: "bakery" }],
        }),
    };
    expect((await check(answer, models, { paraphrase })).grounded).toBe(true);
    await check(answer, models, { judge });
    expect(models.calls.inference).toEqual([]);
  });

  test("an empty answer and wrong parameters", async () => {
    const result = await check(" ", fakeModels());
    expect(result.localModels).toEqual({ used: false, verdicts: [] });
    await expect(check("Hi.", {})).rejects.toThrow(/new LocalModels\(\)/);
    await expect(
      check(
        "The bakery opened in Hull.",
        fakeModels({ inference: async () => [] }),
      ),
    ).rejects.toThrow(/localModels\.inference returned 0 results/);
    await expect(
      check(
        "The documents don't say who bakes the bread.",
        fakeModels({ answers: async () => null }),
      ),
    ).rejects.toThrow(/localModels\.answers returned object/);
  });

  test("repairAnswer passes them on", async () => {
    const localModels = fakeModels({
      infer: (_, sentence) =>
        sentence.startsWith("Bread") ? { contradiction: 0.95 } : undefined,
    });
    const { answer } = await repairAnswer({
      answer: "The bakery opened in Hull. Bread is baked before dawn.",
      sources: [SOURCE],
      localModels,
    });
    expect(answer).toBe("The bakery opened in Hull.");
  });
});

describe("passages", () => {
  test("paragraphs only", () => {
    expect(isProse("It opens at ten.\n\nIt closes at six.")).toBe(true);
    expect(
      isProse(
        "A paragraph can go on in the next line, as in many text\nfiles. It ends here.",
      ),
    ).toBe(true);
    for (const text of [
      "1. Open at ten.",
      "(b) Open at ten.",
      "– Open at ten.",
      "Open at ten",
      "Theft: 500 euros.",
      "Opening hours:\nFrom ten to six.",
      "Theft\t500 euros.",
      "Gold cover\n\nIt pays for theft.",
    ]) {
      expect([text, isProse(text)]).toEqual([text, false]);
    }
  });

  test("a window keeps the last sentence that names something", () => {
    expect(
      windowsOf(
        "You can join Active today. It costs 29 euros. It can be paused. It ends in May.",
      ),
    ).toEqual([
      "You can join Active today. It costs 29 euros.",
      "You can join Active today. It costs 29 euros. It can be paused.",
      "You can join Active today. It can be paused. It ends in May.",
    ]);
    expect(windowsOf("It costs 29 euros.")).toEqual(["It costs 29 euros."]);
  });

  test("long sources are split at the end of a sentence", () => {
    const sentence = `Every ${"word ".repeat(98)}ends.`;
    const parts = partsOf(Array(5).fill(sentence).join(" "));
    expect(parts).toHaveLength(3);
    expect(parts.every((p) => p.length <= 1200 && p.endsWith("."))).toBe(true);
  });
});

describe("LocalModels", () => {
  /** transformers.js with a tokenizer of one token per word. */
  function fakeTransformers() {
    const loads = [];
    const words = ["<s>", "</s>"];
    const id = (word) => {
      if (!words.includes(word)) words.push(word);
      return words.indexOf(word);
    };
    const model = (run) =>
      Object.assign(async (inputs) => run(inputs), {
        config: {
          id2label: { 0: "contradiction", 1: "entailment", 2: "neutral" },
        },
        dispose: jest.fn(),
      });
    const nli = model((inputs) => ({
      logits: { tolist: () => inputs.texts.map(() => [2, 0, 0]) },
    }));
    const qa = model(({ input_ids: { data } }) => {
      const tokens = Array.from(data, (n) => words[Number(n)]);
      const at = (word, high) => ({
        data: tokens.map((t) => (t === word ? high : 0)),
      });
      return { start_logits: at("4", 6), end_logits: at("euros", 5) };
    });
    const transformers = {
      env: {},
      AutoTokenizer: {
        async from_pretrained(name) {
          loads.push(name);
          const tokenizer = (text, options) =>
            Array.isArray(text)
              ? { texts: text }
              : {
                  input_ids: {
                    data: [
                      "<s>",
                      ...text.split(" "),
                      "</s>",
                      "</s>",
                      ...options.text_pair.split(" "),
                      "</s>",
                    ].map((w) => BigInt(id(w))),
                  },
                };
          tokenizer.decode = (ids) => ids.map((n) => words[n]).join(" ");
          return tokenizer;
        },
      },
      AutoModelForSequenceClassification: {
        from_pretrained: async (name, options) => {
          loads.push([name, options]);
          return nli;
        },
      },
      AutoModelForQuestionAnswering: {
        from_pretrained: async (name, options) => {
          loads.push([name, options]);
          return qa;
        },
      },
    };
    return { transformers, loads, nli, qa };
  }

  test("loads each model once, when it is needed", async () => {
    const fake = fakeTransformers();
    const models = new LocalModels({
      importTransformers: async () => fake.transformers,
      cacheDir: "/models",
      localFilesOnly: true,
      dtype: undefined,
    });
    expect(models.models).toEqual([
      DEFAULT_CONFIG.inferenceModel,
      DEFAULT_CONFIG.questionModel,
    ]);
    expect(await models.answers([])).toEqual([]);
    expect(fake.loads).toEqual([]);
    const [answer] = await models.answers([
      ["What does it cost?", "A loaf costs 4 euros today"],
    ]);
    expect(answer).toEqual({ text: "4 euros", margin: 11 });
    expect(fake.loads).toEqual([
      DEFAULT_CONFIG.questionModel,
      [DEFAULT_CONFIG.questionModel, { dtype: "q8" }],
    ]);
    const [scores] = await models.inference([["A loaf", "A cake"]]);
    expect(scores.contradiction).toBeCloseTo(0.787, 3);
    expect(scores.entailment).toBeCloseTo(0.107, 3);
    await models.load();
    expect(fake.loads).toHaveLength(4);
    expect(fake.transformers.env).toEqual({
      cacheDir: "/models",
      allowRemoteModels: false,
    });
    await models.dispose();
    expect(fake.nli.dispose).toHaveBeenCalledTimes(1);
    expect(fake.qa.dispose).toHaveBeenCalledTimes(1);
  });

  test("a failed load can be retried", async () => {
    const fake = fakeTransformers();
    let fail = true;
    const models = new LocalModels({
      importTransformers: async () => {
        if (fail) throw new Error("no network");
        return fake.transformers;
      },
    });
    const pairs = [["What does it cost?", "It costs 4 euros"]];
    await expect(models.answers(pairs)).rejects.toThrow("no network");
    fail = false;
    expect(await models.answers(pairs)).toHaveLength(1);
  });

  test("an answer lies in the passage, also with one separator", () => {
    // [CLS] question [SEP] passage [SEP]
    const ids = [101, 7, 102, 8, 9, 102];
    expect(bestSpan(ids, [1, 9, 0, 0, 3, 0], [1, 9, 0, 0, 2, 9])).toEqual({
      margin: 3,
      from: 4,
      to: 4,
    });
  });

  test("is exported from the main and the eval package", () => {
    expect(index.LocalModels).toBe(LocalModels);
    expect(evalPackage.LocalModels).toBe(LocalModels);
  });
});

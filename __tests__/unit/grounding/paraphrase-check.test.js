"use strict";

const { checkAnswer } = require("../../../src/grounding/check-answer");
const {
  ParaphraseChecker,
  DEFAULT_CONFIG,
} = require("../../../src/grounding/paraphrase-model");
const {
  passagesOf,
  closestPassages,
} = require("../../../src/grounding/paraphrase");
const index = require("../../../src/index");
const evalPackage = require("../../../src/packages/eval");

const SOURCE = {
  id: "policy",
  content: "Visitors must present photo identification at the front desk.",
};
const PARAPHRASE = "Guests have to show a picture ID at reception.";

/** A checker that gives `score` to every pair and records the pairs. */
function fakeChecker(score = 0.97, extra = {}) {
  const calls = [];
  return {
    calls,
    model: "fake-nli",
    async entailment(pairs) {
      calls.push(pairs);
      return pairs.map((pair) =>
        typeof score === "function" ? score(pair) : score,
      );
    },
    ...extra,
  };
}

/**
 * A stand-in for @huggingface/transformers: the tokenizer passes the text
 * through, and the model's logits favour `label` for every pair.
 */
function fakeTransformers({ id2label, logits }) {
  const calls = { tokenizer: [], model: [], tokenize: [], run: [] };
  const module = {
    env: {},
    AutoTokenizer: {
      async from_pretrained(name) {
        calls.tokenizer.push(name);
        return (texts, options) => {
          calls.tokenize.push({ texts, options });
          return { texts, pairs: options.text_pair };
        };
      },
    },
    AutoModelForSequenceClassification: {
      async from_pretrained(name, options) {
        calls.model.push({ name, options });
        const model = async (inputs) => {
          calls.run.push(inputs);
          return { logits: { tolist: () => inputs.texts.map(() => logits) } };
        };
        model.config = { id2label };
        model.dispose = jest.fn();
        return model;
      },
    },
  };
  return { module, calls, importer: async () => module };
}

describe("ParaphraseChecker", () => {
  test("loads the default NLI model once and returns entailment probabilities", async () => {
    const fake = fakeTransformers({
      id2label: { 0: "contradiction", 1: "entailment", 2: "neutral" },
      logits: [0, 2, 0],
    });
    const checker = new ParaphraseChecker({
      importTransformers: fake.importer,
    });
    expect(checker.model).toBe("Xenova/nli-deberta-v3-xsmall");
    expect(checker.threshold).toBe(DEFAULT_CONFIG.threshold);

    const scores = await checker.entailment([
      ["premise one", "hypothesis one"],
      ["premise two", "hypothesis two"],
    ]);
    const expected = Math.exp(2) / (Math.exp(2) + 2);
    expect(scores).toHaveLength(2);
    expect(scores[0]).toBeCloseTo(expected, 6);
    await checker.entailment([["p", "h"]]);

    expect(fake.calls.tokenizer).toEqual(["Xenova/nli-deberta-v3-xsmall"]);
    expect(fake.calls.model).toEqual([
      { name: "Xenova/nli-deberta-v3-xsmall", options: { dtype: "q8" } },
    ]);
    expect(fake.calls.tokenize[0]).toEqual({
      texts: ["premise one", "premise two"],
      options: {
        text_pair: ["hypothesis one", "hypothesis two"],
        padding: true,
        truncation: true,
      },
    });
  });

  test("reads the entailment label of a two-label model", async () => {
    const fake = fakeTransformers({
      id2label: { 0: "entailment", 1: "not_entailment" },
      logits: [-3, 3],
    });
    const checker = new ParaphraseChecker({
      importTransformers: fake.importer,
    });
    const [score] = await checker.entailment([["p", "h"]]);
    expect(score).toBeLessThan(0.01);
  });

  test("splits pairs into batches", async () => {
    const fake = fakeTransformers({
      id2label: { 0: "entailment", 1: "not_entailment" },
      logits: [1, 0],
    });
    const checker = new ParaphraseChecker({
      importTransformers: fake.importer,
      batchSize: 2,
    });
    const scores = await checker.entailment(
      Array.from({ length: 5 }, (_, i) => [`p${i}`, `h${i}`]),
    );
    expect(scores).toHaveLength(5);
    expect(fake.calls.run.map((r) => r.texts.length)).toEqual([2, 2, 1]);
  });

  test("rejects a model without an entailment label, and the load can be retried", async () => {
    const fake = fakeTransformers({
      id2label: { 0: "positive", 1: "negative" },
      logits: [0, 0],
    });
    const checker = new ParaphraseChecker({
      importTransformers: fake.importer,
    });
    await expect(checker.entailment([["p", "h"]])).rejects.toMatchObject({
      code: "INVALID_MODEL",
    });
    await expect(checker.entailment([["p", "h"]])).rejects.toMatchObject({
      code: "INVALID_MODEL",
    });
    expect(fake.calls.model).toHaveLength(2);
  });

  test("an option given as undefined keeps its default", () => {
    const checker = new ParaphraseChecker({
      model: undefined,
      threshold: undefined,
    });
    expect(checker.model).toBe(DEFAULT_CONFIG.model);
    expect(checker.threshold).toBe(DEFAULT_CONFIG.threshold);
  });

  test("rejects a threshold outside (0, 1]", () => {
    expect(() => new ParaphraseChecker({ threshold: 0 })).toThrow(TypeError);
    expect(() => new ParaphraseChecker({ threshold: 1.5 })).toThrow(TypeError);
  });

  test("dispose frees the model and the next check loads it again", async () => {
    const fake = fakeTransformers({
      id2label: { 0: "entailment", 1: "not_entailment" },
      logits: [1, 0],
    });
    const checker = new ParaphraseChecker({
      importTransformers: fake.importer,
    });
    await checker.entailment([["p", "h"]]);
    await checker.dispose();
    await checker.entailment([["p", "h"]]);
    expect(fake.calls.model).toHaveLength(2);
  });

  test("without @huggingface/transformers installed, rejects with MISSING_DEPENDENCY", async () => {
    // Not a dev dependency, so the real import fails here.
    await expect(
      new ParaphraseChecker().entailment([["p", "h"]]),
    ).rejects.toMatchObject({
      code: "MISSING_DEPENDENCY",
      message: expect.stringMatching(/npm install @huggingface\/transformers/),
    });
  });

  test("is exported from the main package and the eval package", () => {
    expect(index.ParaphraseChecker).toBe(ParaphraseChecker);
    expect(evalPackage.ParaphraseChecker).toBe(ParaphraseChecker);
  });
});

describe("checkAnswer paraphrase option", () => {
  test("the lexical check alone fails the paraphrase", async () => {
    const check = await checkAnswer({
      answer: PARAPHRASE,
      sources: [SOURCE],
      evaluate: false,
    });
    expect(check.grounded).toBe(false);
    expect(check.paraphrase).toBeUndefined();
  });

  test("supports a paraphrase the model says is entailed", async () => {
    const checker = fakeChecker(0.97);
    const check = await checkAnswer({
      answer: PARAPHRASE,
      sources: [SOURCE],
      evaluate: false,
      paraphrase: checker,
    });
    expect(check.grounded).toBe(true);
    expect(check.groundedness).toBe(1);
    expect(check.unsupported).toEqual([]);
    expect(check.paraphrase).toMatchObject({
      model: "fake-nli",
      threshold: 0.8,
      pairs: 1,
    });
    expect(check.paraphrase.verdicts[0]).toMatchObject({
      sentence: PARAPHRASE,
      verdict: "supported",
      sourceId: "policy",
      lexicalReason: "low_overlap",
      decidedBy: "paraphrase",
      score: 0.97,
    });
    expect(checker.calls[0]).toEqual([[SOURCE.content, PARAPHRASE]]);
  });

  test("keeps a sentence unsupported below the threshold", async () => {
    const check = await checkAnswer({
      answer: PARAPHRASE,
      sources: [SOURCE],
      evaluate: false,
      paraphrase: fakeChecker(0.6),
    });
    expect(check.grounded).toBe(false);
    expect(check.unsupported).toEqual([PARAPHRASE]);
    expect(check.paraphrase.verdicts[0]).toMatchObject({
      verdict: "unsupported",
      decidedBy: "paraphrase",
      score: 0.6,
    });
    expect(check.paraphrase.verdicts[0].reason).toMatch(/best 0\.60/);
  });

  test("uses the checker's own threshold", async () => {
    const check = await checkAnswer({
      answer: PARAPHRASE,
      sources: [SOURCE],
      evaluate: false,
      paraphrase: fakeChecker(0.6, { threshold: 0.5 }),
    });
    expect(check.grounded).toBe(true);
    expect(check.paraphrase.threshold).toBe(0.5);
  });

  test("never asks about a sentence that failed the number check", async () => {
    const checker = fakeChecker(0.99);
    const check = await checkAnswer({
      answer:
        "Visitors must present photo identification at the front desk 3 times.",
      sources: [SOURCE],
      evaluate: false,
      paraphrase: checker,
    });
    expect(check.grounded).toBe(false);
    expect(checker.calls).toEqual([]);
    expect(check.paraphrase.verdicts[0]).toMatchObject({
      lexicalReason: "number_mismatch",
      decidedBy: "lexical",
    });
  });

  test("an entailed sentence whose negation doesn't match its source stays unsupported", async () => {
    const check = await checkAnswer({
      answer: "Guests never have to show a picture ID at reception.",
      sources: [SOURCE],
      evaluate: false,
      paraphrase: fakeChecker(0.99),
    });
    expect(check.grounded).toBe(false);
    expect(check.paraphrase.verdicts[0]).toMatchObject({
      verdict: "unsupported",
      lexicalReason: "polarity_mismatch",
      decidedBy: "lexical",
    });
    expect(check.paraphrase.verdicts[0].reason).toMatch(
      /model said entailed, but the negation/,
    );
  });

  test("an entailed sentence stating a number its source lacks stays unsupported", async () => {
    const check = await checkAnswer({
      answer: "Guests have to show 2 picture IDs at reception.",
      sources: [SOURCE],
      evaluate: false,
      paraphrase: fakeChecker(0.99),
    });
    expect(check.grounded).toBe(false);
    expect(check.paraphrase.verdicts[0].verdict).toBe("unsupported");
  });

  test("leaves lexically supported sentences alone", async () => {
    const checker = fakeChecker(0);
    const check = await checkAnswer({
      answer: SOURCE.content,
      sources: [SOURCE],
      evaluate: false,
      paraphrase: checker,
    });
    expect(check.grounded).toBe(true);
    expect(checker.calls).toEqual([]);
    expect(check.paraphrase.verdicts[0]).toMatchObject({
      verdict: "supported",
      decidedBy: "lexical",
    });
    expect(check.paraphrase.pairs).toBe(0);
  });

  test("the judge rules only on what the paraphrase check left unsupported", async () => {
    const other = "Parking at the venue costs nothing on weekends.";
    const judge = { generate: jest.fn(async () => "[]") };
    const check = await checkAnswer({
      answer: `${PARAPHRASE} ${other}`,
      sources: [SOURCE],
      evaluate: false,
      paraphrase: fakeChecker(([, sentence]) =>
        sentence === PARAPHRASE ? 0.95 : 0.01,
      ),
      judge,
    });
    expect(judge.generate).toHaveBeenCalledTimes(1);
    const prompt = judge.generate.mock.calls[0][0];
    expect(prompt).toContain(other);
    expect(prompt).not.toContain(PARAPHRASE);
    expect(check.judge.verdicts[0]).toMatchObject({
      verdict: "supported",
      decidedBy: "paraphrase",
    });
    expect(check.unsupported).toEqual([other]);
    expect(check.groundedness).toBe(0.5);
  });

  test("the judge is not called when the paraphrase check supports everything", async () => {
    const judge = { generate: jest.fn(async () => "[]") };
    const check = await checkAnswer({
      answer: PARAPHRASE,
      sources: [SOURCE],
      evaluate: false,
      paraphrase: fakeChecker(0.95),
      judge,
    });
    expect(judge.generate).not.toHaveBeenCalled();
    expect(check.judge.calls).toBe(0);
    expect(check.grounded).toBe(true);
  });

  test("an empty answer gets an empty report", async () => {
    const check = await checkAnswer({
      answer: "  ",
      sources: [SOURCE],
      paraphrase: fakeChecker(),
    });
    expect(check.paraphrase).toEqual({
      verdicts: [],
      model: "fake-nli",
      threshold: 0.8,
      pairs: 0,
    });
  });

  test("rejects a paraphrase option without entailment()", async () => {
    await expect(
      checkAnswer({ answer: "x", sources: [SOURCE], paraphrase: true }),
    ).rejects.toThrow(TypeError);
  });

  test("rejects a checker that returns the wrong number of scores", async () => {
    await expect(
      checkAnswer({
        answer: PARAPHRASE,
        sources: [SOURCE],
        evaluate: false,
        paraphrase: { entailment: async () => [] },
      }),
    ).rejects.toThrow(/returned 0 scores for 1 pairs/);
  });
});

describe("passages", () => {
  test("a short source is one passage; a longer one is windows of two sentences", () => {
    expect(passagesOf({ content: "One. Two." }, 2)).toEqual(["One. Two."]);
    expect(passagesOf({ content: "One. Two. Three." }, 2)).toEqual([
      "One. Two.",
      "Two. Three.",
    ]);
  });

  test("the passages sharing the most words come first", () => {
    const doc = { id: "d" };
    const words = (text) => new Set(text.toLowerCase().match(/\w+/g));
    const passages = [
      "The cafe opens at noon.",
      "Parking is free for visitors.",
      "Visitors get free parking and coffee.",
    ].map((text) => ({ doc, text, words: words(text) }));
    const picked = closestPassages("Free parking for visitors", passages, 2);
    expect(picked.map((p) => p.text)).toEqual([
      "Parking is free for visitors.",
      "Visitors get free parking and coffee.",
    ]);
  });
});

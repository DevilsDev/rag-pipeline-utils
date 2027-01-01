'use strict';

/**
 * The two small models behind checkAnswer's `localModels` option, run on this
 * machine through transformers.js:
 *
 * - a natural language inference (NLI) model, the one ParaphraseChecker uses,
 *   says whether a passage entails or contradicts a sentence;
 * - a question answering model finds the answer to a question in a passage,
 *   or that the passage has none.
 *
 * @huggingface/transformers is an optional peer, loaded on the first check
 * and not on import. This file is not part of the ./edge entry; there, pass
 * any object with `inference` and `answers` methods.
 */

const { missingPeer } = require('../utils/optional-peer');
const {
  ParaphraseChecker,
  DEFAULT_CONFIG: NLI_CONFIG,
} = require('./paraphrase-model');

const TRANSFORMERS_HINT =
  'LocalModels: the local models need @huggingface/transformers, ' +
  'an optional peer dependency. Run `npm install @huggingface/transformers` in your project.';

/**
 * Default configuration for LocalModels.
 * @type {Object}
 */
const DEFAULT_CONFIG = {
  inferenceModel: NLI_CONFIG.model,
  questionModel: 'onnx-community/tinyroberta-squad2-ONNX',
  dtype: 'q8',
};

// Most tokens of an answer
const LONGEST_ANSWER = 20;

async function importTransformers() {
  try {
    return await import('@huggingface/transformers');
  } catch (error) {
    throw missingPeer(error, '@huggingface/transformers', TRANSFORMERS_HINT);
  }
}

/**
 * The best answer that a model's scores give, and how much better it scores
 * than "no answer", which these models put on the first token.
 * @param {number[]} ids - The tokens of the question and the passage
 * @param {ArrayLike<number>} starts
 * @param {ArrayLike<number>} ends
 * @returns {{margin: number, from: number, to: number}}
 * @private
 */
function bestSpan(ids, starts, ends) {
  const last = ids.length - 1;
  // The passage stands behind the separator that also ends the input, which
  // some models write twice
  let first = ids.indexOf(ids[last]);
  while (first < last && ids[first] === ids[last]) first += 1;
  let best = { score: -Infinity, from: 0, to: 0 };
  for (let from = first; from < last; from += 1) {
    for (let to = from; to < Math.min(from + LONGEST_ANSWER, last); to += 1) {
      const score = starts[from] + ends[to];
      if (score > best.score) best = { score, from, to };
    }
  }
  return {
    margin: best.score - starts[0] - ends[0],
    from: best.from,
    to: best.to,
  };
}

/**
 * Two small local models for checkAnswer's `localModels` option: about
 * 180 MB together as q8, downloaded once and cached. Create one and reuse it:
 * the models load on the first check that needs them.
 *
 * @example
 * const localModels = new LocalModels();
 * const check = await checkAnswer({ question, answer, sources, localModels });
 * check.localModels.verdicts; // what the models changed, and why
 */
class LocalModels {
  /**
   * @param {Object} [options]
   * @param {string} [options.inferenceModel='Xenova/nli-deberta-v3-xsmall'] -
   *   A text-classification NLI model on the Hugging Face Hub with ONNX
   *   weights and "entailment" and "contradiction" labels, or a local path
   * @param {string} [options.questionModel='onnx-community/tinyroberta-squad2-ONNX'] -
   *   A question-answering model trained on questions without an answer too
   *   (SQuAD 2), with ONNX weights, or a local path
   * @param {string} [options.dtype='q8'] - Weights to load: 'fp32', 'fp16', 'q8', 'q4'
   * @param {string} [options.cacheDir] - Where downloaded models are kept, as
   *   for ParaphraseChecker
   * @param {boolean} [options.localFilesOnly=false] - Never download; use
   *   only models already in the cache or at a local path
   * @param {(name: string) => Promise<any>} [options.importTransformers] - Loads the library; for tests
   */
  constructor(options = {}) {
    const { importTransformers: importer, ...config } = options;
    // An option left undefined keeps its default
    const given = Object.fromEntries(
      Object.entries(config).filter(([, value]) => value !== undefined),
    );
    this.config = { ...DEFAULT_CONFIG, ...given };
    this._importTransformers = importer || importTransformers;
    const { inferenceModel, dtype, cacheDir, localFilesOnly } = this.config;
    this._nli = new ParaphraseChecker({
      model: inferenceModel,
      dtype,
      cacheDir,
      localFilesOnly,
      importTransformers: this._importTransformers,
    });
    this._loaded = null;
  }

  /** @returns {string[]} The names of both models */
  get models() {
    return [this.config.inferenceModel, this.config.questionModel];
  }

  /**
   * Load both models (downloading them the first time). Checks load what they
   * need; call it yourself to download ahead of time.
   * @returns {Promise<void>}
   */
  async load() {
    await Promise.all([this._nli.load(), this._questions()]);
  }

  /** The question answering model and its tokenizer. @private */
  _questions() {
    if (!this._loaded) {
      this._loaded = (async () => {
        const transformers = await this._importTransformers();
        const { questionModel, dtype, cacheDir, localFilesOnly } = this.config;
        if (cacheDir && transformers.env) transformers.env.cacheDir = cacheDir;
        if (localFilesOnly && transformers.env) {
          transformers.env.allowRemoteModels = false;
        }
        const [tokenizer, model] = await Promise.all([
          transformers.AutoTokenizer.from_pretrained(questionModel),
          transformers.AutoModelForQuestionAnswering.from_pretrained(
            questionModel,
            { dtype },
          ),
        ]);
        return { tokenizer, model };
      })();
      this._loaded.catch(() => {
        this._loaded = null; // a failed load can be retried
      });
    }
    return this._loaded;
  }

  /**
   * How likely each premise is to entail and to contradict its hypothesis.
   *
   * @param {Array<[string, string]>} pairs - [premise (source passage),
   *   hypothesis (answer sentence)]
   * @returns {Promise<Array<{entailment: number, contradiction: number}>>}
   */
  async inference(pairs) {
    return this._nli.inference(pairs);
  }

  /**
   * The best answer to each question in its passage. A `margin` above 0 says
   * that the model prefers it to "no answer".
   *
   * @param {Array<[string, string]>} pairs - [question, passage]
   * @returns {Promise<Array<{text: string, margin: number}>>}
   */
  async answers(pairs) {
    if (!Array.isArray(pairs) || pairs.length === 0) return [];
    const { tokenizer, model } = await this._questions();
    const found = [];
    // One by one: with q8 weights, the scores of a pair depend on its batch
    for (const [question, passage] of pairs) {
      const inputs = tokenizer(String(question ?? ''), {
        text_pair: String(passage ?? ''),
        truncation: true,
        max_length: 512,
      });
      const { start_logits: starts, end_logits: ends } = await model(inputs);
      const ids = Array.from(inputs.input_ids.data, Number);
      const { margin, from, to } = bestSpan(ids, starts.data, ends.data);
      const text = tokenizer.decode(ids.slice(from, to + 1), {
        skip_special_tokens: true,
      });
      found.push({ text: text.trim(), margin });
    }
    return found;
  }

  /** Free both models. The next check loads them again. */
  async dispose() {
    const pending = this._loaded;
    this._loaded = null;
    const loaded = pending && (await pending.catch(() => null));
    await Promise.all([this._nli.dispose(), loaded?.model?.dispose?.()]);
  }
}

module.exports = { LocalModels, DEFAULT_CONFIG, bestSpan };

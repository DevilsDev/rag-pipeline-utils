'use strict';

/**
 * A small natural language inference (NLI) model run on this machine through
 * transformers.js, for checkAnswer's `paraphrase` option: it says how likely
 * a passage of a source is to entail a sentence of the answer, so a correct
 * paraphrase with little word overlap can be supported without an LLM judge
 * or an API key.
 *
 * @huggingface/transformers is an optional peer, loaded on the first check
 * and not on import, as for TransformersEmbedder. This file is not part of
 * the ./edge entry; there, pass any object with an `entailment` method.
 */

const { missingPeer } = require('../utils/optional-peer');

const TRANSFORMERS_HINT =
  'ParaphraseChecker: the local paraphrase check needs @huggingface/transformers, ' +
  'an optional peer dependency. Run `npm install @huggingface/transformers` in your project.';

/**
 * Default configuration for ParaphraseChecker.
 * @type {Object}
 */
const DEFAULT_CONFIG = {
  model: 'Xenova/nli-deberta-v3-xsmall',
  dtype: 'q8',
  threshold: 0.8,
  batchSize: 16,
};

// import() works with the ESM and CommonJS builds of transformers.js
async function importTransformers() {
  try {
    return await import('@huggingface/transformers');
  } catch (error) {
    throw missingPeer(error, '@huggingface/transformers', TRANSFORMERS_HINT);
  }
}

/**
 * The index of a label in a model's config, or -1.
 * @private
 */
function labelIndex(config, names) {
  const labels = (config && config.id2label) || {};
  const found = Object.entries(labels).find(([, label]) =>
    names.includes(String(label).toLowerCase()),
  );
  return found ? Number(found[0]) : -1;
}

/**
 * The index of the "entailment" label in a model's config.
 * @param {Object} config - The model config (id2label)
 * @param {string} model - Model name, for the error message
 * @returns {number}
 * @private
 */
function entailmentIndex(config, model) {
  const index = labelIndex(config, ['entailment', 'entailed']);
  if (index >= 0) return index;
  const labels = (config && config.id2label) || {};
  const err = new Error(
    `ParaphraseChecker: model "${model}" has no "entailment" label ` +
      `(labels: ${Object.values(labels).join(', ') || 'none'}). Use an NLI model.`,
  );
  err.code = 'INVALID_MODEL';
  throw err;
}

/** Softmax of one row of logits. @private */
function softmax(row) {
  const max = Math.max(...row);
  const exps = row.map((x) => Math.exp(x - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((x) => x / sum);
}

/**
 * Local paraphrase check for checkAnswer: an NLI cross-encoder (by default
 * Xenova/nli-deberta-v3-xsmall: about 96 MB as q8 with its tokenizer,
 * downloaded once and cached) that scores whether a source passage entails an answer sentence.
 * Create one and reuse it: the model loads on the first check.
 *
 * @example
 * const paraphrase = new ParaphraseChecker();
 * const check = await checkAnswer({ answer, sources, paraphrase });
 * check.paraphrase.verdicts; // which sentences the model supported
 */
class ParaphraseChecker {
  /**
   * @param {Object} [options]
   * @param {string} [options.model='Xenova/nli-deberta-v3-xsmall'] - A
   *   text-classification NLI model on the Hugging Face Hub with ONNX weights
   *   and an "entailment" label, or a local path
   * @param {string} [options.dtype='q8'] - Weights to load: 'fp32', 'fp16', 'q8', 'q4'
   * @param {number} [options.threshold=0.8] - Entailment probability, 0..1,
   *   from which a sentence counts as supported
   * @param {number} [options.batchSize=16] - Pairs per model call
   * @param {string} [options.cacheDir] - Where downloaded models are kept.
   *   By default transformers.js uses `node_modules/@huggingface/transformers/.cache`,
   *   one copy per project; point it outside `node_modules` to share it or cache it in CI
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
    const t = this.config.threshold;
    if (typeof t !== 'number' || !(t > 0 && t <= 1)) {
      throw new TypeError('threshold must be a number above 0 and at most 1');
    }
    this._importTransformers = importer || importTransformers;
    this._loaded = null;
  }

  /** @returns {string} The model name */
  get model() {
    return this.config.model;
  }

  /** @returns {number} The entailment probability a sentence needs */
  get threshold() {
    return this.config.threshold;
  }

  /**
   * Load the model (downloading it the first time). Called by the first
   * check; call it yourself to download ahead of time.
   * @returns {Promise<void>}
   */
  async load() {
    if (!this._loaded) {
      this._loaded = (async () => {
        const transformers = await this._importTransformers();
        if (this.config.cacheDir && transformers.env) {
          transformers.env.cacheDir = this.config.cacheDir;
        }
        if (this.config.localFilesOnly && transformers.env) {
          transformers.env.allowRemoteModels = false;
        }
        const [tokenizer, model] = await Promise.all([
          transformers.AutoTokenizer.from_pretrained(this.config.model),
          transformers.AutoModelForSequenceClassification.from_pretrained(
            this.config.model,
            { dtype: this.config.dtype },
          ),
        ]);
        return {
          tokenizer,
          model,
          entailment: entailmentIndex(model.config, this.config.model),
          contradiction: labelIndex(model.config, [
            'contradiction',
            'contradicted',
          ]),
        };
      })();
      this._loaded.catch(() => {
        this._loaded = null; // a failed load can be retried
      });
    }
    await this._loaded;
  }

  /**
   * The probability that each premise entails its hypothesis.
   *
   * @param {Array<[string, string]>} pairs - [premise (source passage),
   *   hypothesis (answer sentence)]
   * @returns {Promise<number[]>} One probability, 0..1, per pair
   */
  async entailment(pairs) {
    return (await this.inference(pairs)).map((score) => score.entailment);
  }

  /**
   * The same with the probability that the premise contradicts the
   * hypothesis: 0 for a model without a "contradiction" label.
   *
   * @param {Array<[string, string]>} pairs
   * @returns {Promise<Array<{entailment: number, contradiction: number}>>}
   */
  async inference(pairs) {
    if (!Array.isArray(pairs) || pairs.length === 0) return [];
    await this.load();
    const { tokenizer, model, entailment, contradiction } = await this._loaded;
    const scores = [];
    const size = Math.max(1, Math.floor(this.config.batchSize) || 1);
    for (let from = 0; from < pairs.length; from += size) {
      const batch = pairs.slice(from, from + size);
      const inputs = tokenizer(
        batch.map(([premise]) => String(premise ?? '')),
        {
          text_pair: batch.map(([, hypothesis]) => String(hypothesis ?? '')),
          padding: true,
          truncation: true,
        },
      );
      const { logits } = await model(inputs);
      for (const row of logits.tolist()) {
        const all = softmax(row);
        scores.push({
          entailment: all[entailment],
          contradiction: all[contradiction] ?? 0,
        });
      }
    }
    return scores;
  }

  /** Free the model. The next check loads it again. */
  async dispose() {
    const pending = this._loaded;
    this._loaded = null;
    const loaded = pending && (await pending.catch(() => null));
    await loaded?.model?.dispose?.();
  }
}

module.exports = { ParaphraseChecker, DEFAULT_CONFIG };

'use strict';

/**
 * Path: /src/reranker/cross-encoder-reranker.js
 * Description: Local cross-encoder reranker run through transformers.js
 *
 * A cross-encoder reads the query and a passage together and scores how
 * well the passage answers the query, which ranks more accurately than
 * comparing two separately computed embeddings. The model runs on this
 * machine: no API key, and no text leaves the process.
 *
 * @huggingface/transformers is an optional peer, loaded on the first rerank
 * and not on import, as for TransformersEmbedder and ParaphraseChecker. This
 * file is not part of the ./edge entry.
 */

const { EventEmitter } = require('events');
const { missingPeer } = require('../utils/optional-peer');
const { throwIfAborted } = require('../connectors/connector-utils');

const TRANSFORMERS_HINT =
  'CrossEncoderReranker: the local reranker needs @huggingface/transformers, ' +
  'an optional peer dependency. Run `npm install @huggingface/transformers` in your project.';

/**
 * Default configuration for CrossEncoderReranker.
 * @type {Object}
 */
const DEFAULT_CONFIG = {
  model: 'Xenova/ms-marco-MiniLM-L-6-v2',
  dtype: 'q8',
  batchSize: 16,
  maxLength: 512,
};

// import() works with the ESM and CommonJS builds of transformers.js
async function importTransformers() {
  try {
    return await import('@huggingface/transformers');
  } catch (error) {
    throw missingPeer(error, '@huggingface/transformers', TRANSFORMERS_HINT);
  }
}

/** @private */
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/**
 * How a model's output becomes a relevance score, from its config: one
 * logit (MS MARCO cross-encoders, BGE, mxbai, Jina) goes through a sigmoid;
 * two or more labels take the probability of the relevant one.
 *
 * @param {Object} config - The model config (id2label)
 * @returns {(row: number[]) => number} Score, 0..1, from one row of logits
 * @private
 */
function scorer(config) {
  const labels = Object.entries((config && config.id2label) || {});
  if (labels.length <= 1) return (row) => sigmoid(row[0]);
  const match = labels.find(([, name]) =>
    /^(relevant|entailment|label_1|1|yes|true)$/i.test(String(name)),
  );
  const index = match ? Number(match[0]) : labels.length - 1;
  return (row) => {
    const max = Math.max(...row);
    const exps = row.map((x) => Math.exp(x - max));
    const sum = exps.reduce((a, b) => a + b, 0);
    return exps[index] / sum;
  };
}

/** The text of a document, as the other rerankers read it. @private */
const textOf = (doc) =>
  doc && typeof doc === 'object'
    ? String(doc.content ?? doc.text ?? '')
    : String(doc ?? '');

/**
 * Reranks documents with a cross-encoder run on this machine (by default
 * Xenova/ms-marco-MiniLM-L-6-v2, about 23 MB as q8, downloaded once and
 * cached). Implements the reranker contract: rerank(query, documents,
 * options). Create one and reuse it: the model loads on the first rerank.
 *
 * Rerank more candidates than you keep: retrieve 20 to 50 passages and ask
 * for the top 3 to 5, so passages the retriever ranked low can move up.
 *
 * @example
 * const reranker = new CrossEncoderReranker();
 * const candidates = await retriever.retrieve({ query, topK: 30 });
 * const top = await reranker.rerank(query, candidates, { topK: 5 });
 * top[0].relevanceScore; // 0..1
 *
 * @extends EventEmitter
 */
class CrossEncoderReranker extends EventEmitter {
  /**
   * @param {Object} [options]
   * @param {string} [options.model='Xenova/ms-marco-MiniLM-L-6-v2'] - A
   *   cross-encoder (text-classification model scoring query and passage
   *   pairs) on the Hugging Face Hub with ONNX weights, or a local path
   * @param {string} [options.dtype='q8'] - Weights to load: 'fp32', 'fp16', 'q8', 'q4'
   * @param {number} [options.batchSize=16] - Query and passage pairs per model call
   * @param {number} [options.maxLength=512] - Tokens per pair; a longer
   *   passage is cut at the end
   * @param {number} [options.minScore] - Leave out documents scoring below
   *   this, 0..1
   * @param {string} [options.cacheDir] - Where downloaded models are kept.
   *   By default transformers.js uses `node_modules/@huggingface/transformers/.cache`,
   *   one copy per project; point it outside `node_modules` to share it or cache it in CI
   * @param {boolean} [options.localFilesOnly=false] - Never download; use
   *   only models already in the cache or at a local path
   * @param {(name: string) => Promise<any>} [options.importTransformers] - Loads the library; for tests
   */
  constructor(options = {}) {
    super();
    const { importTransformers: importer, ...config } = options;
    // An option left undefined keeps its default
    const given = Object.fromEntries(
      Object.entries(config).filter(([, value]) => value !== undefined),
    );
    this.config = { ...DEFAULT_CONFIG, ...given };
    const { batchSize, maxLength, minScore } = this.config;
    if (!(Number.isInteger(batchSize) && batchSize > 0)) {
      throw new TypeError(
        'CrossEncoderReranker: batchSize must be a positive integer',
      );
    }
    if (!(Number.isInteger(maxLength) && maxLength > 0)) {
      throw new TypeError(
        'CrossEncoderReranker: maxLength must be a positive integer',
      );
    }
    if (
      minScore !== undefined &&
      !(typeof minScore === 'number' && minScore >= 0 && minScore <= 1)
    ) {
      throw new TypeError(
        'CrossEncoderReranker: minScore must be a number from 0 to 1',
      );
    }
    this._importTransformers = importer || importTransformers;
    this._loaded = null;
  }

  /** @returns {string} The model name */
  get model() {
    return this.config.model;
  }

  /**
   * Load the model (downloading it the first time). Called by the first
   * rerank; call it yourself to download ahead of time.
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
        return { tokenizer, model, score: scorer(model.config) };
      })();
      this._loaded.catch(() => {
        this._loaded = null; // a failed load can be retried
      });
    }
    await this._loaded;
  }

  /**
   * Relevance of each passage to the query.
   *
   * @param {string} query - The search query
   * @param {string[]} passages - Passage texts
   * @param {Object} [options]
   * @param {AbortSignal} [options.signal] - Checked before each batch
   * @returns {Promise<number[]>} One score, 0..1, per passage
   */
  async score(query, passages, options = {}) {
    const { signal } = options;
    throwIfAborted(signal);
    if (!Array.isArray(passages) || passages.length === 0) return [];
    await this.load();
    throwIfAborted(signal);
    const { tokenizer, model, score } = await this._loaded;
    const scores = [];
    const size = this.config.batchSize;
    for (let from = 0; from < passages.length; from += size) {
      throwIfAborted(signal);
      const batch = passages.slice(from, from + size);
      const inputs = tokenizer(
        batch.map(() => String(query ?? '')),
        {
          text_pair: batch.map((p) => String(p ?? '')),
          padding: true,
          truncation: true,
          max_length: this.config.maxLength,
        },
      );
      const { logits } = await model(inputs);
      for (const row of logits.tolist()) scores.push(score(row));
    }
    return scores;
  }

  /**
   * Rerank documents by the cross-encoder's relevance score.
   *
   * @template {object} T
   * @param {string} query - The search query
   * @param {Array<T|string>} documents - Documents to rerank (a string
   *   becomes `{ text }`)
   * @param {object} [options]
   * @param {number} [options.topK] - Maximum number of results to return
   * @param {AbortSignal} [options.signal] - Checked before each batch
   * @returns {Promise<Array<T & { relevanceScore: number }>>} Reranked
   *   documents, best first, with .relevanceScore (0..1)
   */
  async rerank(query, documents, options = {}) {
    const { topK, signal } = options;
    throwIfAborted(signal);
    if (!Array.isArray(documents) || documents.length === 0) return [];
    const limit = topK ?? documents.length;

    const scores = await this.score(query, documents.map(textOf), { signal });
    const { minScore } = this.config;
    const ranked = documents
      .map((doc, originalIndex) => ({
        doc,
        score: scores[originalIndex],
        originalIndex,
      }))
      .filter(({ score }) => minScore === undefined || score >= minScore)
      // Best first; ties keep the retriever's order
      .sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex);

    const results = ranked.slice(0, limit).map(({ doc, score }) => {
      const result =
        doc && typeof doc === 'object' ? { ...doc } : { text: String(doc) };
      result.relevanceScore = score;
      return result;
    });

    this.emit('reranked', { count: results.length, topK: limit });
    return results;
  }

  /** Free the model. The next rerank loads it again. */
  async dispose() {
    const pending = this._loaded;
    this._loaded = null;
    const loaded = pending && (await pending.catch(() => null));
    await loaded?.model?.dispose?.();
  }
}

module.exports = { CrossEncoderReranker, DEFAULT_CONFIG };

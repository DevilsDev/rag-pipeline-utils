'use strict';

const { BaseConnector } = require('./base-connector');
const { throwIfAborted } = require('./connector-utils');
const { componentCacheKey } = require('../cache/component-keys');
const { missingPeer } = require('../utils/optional-peer');

const TRANSFORMERS_HINT =
  'TransformersEmbedder: local embeddings need @huggingface/transformers, an ' +
  'optional peer dependency. Run `npm install @huggingface/transformers` in your project.';

/**
 * Default configuration for the transformers.js embedder.
 * @type {Object}
 */
const DEFAULT_CONFIG = {
  model: 'Xenova/all-MiniLM-L6-v2',
  dtype: 'q8',
  pooling: 'mean',
  normalize: true,
  queryPrefix: '',
  documentPrefix: '',
};

// @huggingface/transformers is an optional peer and loads on the first
// embed, not on import. import() works with its ESM and CommonJS builds.
async function importTransformers() {
  try {
    return await import('@huggingface/transformers');
  } catch (error) {
    throw missingPeer(error, '@huggingface/transformers', TRANSFORMERS_HINT);
  }
}

/**
 * Sentence embeddings computed on this machine with transformers.js: no API
 * key, and nothing leaves the machine once the model is downloaded (about
 * 23 MB for the default, cached after the first run). Unlike the TF-IDF
 * LocalEmbedder it matches meaning, not only shared words, and needs no
 * training on your documents, so it works with any vector store.
 * @extends BaseConnector
 */
class TransformersEmbedder extends BaseConnector {
  /**
   * @param {Object} [options]
   * @param {string} [options.model='Xenova/all-MiniLM-L6-v2'] - A feature-extraction
   *   model on the Hugging Face Hub with ONNX weights, or a local path
   * @param {string} [options.dtype='q8'] - Weights to load: 'fp32', 'fp16', 'q8', 'q4'
   * @param {'mean'|'cls'|'none'} [options.pooling='mean'] - How token vectors become one
   * @param {boolean} [options.normalize=true] - L2-normalize the vectors
   * @param {string} [options.queryPrefix=''] - Text put before queries, for
   *   models trained with one (e5: 'query: ', bge: 'Represent this sentence
   *   for searching relevant passages: ')
   * @param {string} [options.documentPrefix=''] - Text put before documents
   *   (e5: 'passage: ')
   * @param {string} [options.cacheDir] - Where downloaded models are kept
   * @param {boolean} [options.localFilesOnly=false] - Never download; use
   *   only models already in the cache or at a local path
   * @param {(name: string) => Promise<any>} [options.importTransformers] - Loads the library; for tests
   */
  constructor(options = {}) {
    super({ name: 'transformers-embedder', ...options });
    const { importTransformers: importer, ...config } = options;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this._importTransformers = importer || importTransformers;
    this._extractor = null;
    this._dimensions = undefined;
    this.connected = true;
  }

  /**
   * Cache identity for createRagPipeline({ cache }).
   * @param {'embedder'|'llm'} role
   * @returns {string|null}
   */
  getCacheKey(role) {
    if (role !== 'embedder') return null;
    const c = this.config;
    return componentCacheKey('transformers-embed', {
      model: c.model,
      dtype: c.dtype,
      pooling: c.pooling,
      normalize: c.normalize,
      queryPrefix: c.queryPrefix,
      documentPrefix: c.documentPrefix,
    });
  }

  /** @returns {number|undefined} Vector length, once the model has run */
  get dimensions() {
    return this._dimensions;
  }

  /**
   * Load the model (downloading it the first time). Called by the first
   * embed; call it yourself to download ahead of time.
   * @returns {Promise<void>}
   */
  async load() {
    if (!this._extractor) {
      this._extractor = (async () => {
        const transformers = await this._importTransformers();
        if (this.config.cacheDir && transformers.env) {
          transformers.env.cacheDir = this.config.cacheDir;
        }
        if (this.config.localFilesOnly && transformers.env) {
          transformers.env.allowRemoteModels = false;
        }
        return transformers.pipeline('feature-extraction', this.config.model, {
          dtype: this.config.dtype,
        });
      })();
      this._extractor.catch(() => {
        this._extractor = null; // a failed load can be retried
      });
    }
    await this._extractor;
  }

  /**
   * Embed texts in one model call.
   * @param {string[]} texts
   * @param {string} prefix
   * @param {AbortSignal} [signal]
   * @returns {Promise<number[][]>}
   * @private
   */
  async _embedAll(texts, prefix, signal) {
    throwIfAborted(signal);
    await this.load();
    const extractor = await this._extractor;
    throwIfAborted(signal);
    const output = await extractor(
      texts.map((t) => `${prefix}${String(t ?? '')}`),
      { pooling: this.config.pooling, normalize: this.config.normalize },
    );
    const vectors = output.tolist();
    if (vectors[0]) this._dimensions = vectors[0].length;
    return vectors;
  }

  /**
   * Embed a document.
   * @param {string} text
   * @param {Object} [options]
   * @param {AbortSignal} [options.signal] - Cancellation signal
   * @returns {Promise<number[]>}
   */
  async embed(text, options = {}) {
    const [vector] = await this._embedAll(
      [text],
      this.config.documentPrefix,
      options.signal,
    );
    return vector;
  }

  /**
   * Embed a query (with `queryPrefix`, when set).
   * @param {string} query
   * @param {Object} [options]
   * @param {AbortSignal} [options.signal] - Cancellation signal
   * @returns {Promise<number[]>}
   */
  async embedQuery(query, options = {}) {
    const [vector] = await this._embedAll(
      [query],
      this.config.queryPrefix,
      options.signal,
    );
    return vector;
  }

  /**
   * Embed many documents in one model call.
   * @param {string[]} texts
   * @param {Object} [options]
   * @param {AbortSignal} [options.signal] - Cancellation signal
   * @returns {Promise<number[][]>}
   */
  async embedBatch(texts, options = {}) {
    if (!Array.isArray(texts) || texts.length === 0) return [];
    return this._embedAll(texts, this.config.documentPrefix, options.signal);
  }

  /** Free the model. The next embed loads it again. */
  async dispose() {
    const pending = this._extractor;
    this._extractor = null;
    const extractor = pending && (await pending.catch(() => null));
    await extractor?.dispose?.();
  }
}

module.exports = { TransformersEmbedder, DEFAULT_CONFIG };

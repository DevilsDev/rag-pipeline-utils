"use strict";

/**
 * Reranking for `rag-pipeline query --rerank`: the local cross-encoder
 * (CrossEncoderReranker) reranks the passages any search mode found.
 *
 * A reranker can only reorder what it is given, so when the reranker is a
 * cross-encoder (from `--rerank`, or a `cross-encoder` reranker stage in
 * .ragrc.json) the retriever is asked for more passages than `--top-k`,
 * and the reranker keeps the best `--top-k` of them. `--rerank-candidates`
 * sets how many; it works with any configured reranker.
 */

const {
  CrossEncoderReranker,
  DEFAULT_CONFIG,
} = require("../../reranker/cross-encoder-reranker");

/** Passages the retriever returns for the cross-encoder to rerank. */
const DEFAULT_CANDIDATES = 30;

/** A CrossEncoderReranker, from --rerank or a .ragrc.json stage. */
const isCrossEncoder = (reranker) =>
  reranker instanceof CrossEncoderReranker ||
  reranker?.constructor?.name === "CrossEncoderReranker";

/**
 * Check the rerank options.
 * @param {{ rerank?: boolean|string, rerankCandidates?: number }} options
 * @returns {{ model?: string, candidates?: number }|null} The reranking to
 *   apply, or null for none beyond the configured reranker
 */
function resolveRerank({ rerank, rerankCandidates } = {}) {
  if (rerankCandidates !== undefined) {
    if (!(Number.isInteger(rerankCandidates) && rerankCandidates > 0)) {
      throw new Error(
        `--rerank-candidates must be a positive integer, got ${rerankCandidates}.`,
      );
    }
  }
  if (!rerank && rerankCandidates === undefined) return null;
  return {
    ...(rerank && {
      model: typeof rerank === "string" ? rerank : DEFAULT_CONFIG.model,
    }),
    ...(rerankCandidates !== undefined && { candidates: rerankCandidates }),
  };
}

/**
 * Components for a rerank: `--rerank` puts the cross-encoder in place of
 * any configured reranker, and the retriever returns the candidates.
 *
 * @param {object} components - From loadComponents() / applySearchMode()
 * @param {{ model?: string, candidates?: number }|null} rerank - From resolveRerank()
 * @param {number} topK - Passages to keep
 * @returns {object} Components to build the pipeline from
 */
function applyRerank(components, rerank, topK) {
  let reranker = components.reranker;
  if (rerank && rerank.model) {
    reranker = new CrossEncoderReranker({ model: rerank.model });
  }
  if (!reranker) {
    if (rerank && rerank.candidates !== undefined) {
      throw new Error(
        "--rerank-candidates needs a reranker: add --rerank, or a reranker stage to .ragrc.json.",
      );
    }
    return components;
  }
  const candidates =
    rerank && rerank.candidates !== undefined
      ? rerank.candidates
      : isCrossEncoder(reranker)
        ? DEFAULT_CANDIDATES
        : topK;
  const widen = Math.max(candidates, topK);
  const configured = components.retriever;
  const retriever =
    widen === topK
      ? configured
      : {
          retrieve: (request = {}) =>
            configured.retrieve({ ...request, topK: widen }),
        };
  return { ...components, retriever, reranker };
}

module.exports = { DEFAULT_CANDIDATES, resolveRerank, applyRerank };

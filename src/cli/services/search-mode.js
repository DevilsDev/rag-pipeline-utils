"use strict";

/**
 * Search modes for `rag-pipeline query --mode`: the configured retriever is
 * swapped for a keyword (BM25) or hybrid one before the pipeline is built.
 *
 * - `vector` (default): the configured retriever, unchanged.
 * - `bm25`: keyword search over the indexed chunks. The question is not
 *   embedded, so no embedder call is made.
 * - `hybrid`: vector and BM25 results fused with weighted reciprocal rank
 *   fusion (HybridRetriever). Scores are fused RRF scores, not similarities.
 *
 * BM25 reads every chunk from the retriever's list() (file-store, pgvector,
 * Qdrant and Pinecone have one) and indexes them in memory for the query.
 */

const { BM25Search } = require("../../retrieval/bm25-search");
const { HybridRetriever } = require("../../retrieval/hybrid-retriever");

const SEARCH_MODES = ["vector", "bm25", "hybrid"];
const DEFAULT_WEIGHTS = { vector: 1, bm25: 1 };

/**
 * Each side of a hybrid search returns more candidates than topK, so a
 * passage ranked lower by one side can still be lifted by the other.
 */
const hybridCandidates = (topK) => Math.max(topK * 4, 20);

/**
 * Check a mode and its weights.
 * @param {{ mode?: string, vectorWeight?: number, bm25Weight?: number }} options
 * @returns {{ mode: string, weights?: { vector: number, bm25: number } }}
 */
function resolveSearchMode({ mode = "vector", vectorWeight, bm25Weight } = {}) {
  if (!SEARCH_MODES.includes(mode)) {
    throw new Error(
      `Unknown search mode "${mode}"; use one of ${SEARCH_MODES.join(", ")}.`,
    );
  }
  const weighted = vectorWeight !== undefined || bm25Weight !== undefined;
  if (mode !== "hybrid") {
    if (weighted) {
      throw new Error(
        "--vector-weight and --bm25-weight apply only to --mode hybrid.",
      );
    }
    return { mode };
  }
  const weights = {
    vector: vectorWeight ?? DEFAULT_WEIGHTS.vector,
    bm25: bm25Weight ?? DEFAULT_WEIGHTS.bm25,
  };
  for (const [name, w] of Object.entries(weights)) {
    if (!Number.isFinite(w) || w < 0) {
      throw new Error(
        `The ${name} weight must be a number of 0 or more, got ${w}.`,
      );
    }
  }
  if (weights.vector === 0 && weights.bm25 === 0) {
    throw new Error(
      "--vector-weight and --bm25-weight can't both be 0; use --mode vector or --mode bm25 instead.",
    );
  }
  return { mode, weights };
}

/** BM25 over every chunk the retriever lists. */
async function buildBm25(retriever, retrieverName) {
  if (!retriever || typeof retriever.list !== "function") {
    throw new Error(
      `--mode bm25 and --mode hybrid read every indexed chunk, and the "${retrieverName}" ` +
        "retriever can't list them. Use file-store, pgvector, qdrant or pinecone.",
    );
  }
  const documents = await retriever.list();
  const bm25 = new BM25Search();
  bm25.index(Array.isArray(documents) ? documents : []);
  return bm25;
}

/** A retriever-contract wrapper around BM25Search. */
function bm25Retriever(bm25) {
  return {
    async retrieve({ query, topK = 3 } = {}) {
      return bm25.search(query, { k: topK });
    },
  };
}

/**
 * Components for a search mode: the retriever replaced by a BM25 or hybrid
 * one, and (for bm25) the embedder left out so the question isn't embedded.
 *
 * @param {object} components - From loadComponents()
 * @param {{ mode: string, weights?: { vector: number, bm25: number } }} search
 * @returns {Promise<object>} Components to build the pipeline from
 */
async function applySearchMode(components, search) {
  const { mode, weights } = search || { mode: "vector" };
  if (mode === "vector") return components;

  const name = components.names?.retriever || "configured";
  const bm25 = await buildBm25(components.retriever, name);

  if (mode === "bm25") {
    return {
      ...components,
      embedder: undefined,
      retriever: bm25Retriever(bm25),
    };
  }

  const configured = components.retriever;
  // Passages with no similarity at all (score 0 or less) are left out, as
  // `query` leaves them out of vector results, so ranking alone can't lift them
  const vector = {
    async retrieve(request) {
      const results = await configured.retrieve(request);
      return (Array.isArray(results) ? results : []).filter(
        (doc) => !(doc && doc.score <= 0),
      );
    },
  };
  const keyword = bm25Retriever(bm25);
  return {
    ...components,
    retriever: {
      async retrieve(request = {}) {
        const hybrid = new HybridRetriever([
          { retriever: vector, weight: weights.vector, name: "vector" },
          { retriever: keyword, weight: weights.bm25, name: "bm25" },
        ]);
        // HybridRetriever drops a failing side and goes on with the other;
        // a query should fail with that side's error instead of quietly
        // becoming a single-mode search.
        let failure;
        hybrid.on("retrieverError", ({ error }) => {
          failure = failure || error;
        });
        const topK = request.topK || 3;
        let fused;
        try {
          fused = await hybrid.retrieve({
            ...request,
            topK: hybridCandidates(topK),
          });
        } catch (error) {
          throw failure || error;
        }
        if (failure) throw failure;
        return fused.slice(0, topK);
      },
    },
  };
}

module.exports = {
  SEARCH_MODES,
  DEFAULT_WEIGHTS,
  resolveSearchMode,
  applySearchMode,
};

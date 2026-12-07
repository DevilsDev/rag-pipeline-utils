#!/usr/bin/env node
/**
 * Trial for CrossEncoderReranker: which local cross-encoder to ship as the
 * default. On BEIR SciFact (test split, 300 queries), BM25Search retrieves
 * the top N passages for each query, each model reranks them, and the
 * reranked list is scored with the quality benchmark's metrics (nDCG@10,
 * Recall@10, MRR@10). Recall@N is what any reranker of those N can reach.
 *
 * Needs @huggingface/transformers and network access to the Hugging Face
 * Hub the first time (the dataset and models are cached). Behind a proxy,
 * run Node with NODE_USE_ENV_PROXY=1.
 *
 *   node benchmarks/rerank-trial.js [--models=a,b] [--candidates=30] [--max-length=512] [--limit=N] [--json=out.json]
 */

"use strict";

const fs = require("fs");
const os = require("os");
const { performance } = require("perf_hooks");
const { BM25Search } = require("../src/retrieval/bm25-search");
const {
  CrossEncoderReranker,
} = require("../src/reranker/cross-encoder-reranker");
const { loadSciFact } = require("./scifact");
const { evaluateRuns, recallAtK } = require("./metrics");

const DEFAULT_MODELS = [
  "Xenova/ms-marco-TinyBERT-L-2-v2",
  "Xenova/ms-marco-MiniLM-L-6-v2",
  "Xenova/ms-marco-MiniLM-L-12-v2",
  "mixedbread-ai/mxbai-rerank-xsmall-v1",
  "Xenova/bge-reranker-base",
];

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const round = (x) => Math.round(x * 1000) / 1000;
const roundAll = (o) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));

async function main() {
  const models = arg("models", DEFAULT_MODELS.join(",")).split(",");
  const depth = Number(arg("candidates", "30"));
  const limit = Number(arg("limit", "0"));
  const maxLength = Number(arg("max-length", "512"));

  const data = await loadSciFact();
  let qrels = data.qrels;
  if (limit > 0) qrels = new Map([...qrels].slice(0, limit));
  const byId = new Map(data.documents.map((d) => [d.id, d]));

  const bm25 = new BM25Search();
  bm25.index(data.documents.map(({ id, content }) => ({ id, content })));
  const candidates = new Map();
  for (const id of qrels.keys()) {
    const hits = bm25.search(data.queries.get(id), { k: depth });
    candidates.set(
      id,
      hits.map((h) => byId.get(h.id)),
    );
  }
  const bm25Runs = new Map(
    [...candidates].map(([id, docs]) => [id, docs.map((d) => d.id)]),
  );
  const ceiling =
    [...qrels].reduce(
      (sum, [id, rel]) => sum + recallAtK(bm25Runs.get(id), rel, depth),
      0,
    ) / qrels.size;

  const out = {
    dataset: data.source,
    queries: qrels.size,
    candidates: depth,
    maxLength,
    environment: {
      node: process.version,
      platform: `${os.platform()} ${os.arch()}`,
      cpu: os.cpus()[0]?.model,
      cores: os.cpus().length,
    },
    startedAt: new Date().toISOString(),
    bm25: {
      ...roundAll(evaluateRuns(bm25Runs, qrels)),
      recallAtN: round(ceiling),
    },
    results: [],
  };
  delete out.bm25.recall100;
  process.stderr.write(`BM25 top ${depth}: ${JSON.stringify(out.bm25)}\n`);

  for (const model of models) {
    process.stderr.write(`trial: ${model}\n`);
    const reranker = new CrossEncoderReranker({ model, maxLength });
    try {
      const loadStart = performance.now();
      await reranker.load();
      const loadMs = performance.now() - loadStart;
      const runs = new Map();
      let ms = 0;
      for (const [id, docs] of candidates) {
        const t = performance.now();
        const ranked = await reranker.rerank(data.queries.get(id), docs);
        ms += performance.now() - t;
        runs.set(
          id,
          ranked.map((d) => d.id),
        );
      }
      const metrics = roundAll(evaluateRuns(runs, qrels));
      delete metrics.recall100;
      const result = {
        model,
        dtype: reranker.config.dtype,
        loadMs: Math.round(loadMs),
        msPerQuery: Math.round(ms / candidates.size),
        ...metrics,
      };
      out.results.push(result);
      process.stderr.write(`${JSON.stringify(result)}\n`);
    } catch (error) {
      out.results.push({ model, error: String(error && error.message) });
      process.stderr.write(`error: ${error && error.stack}\n`);
    } finally {
      await reranker.dispose();
    }
  }
  out.finishedAt = new Date().toISOString();
  const json = arg("json", "");
  if (json) fs.writeFileSync(json, `${JSON.stringify(out, null, 2)}\n`);
  else process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

/**
 * Query command handler
 * Answers a question from the ingested index. Without an llm stage it prints
 * the retrieved passages instead of an answer.
 *
 * Options: --top-k, --mode (vector, bm25 or hybrid) with --vector-weight and
 * --bm25-weight for hybrid, --rerank [model] and --rerank-candidates, --json, --streaming, --timeout, --trace (per-stage
 * timings, and time to first token when streaming), --explain (passage scores and the passages supporting each
 * answer sentence), --stats (latency, estimated tokens and cost). The global
 * --quiet prints only the answer or the passages.
 */

const { loadCliConfig } = require("../shared/config-context.js");
const { query } = require("../services/rag-service.js");
const { CostCalculator } = require("../../cost/cost-calculator.js");
const { reportCliError } = require("../shared/cli-errors.js");
const { resolveSearchMode } = require("../services/search-mode.js");
const { resolveRerank } = require("../services/rerank-option.js");

const STAGES = ["embed", "retrieve", "rerank", "generate"];

function sourceLabel(doc) {
  const source = doc.metadata?.source || doc.id;
  const page = doc.metadata?.page;
  return Number.isInteger(page) ? `${source}, page ${page}` : source;
}

function printPassages(results, { quiet } = {}) {
  // A score of 0 means no overlap with the question at all. A reranked
  // passage stays: the reranker chose it, whatever the search scored.
  const matches = results.filter(
    (doc) => typeof doc.relevanceScore === "number" || !(doc.score <= 0),
  );
  if (matches.length === 0) {
    if (!quiet) console.log("No matching passages found.");
    return;
  }
  matches.forEach((doc, i) => {
    const score = typeof doc.score === "number" ? doc.score.toFixed(3) : "-";
    const reranked =
      typeof doc.relevanceScore === "number"
        ? `, rerank ${doc.relevanceScore.toFixed(3)}`
        : "";
    console.log(`\n[${i + 1}] ${sourceLabel(doc)} (score ${score}${reranked})`);
    console.log(doc.content);
  });
}

/** Sum the recorded timings per stage. */
function stageTimings(timings) {
  const totals = {};
  for (const { stage, ms } of timings)
    totals[stage] = (totals[stage] || 0) + ms;
  return totals;
}

function printTrace(result) {
  const totals = stageTimings(result.timings);
  console.log("\nTrace");
  for (const stage of STAGES) {
    const ms = totals[stage];
    console.log(
      `  ${stage.padEnd(11)} ${ms === undefined ? "-" : `${ms.toFixed(1)} ms`}`,
    );
  }
  if (result.firstTokenMs != null) {
    console.log(
      `  ${"first token".padEnd(11)} ${result.firstTokenMs.toFixed(1)} ms`,
    );
  }
  console.log(`  ${"total".padEnd(11)} ${result.durationMs.toFixed(1)} ms`);
  if (result.route) {
    const {
      class: queryClass,
      model,
      estimatedCost,
      fallbackFrom,
    } = result.route;
    console.log(
      `  ${"route".padEnd(11)} ${model} (${queryClass}, est. $${estimatedCost.toFixed(6)})`,
    );
    if (fallbackFrom) {
      console.log(
        `  ${"fell back".padEnd(11)} from ${fallbackFrom.join(", ")}`,
      );
    }
  }
}

/** Rough token count: about 4 characters per token for English text. */
const estimateTokens = (text) => Math.ceil(String(text || "").length / 4);

function computeStats(result, question, llmModel) {
  const context = result.results.map((d) => d.content || "").join("\n");
  const stats = {
    durationMs: Math.round(result.durationMs),
    passages: result.results.length,
    answerChars: result.answer ? result.answer.length : 0,
  };
  if (result.answer !== null) {
    stats.estimatedInputTokens = estimateTokens(`${question}\n${context}`);
    stats.estimatedOutputTokens = estimateTokens(result.answer);
    const calculator = new CostCalculator();
    // Only price models in the table; unknown models would print a warning.
    if (llmModel && calculator.getModelPricing(llmModel)) {
      const cost = calculator.estimate(
        llmModel,
        stats.estimatedInputTokens,
        stats.estimatedOutputTokens,
      );
      stats.estimatedCostUsd = Number(cost.totalCost.toFixed(6));
      stats.model = cost.model;
    }
  }
  return stats;
}

function printStats(stats) {
  console.log("\nStats");
  console.log(`  latency   ${stats.durationMs} ms`);
  console.log(`  passages  ${stats.passages}`);
  if (stats.estimatedInputTokens !== undefined) {
    console.log(
      `  tokens    ~${stats.estimatedInputTokens} in, ~${stats.estimatedOutputTokens} out (estimated)`,
    );
  }
  if (stats.estimatedCostUsd !== undefined) {
    console.log(
      `  cost      ~$${stats.estimatedCostUsd} (${stats.model}, estimated)`,
    );
  }
}

/** Passage rank and score, and the passages that support each sentence. */
function explanation(result) {
  const passages = result.results.map((doc, i) => ({
    rank: i + 1,
    source: sourceLabel(doc),
    score: typeof doc.score === "number" ? doc.score : null,
    ...(typeof doc.relevanceScore === "number" && {
      rerankScore: doc.relevanceScore,
    }),
  }));
  if (!result.citations) return { passages };
  const rankOf = new Map(result.results.map((d, i) => [String(d.id), i + 1]));
  const sentences = (result.citations.citations || []).map((c) => ({
    sentence: c.sentence,
    supportedBy: (c.sources || []).map((s) => ({
      rank: rankOf.get(String(s.docId)) ?? s.docIndex + 1,
      source: sourceLabel(result.results[s.docIndex] || { id: s.docId }),
      support: s.score,
    })),
  }));
  return {
    passages,
    sentences,
    groundedness: result.citations.groundednessScore,
  };
}

function printExplanation(explained) {
  console.log("\nExplanation");
  console.log("  Passages, in ranked order:");
  for (const p of explained.passages) {
    const score = p.score === null ? "-" : p.score.toFixed(3);
    const reranked =
      p.rerankScore === undefined ? "" : `  rerank ${p.rerankScore.toFixed(3)}`;
    console.log(`    [${p.rank}] ${p.source}  score ${score}${reranked}`);
  }
  if (!explained.sentences) return;
  console.log("  Answer sentences:");
  for (const s of explained.sentences) {
    const support = s.supportedBy.length
      ? s.supportedBy
          .map((p) => `[${p.rank}] ${p.source} (${p.support.toFixed(2)})`)
          .join(", ")
      : "not supported by any passage";
    console.log(`    "${s.sentence}"`);
    console.log(`      -> ${support}`);
  }
  console.log(`  Groundedness: ${explained.groundedness.toFixed(2)}`);
}

/** "bm25", or "hybrid (vector 0.7, bm25 0.3)". */
function describeSearch({ mode, weights }) {
  return weights
    ? `${mode} (vector ${weights.vector}, bm25 ${weights.bm25})`
    : mode;
}

/**
 * @param {object} globalOptions - Global CLI options from program.opts()
 * @param {string} question - Query text
 * @param {object} options - Command-specific options
 */
/**
 * The reranker this query used: the --rerank model, or the config's
 * reranker stage (a cross-encoder's model, defaulted, or the stage's name).
 * @returns {{model?: string, name?: string}|undefined}
 */
function rerankUsed(rerank, config) {
  if (rerank?.model) return { model: rerank.model };
  const stage = (config.pipeline || []).find((s) => s.stage === "reranker");
  if (!stage || !stage.name) return undefined;
  if (stage.name === "cross-encoder") {
    const { DEFAULT_CONFIG } = require("../../reranker/cross-encoder-reranker");
    return { model: stage.config?.model || DEFAULT_CONFIG.model };
  }
  return { name: stage.name };
}

async function handleQuery(globalOptions, question, options = {}) {
  try {
    const { config, configDir } = loadCliConfig(globalOptions);
    const topK = options.topK || 3;
    const quiet = Boolean(globalOptions.quiet);
    const search = resolveSearchMode({
      mode: options.mode,
      vectorWeight: options.vectorWeight,
      bm25Weight: options.bm25Weight,
    });
    const rerank = resolveRerank({
      rerank: options.rerank,
      rerankCandidates: options.rerankCandidates,
    });

    if (globalOptions.dryRun) {
      const how =
        search.mode === "vector"
          ? ""
          : ` with ${describeSearch(search)} search`;
      const reranked = rerank?.model ? `, reranked by ${rerank.model},` : "";
      console.log(
        `🧪 Dry run: would query the index${how}${reranked} for: ${question}`,
      );
      return;
    }

    const hasLlm = (config.pipeline || []).some((s) => s.stage === "llm");
    const streaming = Boolean(options.streaming && hasLlm && !options.json);
    if (options.streaming && !hasLlm && !quiet && !options.json) {
      console.log("--streaming needs an llm stage; showing passages instead.");
    }

    const result = await query({
      config,
      configDir,
      question,
      topK,
      timeout: options.timeout,
      search,
      rerank,
      ...(streaming && { onToken: (t) => process.stdout.write(t) }),
    });

    const llmStage = (config.pipeline || []).find((s) => s.stage === "llm");
    const reranked = rerankUsed(rerank, config);
    // A routed run is priced at the model the router chose.
    const model = result.route ? result.route.model : llmStage?.config?.model;
    const stats = options.stats
      ? computeStats(result, question, model)
      : undefined;
    const explained = options.explain ? explanation(result) : undefined;

    if (options.json) {
      const { timings, durationMs, ...rest } = result;
      console.log(
        JSON.stringify(
          {
            ...rest,
            ...(search.mode !== "vector" && { search }),
            ...(reranked && { rerank: reranked }),
            ...(options.trace && {
              trace: { stages: stageTimings(timings), totalMs: durationMs },
            }),
            ...(stats && { stats }),
            ...(explained && { explanation: explained }),
          },
          null,
          2,
        ),
      );
      return;
    }

    if (result.answer === null) {
      if (!quiet)
        console.log("No llm stage configured; showing retrieved passages.");
      printPassages(result.results, { quiet });
    } else {
      if (streaming) process.stdout.write("\n");
      else console.log(result.answer);
      if (!quiet) {
        console.log("\nSources:");
        printPassages(result.results);
      }
    }

    if (search.mode !== "vector" && !quiet) {
      console.log(`\nSearch: ${describeSearch(search)}`);
    }
    if (reranked && !quiet) {
      console.log(`Reranked by: ${reranked.model || reranked.name}`);
    }
    if (options.explain) printExplanation(explained);
    if (options.trace) printTrace(result);
    if (options.stats) printStats(stats);
  } catch (error) {
    reportCliError("Query failed", error, globalOptions);
  }
}

module.exports = { handleQuery, explanation, computeStats, rerankUsed };

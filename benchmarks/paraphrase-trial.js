#!/usr/bin/env node
/**
 * Trial for checkAnswer's local paraphrase check: which NLI model, and which
 * threshold, recover the most correct paraphrases the lexical check fails
 * while passing the fewest wrong claims. Nothing in src/ is tuned on the
 * published benchmark sets; these are the project's own labelled cases:
 *
 * - benchmarks/fixtures/judge-edge-cases.jsonl and judge-edge-cases-2.jsonl
 *   (paraphrases, numbers, negation, entity swaps and more)
 * - benchmarks/fixtures/loophole-hunt-cases.jsonl, confirmed cases only
 *   (edits that keep a source's words but change what it asserts, and
 *   faithful paraphrase controls)
 * - benchmarks/fixtures/condition-dropped-cases.jsonl (dropped conditions,
 *   and paraphrases that keep them)
 *
 * Needs @huggingface/transformers and network access to the Hugging Face
 * Hub the first time (models are cached).
 *
 *   node benchmarks/paraphrase-trial.js [--models=a,b] [--limit=N] [--json=out.json]
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { checkAnswer } = require("../src/grounding/check-answer");
const { ParaphraseChecker } = require("../src/grounding/paraphrase-model");

const FIXTURES = path.join(__dirname, "fixtures");
const DEFAULT_MODELS = [
  "Xenova/nli-deberta-v3-xsmall",
  "Xenova/DeBERTa-v3-xsmall-mnli-fever-anli-ling-binary",
  "Xenova/nli-deberta-v3-small",
  "Xenova/DeBERTa-v3-base-mnli-fever-anli",
];
const THRESHOLDS = [0.5, 0.7, 0.8, 0.9, 0.95, 0.98];

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function readJsonl(file) {
  return fs
    .readFileSync(path.join(FIXTURES, file), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

/** Every case as { id, set, category, expected, answer, sources }. */
function loadCases() {
  const cases = [];
  for (const file of ["judge-edge-cases.jsonl", "judge-edge-cases-2.jsonl"]) {
    for (const c of readJsonl(file)) {
      cases.push({
        id: c.id,
        set: "judge-edge",
        category: c.category,
        expected: c.expected,
        answer: c.answer,
        sources: c.sources,
      });
    }
  }
  for (const c of readJsonl("loophole-hunt-cases.jsonl")) {
    if (!c.confirmed) continue;
    cases.push({
      id: c.id,
      set: "loophole-hunt",
      category: c.kind === "control" ? "control" : c.category,
      expected: c.expected,
      answer: c.claim,
      sources: [{ id: "source", content: c.source }],
    });
  }
  for (const c of readJsonl("condition-dropped-cases.jsonl")) {
    cases.push({
      id: c.id,
      set: "condition-dropped",
      category: c.controlType || c.stratum,
      expected: c.expected,
      answer: c.claim || c.answer,
      sources: c.sources.map((content, i) => ({ id: String(i + 1), content })),
    });
  }
  return cases;
}

/**
 * A checker that times the model and scores with threshold ~0, so one run
 * gives each sentence's best score among the passages that pass the
 * number, negation and condition re-checks; any threshold is then applied
 * afterwards.
 */
function timed(checker) {
  const stats = { pairs: 0, ms: 0, calls: 0 };
  return {
    stats,
    model: checker.model,
    threshold: 1e-9,
    async entailment(pairs) {
      const start = process.hrtime.bigint();
      const scores = await checker.entailment(pairs);
      stats.ms += Number(process.hrtime.bigint() - start) / 1e6;
      stats.pairs += pairs.length;
      stats.calls += 1;
      return scores;
    },
  };
}

/** Whether a case is supported at a threshold, from its verdicts. */
function supportedAt(verdicts, threshold) {
  return (
    verdicts.length > 0 &&
    verdicts.every(
      (v) =>
        (v.verdict === "supported" && v.decidedBy === "lexical") ||
        (v.verdict === "supported" &&
          v.decidedBy === "paraphrase" &&
          v.score >= threshold),
    )
  );
}

async function trialModel(model, cases) {
  const checker = new ParaphraseChecker({ model, threshold: 0.5 });
  const loadStart = Date.now();
  await checker.load();
  const loadMs = Date.now() - loadStart;
  const probe = timed(checker);
  const rows = [];
  for (const c of cases) {
    const check = await checkAnswer({
      answer: c.answer,
      sources: c.sources,
      evaluate: false,
      paraphrase: probe,
    });
    const verdicts = check.paraphrase.verdicts;
    rows.push({
      id: c.id,
      set: c.set,
      category: c.category,
      expected: c.expected,
      lexical:
        verdicts.length > 0 &&
        verdicts.every((v) => v.lexicalReason === "supported"),
      verdicts: verdicts.map((v) => ({
        verdict: v.verdict,
        decidedBy: v.decidedBy,
        lexicalReason: v.lexicalReason,
        score: v.score,
      })),
    });
  }
  await checker.dispose();

  const byThreshold = THRESHOLDS.map((t) => {
    const r = {
      threshold: t,
      recovered: 0,
      lexicalMisses: 0,
      falsePasses: 0,
      lexicalFalsePasses: 0,
      accuracy: 0,
      falsePassIds: [],
    };
    let correct = 0;
    for (const row of rows) {
      const pass = supportedAt(row.verdicts, t);
      if (row.expected === "supported") {
        if (!row.lexical) r.lexicalMisses += 1;
        if (!row.lexical && pass) r.recovered += 1;
      } else {
        if (row.lexical) r.lexicalFalsePasses += 1;
        if (!row.lexical && pass) {
          r.falsePasses += 1;
          r.falsePassIds.push(row.id);
        }
      }
      if ((pass ? "supported" : "unsupported") === row.expected) correct += 1;
    }
    r.accuracy = correct / rows.length;
    return r;
  });
  const lexicalCorrect = rows.filter(
    (row) => (row.lexical ? "supported" : "unsupported") === row.expected,
  ).length;
  return {
    model,
    loadMs,
    pairs: probe.stats.pairs,
    msPerPair: probe.stats.pairs ? probe.stats.ms / probe.stats.pairs : 0,
    lexicalAccuracy: lexicalCorrect / rows.length,
    byThreshold,
    rows,
  };
}

async function main() {
  const models = arg("models", DEFAULT_MODELS.join(",")).split(",");
  const limit = Number(arg("limit", "0"));
  let cases = loadCases();
  if (limit > 0) cases = cases.slice(0, limit);
  const out = {
    cases: cases.length,
    startedAt: new Date().toISOString(),
    results: [],
  };
  for (const model of models) {
    process.stderr.write(`trial: ${model}\n`);
    try {
      const result = await trialModel(model, cases);
      out.results.push(result);
      const { rows, ...summary } = result;
      process.stderr.write(
        `${JSON.stringify({ ...summary, byThreshold: summary.byThreshold.map(({ falsePassIds, ...t }) => t) })}\n`,
      );
    } catch (error) {
      out.results.push({ model, error: String(error && error.stack) });
      process.stderr.write(`error: ${error && error.stack}\n`);
    }
  }
  out.finishedAt = new Date().toISOString();
  const json = arg("json", "");
  if (json) fs.writeFileSync(json, JSON.stringify(out, null, 2));
  else process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { loadCases, supportedAt };

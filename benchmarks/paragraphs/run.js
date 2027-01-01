#!/usr/bin/env node
/**
 * Scores checkAnswer on ordinary paragraphs, without and with the two local
 * models of its `localModels` option. See README.md beside this file.
 *
 *   node benchmarks/paragraphs/run.js [<folder of a test set> ...]
 *     [--models <folder>] [--only with|without]
 */

"use strict";

const path = require("path");
const os = require("os");
const { fork } = require("child_process");
const { isRight, loadSet, score, sum } = require("../answer-check/score");

const SETS = ["paragraphs", "rules"].map((name) => path.join(__dirname, name));

/** One part of a set, in a process of its own. */
async function scorePart({ dir, part, parts, models, withModels }) {
  const { checkAnswer, LocalModels } = require("../../src/index.js");
  const set = loadSet(dir);
  const ids = Object.keys(set.sources);
  set.cases = set.cases.filter(
    (c) => ids.indexOf(String(c.source)) % parts === part,
  );
  const localModels =
    withModels &&
    new LocalModels({
      importTransformers: async () => {
        const transformers = await import("@huggingface/transformers");
        if (models) transformers.env.localModelPath = models + path.sep;
        return transformers;
      },
    });
  const { cells } = await score(
    (params) =>
      checkAnswer({
        evaluate: false,
        ...params,
        ...(localModels && { localModels }),
      }),
    set,
  );
  return cells;
}

function inProcess(job) {
  return new Promise((resolve, reject) => {
    const child = fork(__filename, { env: process.env });
    let cells;
    child.on("message", (message) => (cells = message));
    child.on("exit", () =>
      cells ? resolve(cells) : reject(new Error("a part could not be scored")),
    );
    child.send(job);
  });
}

async function scoreSet(job) {
  const parts = Math.min(4, os.cpus().length);
  const scored = await Promise.all(
    Array.from({ length: parts }, (_, part) =>
      inProcess({ ...job, part, parts }),
    ),
  );
  const rows = {};
  for (const cells of scored) {
    const sides = {
      all: (_, kind) => `all ${isRight(kind) ? "right" : "wrong"}`,
      kind: (layout, kind) => `${layout}, ${kind}`,
    };
    for (const keyBy of Object.values(sides)) {
      for (const [key, modes] of Object.entries(sum(cells, keyBy))) {
        for (const [mode, [errors, total]] of Object.entries(modes)) {
          const cell = ((rows[key] ??= {})[mode] ??= [0, 0]);
          cell[0] += errors;
          cell[1] += total;
        }
      }
    }
  }
  return rows;
}

const text = (cell) => (cell ? `${cell[0]} of ${cell[1]}` : "-");

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const at = args.indexOf(`--${name}`);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const folder = option("models");
  const only = option("only");
  const models = folder && path.resolve(folder);
  for (const dir of args.length > 0 ? args : SETS) {
    const job = { dir: path.resolve(dir), models };
    const before =
      only === "with" ? {} : await scoreSet({ ...job, withModels: false });
    const after =
      only === "without" ? {} : await scoreSet({ ...job, withModels: true });
    console.log(`\n## ${path.basename(dir)}\n`);
    console.log(
      "Wrong answers that pass, and right ones that are flagged, with abstention on / off\n",
    );
    console.log("| Answers | Without models | With models |");
    console.log("| --- | --- | --- |");
    for (const key of Object.keys({ ...before, ...after }).sort()) {
      const both = (rows) =>
        rows[key] ? `${text(rows[key].on)} / ${text(rows[key].off)}` : "-";
      console.log(`| ${key} | ${both(before)} | ${both(after)} |`);
    }
  }
}

if (process.send) {
  process.once("message", (job) =>
    scorePart(job).then(
      (cells) => process.send(cells, () => process.exit(0)),
      (error) => {
        console.error(error);
        process.exit(1);
      },
    ),
  );
} else {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

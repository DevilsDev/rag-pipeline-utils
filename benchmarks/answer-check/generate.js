#!/usr/bin/env node
/**
 * Write the visible answer-check test set: cases/sources.json (the documents)
 * and cases/cases.jsonl (one answer per line).
 *
 *   node benchmarks/answer-check/generate.js          # rewrite the files
 *   node benchmarks/answer-check/generate.js --check  # exit 1 if out of date
 *
 * Three groups: every layout, mistake and wording of the rules in worlds.js;
 * near-rules.json, rules that differ only in a small word or a number; and
 * reported.json, what users and earlier checks sent. KolmoPDF's test (two
 * policies with the same limits in reverse order) is built here.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { build } = require("./layouts");

/** Cases from a hand-written { name: { docs, right, wrong } } file. */
function handWritten(sets, layout) {
  const sources = {};
  const cases = [];
  for (const [name, { docs, right, wrong }] of Object.entries(sets)) {
    const source = `${layout}/${name}`;
    sources[source] = docs;
    [...right, ...wrong].forEach(([kind, question, answer, bad], i) =>
      cases.push({
        id: `${source}/${i + 1}`,
        source,
        layout,
        kind,
        question,
        answer,
        ...(bad ? { bad } : {}),
      }),
    );
  }
  return { sources, cases };
}

/** KolmoPDF: each amount belongs to its own policy and coverage. */
function kolmoPdf() {
  const docs = {
    "one-sentence-per-policy": [
      "The Standard policy covers theft up to 500 euros and water damage up to 900 euros.",
      "The Premium policy covers theft up to 900 euros and water damage up to 500 euros.",
    ],
    "separate-sentences": [
      "The Standard policy covers theft up to 500 euros. The Standard policy covers water damage up to 900 euros.",
      "The Premium policy covers theft up to 900 euros. The Premium policy covers water damage up to 500 euros.",
    ],
    "one-source": [
      "The Standard policy covers theft up to 500 euros and water damage up to 900 euros. The Premium policy covers theft up to 900 euros and water damage up to 500 euros.",
    ],
    headings: [
      "# Standard policy\n\nTheft is covered up to 500 euros.\n\nWater damage is covered up to 900 euros.",
      "# Premium policy\n\nTheft is covered up to 900 euros.\n\nWater damage is covered up to 500 euros.",
    ],
    table: [
      "| Coverage | Standard policy | Premium policy |\n|---|---|---|\n| Theft | 500 euros | 900 euros |\n| Water damage | 900 euros | 500 euros |",
    ],
  };
  const limits = {
    Standard: { theft: 500, "water damage": 900 },
    Premium: { theft: 900, "water damage": 500 },
  };
  const forms = [
    (p, f, n) => `The ${p} policy covers ${f} up to ${n} euros.`,
    (p, f, n) => `Under the ${p} policy, ${f} is covered up to ${n} euros.`,
    (p, f, n) => `With ${p}, the limit for ${f} is ${n} euros.`,
  ];
  const sets = {};
  for (const [name, pages] of Object.entries(docs)) {
    const set = (sets[`kolmopdf-${name}`] = {
      docs: pages,
      right: [],
      wrong: [],
    });
    for (const [p, fields] of Object.entries(limits))
      for (const [f, limit] of Object.entries(fields))
        for (const form of forms) {
          const question = `What is the limit for ${f} under the ${p} policy?`;
          set.right.push(["right-amount", question, form(p, f, limit)]);
          set.wrong.push([
            "reversed-amounts",
            question,
            form(p, f, 1400 - limit),
          ]);
        }
  }
  return sets;
}

function merge(...parts) {
  return {
    sources: Object.assign({}, ...parts.map((p) => p.sources)),
    cases: parts.flatMap((p) => p.cases),
  };
}

function visible() {
  return merge(
    build(require("./worlds")),
    handWritten(require("./near-rules.json"), "near-identical-rules"),
    handWritten({ ...kolmoPdf(), ...require("./reported.json") }, "reported"),
  );
}

/** The two files of a set, as text. */
async function files(set) {
  const prettier = require("prettier");
  return {
    "sources.json": await prettier.format(JSON.stringify(set.sources), {
      parser: "json",
    }),
    "cases.jsonl": set.cases.map((c) => JSON.stringify(c)).join("\n") + "\n",
  };
}

async function main() {
  const dir = path.join(__dirname, "cases");
  const set = visible();
  let stale = false;
  for (const [name, text] of Object.entries(await files(set))) {
    const file = path.join(dir, name);
    if (process.argv.includes("--check")) {
      if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== text)
        stale = true;
    } else fs.writeFileSync(file, text);
  }
  if (stale) {
    console.error(
      "benchmarks/answer-check/cases is out of date. Run `node benchmarks/answer-check/generate.js`.",
    );
    process.exit(1);
  }
  console.log(
    `${set.cases.length} answers about ${Object.keys(set.sources).length} document sets`,
  );
}

module.exports = { visible, files, handWritten, merge };

if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });

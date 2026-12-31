#!/usr/bin/env node
/**
 * The answer-check test set: score this checkout, block a release that got
 * worse, and publish the error rates. See README.md beside this file.
 *
 *   node benchmarks/answer-check/run.js score [--errors] [--held-out <dir>]
 *   node benchmarks/answer-check/run.js record [--held-out <dir>] [--released]
 *   node benchmarks/answer-check/run.js gate [--release]
 *   node benchmarks/answer-check/run.js report
 *
 * `--package <folder>` scores an installed or built package instead of src/.
 * Nothing about the held-out part but its totals is printed or saved.
 */

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { isRight, loadSet, score, sum, worse } = require("./score");

const root = path.join(__dirname, "..", "..");
const resultsDir = path.join(__dirname, "..", "results", "answer-check");
const visibleDir = path.join(__dirname, "cases");

const KINDS = {
  "wrong-policy": "Amount of another policy",
  "wrong-coverage": "Amount of another coverage",
  "reversed-amounts": "Two policies with the same amounts, reversed",
  "swapped-amounts": "Two amounts in one answer, swapped",
  "made-up-amount": "Amount in no document",
  "wrong-fact": "Wrong name, day or detail",
  "wrong-in-scope": 'Wrong amount beside "the documents don\'t say"',
  "false-not-covered": '"Not covered", when it is',
  "false-gap": '"The documents don\'t say", when they do',
  "right-amount": "Right amount",
  "right-pair": "Two right amounts",
  "right-fact": "Right name, day or detail",
  "right-not-covered": '"Not covered", and it isn\'t',
  "right-gap": "\"The documents don't say\", and they don't",
  "right-scope": "The same, with a right amount beside it",
};

const LAYOUTS = {
  sentences: "One amount per sentence",
  "two-per-sentence": "Two amounts per sentence",
  "two-per-sentence-one-source": "Two amounts per sentence, one document",
  headings: "Policy named in the heading",
  "headings-one-source": "Policy named in the heading, one document",
  "headings-by-coverage": "Coverage named in the heading",
  "named-once": "Policy named only in the first sentence",
  lists: "Lists",
  "table-columns": "Table, one column per policy",
  "table-rows": "Table, one row per policy",
  "table-long": "Table, one row per amount",
  "near-identical-rules": "Rules that differ in a small word or number",
  reported: "Reported by users and earlier checks",
  prose: "Ordinary paragraphs",
  "free-text": "Free text",
};

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = process.argv[at + 1];
  if (!value || value.startsWith("--"))
    throw new Error(`--${name} needs a value`);
  return path.resolve(value);
}

function target() {
  const dir = option("package");
  const manifest = path.join(dir ?? root, "package.json");
  const { version } = JSON.parse(fs.readFileSync(manifest, "utf8"));
  const { checkAnswer } = require(dir ?? path.join(root, "src", "index.js"));
  return { checkAnswer, version };
}

/** Ties a held-out score to the code it was measured on. */
function sourceHash(dir = path.join(root, "src")) {
  const hash = crypto.createHash("sha256");
  for (const file of fs.readdirSync(dir, { recursive: true }).sort()) {
    const full = path.join(dir, file);
    if (!fs.statSync(full).isFile()) continue;
    hash.update(file.split(path.sep).join("/") + "\0");
    hash.update(fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n") + "\0");
  }
  return hash.digest("hex");
}

const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

const versions = (dir = resultsDir) =>
  fs
    .readdirSync(dir)
    .filter((f) => /^\d+\.\d+\.\d+\.json$/.test(f))
    .map((f) => f.slice(0, -5))
    .sort(compare);

const read = (version, dir = resultsDir) => {
  const file = path.join(dir, `${version}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
};

async function scoreVisible(checkAnswer) {
  const set = loadSet(visibleDir);
  const { cells, errors } = await score(checkAnswer, set);
  return {
    casesSha256: set.sha256,
    cells,
    // By name, so a reported case that worked can't break unnoticed.
    reportedErrors: errors
      .filter(({ test }) => test.layout === "reported")
      .map(({ mode, test }) => `${test.id} (${mode})`)
      .sort(),
    errors,
  };
}

async function scoreHeldOut(checkAnswer, dir) {
  const set = loadSet(dir);
  const { cells } = await score(checkAnswer, set);
  return { casesSha256: set.sha256, cells };
}

const rate = (cell) =>
  !cell || !cell[1]
    ? "-"
    : `${((100 * cell[0]) / cell[1]).toFixed(1)}% (${cell[0]} of ${cell[1]})`;

/** One side's rows, before and now, as Markdown. */
function rows(names, keyBy, before, now) {
  const parts = ["visible", "heldOut"];
  const sums = (r) => parts.map((p) => (r?.[p] ? sum(r[p].cells, keyBy) : {}));
  const [old, current] = [sums(before), sums(now)];
  const cells = (key) =>
    [0, 1].flatMap((p) =>
      ["on", "off"].map((mode) => {
        const [a, b] = [old[p][key]?.[mode], current[p][key]?.[mode]];
        return before && rate(a) !== rate(b)
          ? `${rate(a)} → ${rate(b)}`
          : rate(b);
      }),
    );
  return Object.entries(names)
    .filter(([key]) => current.some((s) => s[key]))
    .map(([key, label]) => `| ${[label, ...cells(key)].join(" | ")} |`);
}

/** The error rates of a version, beside those of the one before it. */
function markdown(now, before) {
  const head = (title) =>
    [
      `| ${title} | Open set, abstention on | Open set, off | Held-out set, abstention on | Held-out set, off |`,
      "| --- | --- | --- | --- | --- |",
    ].join("\n");
  const all = { all: "**All**" };
  const pick = (right) => (key) => (layout, kind) =>
    isRight(kind) === right
      ? key === "all"
        ? "all"
        : key === "kind"
          ? kind
          : layout
      : null;
  const table = (title, right) => {
    const by = pick(right);
    const kinds = rows(KINDS, by("kind"), before, now);
    const layouts = rows(LAYOUTS, by("layout"), before, now);
    const total = rows(all, by("all"), before, now);
    return [
      `**${title}, by kind of answer**`,
      [head("Answer"), ...total, ...kinds].join("\n"),
      `**${title}, by how the documents state the rule**`,
      [head("Documents"), ...total, ...layouts].join("\n"),
    ].join("\n\n");
  };
  return [
    `\`checkAnswer\` ${now.version}${before ? `, and ${before.version} → ${now.version} where a rate changed` : ""}, without a judge. Lower is better.`,
    table("Wrong answers that pass", false),
    table("Right answers that are flagged", true),
  ].join("\n\n");
}

function report(dir = resultsDir) {
  const list = versions(dir);
  const now = read(list.at(-1), dir);
  return markdown(now, list.length > 1 ? read(list.at(-2), dir) : null);
}

/**
 * Why this version can't be released, as a list of messages.
 *
 * `now` is the visible part scored on this code, `own` the committed results
 * of this version, `last` those of the release before it.
 */
function problems({
  version,
  now,
  own,
  last,
  srcSha256,
  release,
  script = "answer-check",
  modeName = (mode) => `abstention ${mode}`,
}) {
  const out = [];
  // Once a version is out, code after it is compared with that version alone.
  // New cases can show it was worse than the one before; that is published,
  // and too late to block. A release never takes this path.
  if (own?.released && !release) last = null;
  const describe = (part, against) => (w) =>
    `${part}: ${w.layout} / ${w.kind} (${modeName(w.mode)}) went from ${w.before[0]} to ${w.now[0]} errors of ${w.now[1]} since ${against}`;
  for (const base of [last, own]) {
    if (!base) continue;
    if (base.visible.casesSha256 !== now.casesSha256) {
      out.push(
        `the test set changed since ${base.version} was scored: score that version again (npm install it in an empty folder, then \`run.js record --package <folder>/node_modules/@devilsdev/rag-pipeline-utils\`)`,
      );
      continue;
    }
    out.push(
      ...worse(base.visible.cells, now.cells).map(
        describe("open set", base.version),
      ),
    );
    const known = new Set(base.visible.reportedErrors);
    out.push(
      ...now.reportedErrors
        .filter((id) => !known.has(id))
        .map(
          (id) =>
            `reported case ${id} was right in ${base.version} and is wrong now`,
        ),
    );
  }
  if (!own) {
    out.push(
      `there are no results for ${version}: run \`npm run ${script} -- record\`, and have the held-out part scored`,
    );
    return [...new Set(out)];
  }
  if (!own.heldOut) {
    out.push(
      `${version} has no held-out score: \`run.js record --held-out <dir>\``,
    );
  } else if (last?.heldOut) {
    if (last.heldOut.casesSha256 !== own.heldOut.casesSha256)
      out.push(
        `${last.version} and ${version} were scored on different held-out sets`,
      );
    else
      out.push(
        ...worse(last.heldOut.cells, own.heldOut.cells).map(
          describe("held-out set", last.version),
        ),
      );
  }
  if (release) {
    if (own.heldOut && own.heldOut.srcSha256 !== srcSha256)
      out.push(
        `src/ changed since the held-out part of ${version} was scored: score it again`,
      );
    if (JSON.stringify(own.visible.cells) !== JSON.stringify(now.cells))
      out.push(
        `the committed results of ${version} aren't this code's: record them again`,
      );
  }
  return [...new Set(out)];
}

async function save(version, results) {
  const file = path.join(resultsDir, `${version}.json`);
  const prettier = require("prettier");
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.writeFileSync(
    file,
    await prettier.format(JSON.stringify(results), { parser: "json" }),
  );
  console.log(
    `Wrote ${path.relative(root, file)}. Now run: node benchmarks/render.js`,
  );
}

const total = (cells, right) =>
  sum(cells, (_, kind) => (isRight(kind) === right ? "all" : null)).all;

function printTotals(name, cells) {
  for (const right of [false, true]) {
    const t = total(cells, right);
    console.log(
      `${name}, ${right ? "right answers flagged" : "wrong answers that pass"}: abstention on ${rate(t.on)}, off ${rate(t.off)}`,
    );
  }
}

async function main() {
  const [command] = process.argv.slice(2);
  if (command === "report") return console.log(report());

  if (!["score", "record", "gate"].includes(command)) {
    console.error(
      "Usage: run.js score | record | gate | report (see README.md)",
    );
    process.exitCode = 2;
    return;
  }
  const { checkAnswer, version } = target();
  const heldOutDir = option("held-out");

  if (command === "score" || command === "record") {
    const { errors, ...visible } = await scoreVisible(checkAnswer);
    const results = { version, visible };
    printTotals("Open set", visible.cells);
    if (heldOutDir) {
      results.heldOut = {
        ...(option("package") ? {} : { srcSha256: sourceHash() }),
        ...(await scoreHeldOut(checkAnswer, heldOutDir)),
      };
      printTotals("Held-out set", results.heldOut.cells);
    }
    if (command === "score") {
      console.log(`\n${markdown(results, null)}`);
      if (process.argv.includes("--errors"))
        for (const { mode, test } of errors)
          console.log(`${test.id} [${test.kind}, ${mode}] ${test.answer}`);
      return;
    }
    // Without --held-out, keep the held-out score already there.
    const heldOut = results.heldOut ?? read(version)?.heldOut;
    if (process.argv.includes("--released")) results.released = true;
    return save(version, { ...results, ...(heldOut ? { heldOut } : {}) });
  }

  const now = await scoreVisible(checkAnswer);
  const previous = versions()
    .filter((v) => compare(v, version) < 0)
    .at(-1);
  const own = read(version);
  const release = process.argv.includes("--release");
  const found = problems({
    version,
    now,
    own,
    last: previous ? read(previous) : null,
    srcSha256: sourceHash(),
    release,
  });
  printTotals("Open set", now.cells);
  if (found.length) {
    console.error(`\nThe answer check can't be released like this:`);
    for (const message of found) console.error(`- ${message}`);
    if (process.env.GITHUB_ACTIONS)
      console.log(
        `::error::Answer check: ${found.length} problem(s), first: ${found[0]}`,
      );
    process.exitCode = 1;
    return;
  }
  console.log(
    `\nNo score is worse than ${previous && (release || !own.released) ? `${previous} or ` : ""}the results of ${version}.`,
  );
}

module.exports = { compare, markdown, problems, rate, report, sourceHash };

if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });

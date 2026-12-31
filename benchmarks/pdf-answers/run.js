#!/usr/bin/env node
/**
 * From PDF file to answer check: score this checkout, and block a release
 * that got worse. See README.md beside this file.
 *
 *   node benchmarks/pdf-answers/run.js score [--errors] [--held-out <dir>]
 *   node benchmarks/pdf-answers/run.js record [--held-out <dir>] [--released]
 *   node benchmarks/pdf-answers/run.js gate [--release]
 *   node benchmarks/pdf-answers/run.js report
 *
 * `--package <folder>` scores an installed or built package instead of src/.
 * Nothing about the held-out part but its totals is printed or saved.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { compare, problems, rate, sourceHash } = require("../answer-check/run");
const { isRight, sum } = require("../answer-check/score");
const { loadSet, score } = require("./score");

const root = path.join(__dirname, "..", "..");
const resultsDir = path.join(__dirname, "..", "results", "pdf-answers");

const LAYOUTS = {
  "real-header-repeated": "Real: header repeated on page 2",
  "real-header-missing": "Real: no header on page 2",
  "real-title-above": "Real: only the title says whose table it is",
  "real-scale-in-header": 'Real: "in thousands" only above the table',
  "real-columns-continue": "Real: more columns on page 2",
  "real-text-table": "Real: table drawn with spaces",
  "real-side-by-side": "Real: two lists side by side",
  "real-dated-rows": "Real: rows named by date and time",
  "real-two-files": "Real: the same table in two files",
  unsplit: "Made: the same tables on one page",
  "columns-header-repeated": "A column per policy, header repeated",
  "columns-header-missing": "A column per policy, no header on page 2",
  "heading-header-repeated": "Policy in a heading, header repeated",
  "heading-header-missing": "Policy in a heading, no header on page 2",
  "heading-continued": 'Policy in a heading, "(continued)" on page 2',
  "heading-next-starts": "The next policy starts on page 2",
  "name-row-header-repeated": "Policy in a row, header repeated",
  "name-row-header-missing": "Policy in a row, no header on page 2",
  "page-inserted": "Another page inserted into the table",
  "page-header": "Policy only in the page header",
  "three-pages": "Table over three pages",
  "footnote-between": "Footnote between the two halves",
  "scan-under-a-third": "Page 2 is a scan on less than a third of the page",
  "scan-over-a-third": "Page 2 is a scan on a third or more",
};

const KINDS = {
  "other-owner": "Another policy's or table's amount",
  "other-row": "An amount from another row",
  "other-column": "An amount from another column",
  "false-gap": '"The documents don\'t say", when they do',
  "amount-only-in-scan": "An amount that only the scanned picture shows",
};

const LOADS = {
  "scan-not-reported": "Scanned page with no warning",
  "false-scan-warning": "Warning for a picture beside complete text",
  "approved-page-lost": "Approved page left out",
  "wrong-page-kept": "Approval used for another page",
  "change-not-reported": "Changed page with no warning",
};

const MODES = { whole: "whole file", page: "one page", load: "loading" };

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = process.argv[at + 1];
  if (!value || value.startsWith("--"))
    throw new Error(`--${name} needs a value`);
  return path.resolve(value);
}

const read = (version) => {
  const file = path.join(resultsDir, `${version}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
};

const versions = () =>
  fs.existsSync(resultsDir)
    ? fs
        .readdirSync(resultsDir)
        .filter((f) => /^\d+\.\d+\.\d+\.json$/.test(f))
        .map((f) => f.slice(0, -5))
        .sort(compare)
    : [];

async function part(library, dir) {
  const set = loadSet(dir);
  const { errors, ...scores } = await score(library, set);
  return [{ casesSha256: set.sha256, ...scores, reportedErrors: [] }, errors];
}

const isAnswer = (kind) => !(kind in LOADS);
const all = (cells, right, only = () => true) =>
  sum(cells, (layout, kind) =>
    isAnswer(kind) && isRight(kind) === right && only(layout, kind)
      ? "all"
      : null,
  ).all;

function markdown(now, before) {
  const parts = [
    ["visible", "Open set"],
    ["heldOut", "Held-out set"],
  ].filter(([p]) => now[p]);
  const change = (a, b) =>
    before && rate(a) !== rate(b) ? `${rate(a)} → ${rate(b)}` : rate(b);
  const table = (first, rows) => {
    const head = parts.flatMap(([, name]) => [
      `${name}, whole file`,
      `${name}, one page`,
    ]);
    return [
      `| ${[first, ...head].join(" | ")} |`,
      `| ${[first, ...head].map(() => "---").join(" | ")} |`,
      ...rows
        .map(([label, pick]) => [
          label,
          ...parts.flatMap(([p]) => {
            const [a, b] = [before, now].map((r) => r?.[p] && pick(r[p]));
            return ["whole", "page"].map((mode) =>
              change(a?.[mode], b?.[mode]),
            );
          }),
        ])
        .filter((row) => row.slice(1).some((c) => c !== "-"))
        .map((row) => `| ${row.join(" | ")} |`),
    ].join("\n");
  };
  const by = (right) => [
    ["**All**", (r) => all(r.cells, right)],
    ...Object.entries(LAYOUTS).map(([key, label]) => [
      label,
      (r) => all(r.cells, right, (layout) => layout === key),
    ]),
  ];
  const loads = Object.entries(LOADS).map(([key, label]) => [
    label,
    ...parts.map(([p]) => {
      const [a, b] = [before, now].map(
        (r) => sum(r?.[p]?.cells ?? {}, (_, k) => (k === key ? k : null))[key],
      );
      return change(a?.load, b?.load);
    }),
  ]);
  return [
    `From PDF file to \`checkAnswer\`, ${now.version}${before ? `, and ${before.version} → ${now.version} where a rate changed` : ""}. Lower is better.`,
    "**Wrong answers that pass**",
    table("Documents", by(false)),
    table(
      "Answers",
      Object.entries(KINDS).map(([key, label]) => [
        label,
        (r) => all(r.cells, false, (_, kind) => kind === key),
      ]),
    ),
    "**Right answers that are flagged**",
    table("Documents", by(true)),
    "**Judged wrongly because reading or splitting the file lost something** (with a tidy table of the same values, `checkAnswer` is right)",
    table("Answers", [
      [
        "Another policy's amount passes",
        (r) => all(r.lost, false, (_, kind) => kind === "other-owner"),
      ],
      ["Any wrong answer passes", (r) => all(r.lost, false)],
      ["Right answer is flagged", (r) => all(r.lost, true)],
    ]),
    "**Judged wrongly with the tidy table too**",
    [
      `| ${["Answers", ...parts.map(([, name]) => name)].join(" | ")} |`,
      `| ${["", ...parts].map(() => "---").join(" | ")} |`,
      ...[
        ["Wrong answers that pass", false],
        ["Right answers that are flagged", true],
      ].map(([label, right]) => {
        const row = parts.map(([p]) => {
          const [a, b] = [before, now].map(
            (r) => r?.[p] && all(r[p].tidy, right),
          );
          return change(a?.tidy, b?.tidy);
        });
        return `| ${[label, ...row].join(" | ")} |`;
      }),
    ].join("\n"),
    "**Judged wrongly only because of the page break**",
    table("Answers", [
      [
        "Another policy's amount passes",
        (r) => all(r.breaks, false, (_, kind) => kind === "other-owner"),
      ],
      ["Any wrong answer passes", (r) => all(r.breaks, false)],
      ["Right answer is flagged", (r) => all(r.breaks, true)],
    ]),
    "**Reading the file**",
    [
      `| ${["", ...parts.map(([, name]) => name)].join(" | ")} |`,
      `| ${["", ...parts].map(() => "---").join(" | ")} |`,
      ...loads.map((row) => `| ${row.join(" | ")} |`),
    ].join("\n"),
  ].join("\n\n");
}

function report() {
  const list = versions();
  return markdown(
    read(list.at(-1)),
    list.length > 1 ? read(list.at(-2)) : null,
  );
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
  const dir = option("package") ?? root;
  const { version } = JSON.parse(
    fs.readFileSync(path.join(dir, "package.json"), "utf8"),
  );
  const library = require(
    option("package") ? dir : path.join(root, "src", "index.js"),
  );
  // The warnings are counted, not shown: 40 files give a page of them.
  process.removeAllListeners("warning");
  const [visible, errors] = await part(library, __dirname);

  if (command === "gate") {
    const previous = versions()
      .filter((v) => compare(v, version) < 0)
      .at(-1);
    const release = process.argv.includes("--release");
    const found = problems({
      version,
      now: visible,
      own: read(version),
      last: previous ? read(previous) : null,
      srcSha256: sourceHash(),
      release,
      script: "pdf-answers",
      modeName: (mode) => MODES[mode],
    });
    if (found.length) {
      console.error("\nThe way from PDF to answer check got worse:");
      for (const message of found) console.error(`- ${message}`);
      if (process.env.GITHUB_ACTIONS)
        console.log(
          `::error::PDF answers: ${found.length} problem(s), first: ${found[0]}`,
        );
      process.exitCode = 1;
      return;
    }
    return console.log("From PDF to answer check: no score is worse.");
  }

  const results = { version, visible };
  const heldOutDir = option("held-out");
  if (heldOutDir)
    results.heldOut = {
      ...(option("package") ? {} : { srcSha256: sourceHash() }),
      ...(await part(library, heldOutDir))[0],
    };
  if (command === "score") {
    console.log(markdown(results, null));
    if (process.argv.includes("--errors"))
      for (const { mode, test } of errors)
        console.log(
          `${test.id} [${test.kind}, ${MODES[mode]}] ${test.answer ?? test.file}`,
        );
    return;
  }
  // Without --held-out, keep the held-out score already there.
  const heldOut = results.heldOut ?? read(version)?.heldOut;
  if (heldOut) results.heldOut = heldOut;
  if (process.argv.includes("--released")) results.released = true;
  const file = path.join(resultsDir, `${version}.json`);
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.writeFileSync(
    file,
    await require("prettier").format(JSON.stringify(results), {
      parser: "json",
    }),
  );
  console.log(
    `Wrote ${path.relative(root, file)}. Now run: node benchmarks/render.js`,
  );
}

module.exports = { markdown, report, LAYOUTS, KINDS, LOADS };

if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });

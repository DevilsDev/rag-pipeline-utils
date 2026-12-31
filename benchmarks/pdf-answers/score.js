/**
 * Scores the whole way from a PDF file to checkAnswer: loadDocuments reads the
 * file, and checkAnswer gets the chunks as sources.
 *
 * Each answer is checked with two sets of sources: every chunk of the file
 * ("whole"), and only the chunks of the page the amount is on ("page"), which
 * is what a search often returns.
 *
 * `tidy` counts the same answers against hand-made tables with the same
 * values, as if reading the PDF had lost nothing. An answer judged wrongly
 * there is a mistake of checkAnswer; one judged rightly there and wrongly from
 * the PDF ("lost") is a mistake of reading or splitting the file.
 */

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { isRight } = require("../answer-check/score");

const FILES = ["real.jsonl", "made.jsonl", "real-load.jsonl", "load.jsonl"];
const TIDY = ["real-tidy.json", "made-tidy.json"];
const SCAN_WARNINGS = [
  "RAG_PAGES_LIKELY_SCAN",
  "RAG_PAGES_LOW_TEXT",
  "RAG_PAGES_WITHOUT_TEXT",
];

function loadSet(dir) {
  const hash = crypto.createHash("sha256");
  const lists = FILES.map((name) => {
    const file = path.join(dir, name);
    const text = fs.existsSync(file)
      ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")
      : "";
    hash.update(`${name}\0${text}\0`);
    return text
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  });
  const tidy = {};
  for (const name of TIDY) {
    const tables = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    hash.update(`${name}\0${JSON.stringify(tables)}\0`);
    Object.assign(tidy, tables);
  }
  const docs = path.join(dir, "docs");
  for (const name of fs.readdirSync(docs).sort()) {
    hash.update(`${name}\0`);
    hash.update(fs.readFileSync(path.join(docs, name)));
  }
  return {
    docs,
    tidy,
    sha256: hash.digest("hex"),
    cases: [...lists[0], ...lists[1]],
    loads: [...lists[2], ...lists[3]],
  };
}

/** The chunks of a file and the warnings that loading it gave. */
async function read(loadDocuments, docs, name, keep) {
  const warnings = [];
  const listen = (w) => warnings.push(w);
  process.on("warning", listen);
  try {
    const chunks = await loadDocuments(path.join(docs, name), {
      baseDir: docs,
      ...(keep ? { keepPages: { [name]: [keep] } } : {}),
    });
    // Node emits warnings on the next tick.
    await new Promise((resolve) => setImmediate(resolve));
    return { chunks, warnings };
  } finally {
    process.off("warning", listen);
  }
}

/** Whether the first line of a warning names this page: "pages 1-3, 5". */
function names(warning, page) {
  const list = warning.message.match(
    /\bpages? (\d+(?:-\d+)?(?:, \d+(?:-\d+)?)*)/,
  );
  return (list?.[1] ?? "").split(", ").some((part) => {
    const [from, to = from] = part.split("-").map(Number);
    return from <= page && page <= to;
  });
}

function loadIsWrong({ kind, page, keep }, { chunks, warnings }) {
  const scan = warnings.some(
    (w) => SCAN_WARNINGS.includes(w.code) && names(w, page),
  );
  const onPage = chunks.filter((c) => c.metadata.page === page);
  const kept = onPage.some((c) => c.metadata.kept || c.metadata.keptReason);
  switch (kind) {
    case "scan-not-reported":
      return !scan;
    case "false-scan-warning":
      return scan;
    case "approved-page-lost":
      return !(kept && onPage[0].metadata.keptReason === keep.reason);
    case "wrong-page-kept":
      return kept;
    case "change-not-reported":
      return !warnings.some(
        (w) => w.code.startsWith("RAG_KEEP_PAGES_") && names(w, page),
      );
    default:
      throw new Error(`Unknown kind ${kind}`);
  }
}

async function answerIsWrong(checkAnswer, sources, test) {
  const result = await checkAnswer({
    question: test.question,
    answer: test.answer,
    sources,
    allowAbstention: true,
    allowFraming: true,
  });
  return isRight(test.kind) ? !result.grounded : !result.unsupported.length;
}

/**
 * @returns {{ cells, tidy, lost, breaks, errors }} cells[layout][kind][mode] =
 * [errors, answers]. The others have the same shape: `tidy` and `lost` as
 * above, and `breaks` counts the answers judged wrongly only because of the
 * page break: their twin, the same answer about the same table on one page, is
 * judged rightly.
 */
async function score({ checkAnswer, loadDocuments }, set) {
  const cells = {};
  const tidy = {};
  const lost = {};
  const breaks = {};
  const errors = [];
  const wrong = new Set();
  const known = new Map();
  const add = (into, { layout, kind }, mode, bad) => {
    const cell = (((into[layout] ??= {})[kind] ??= {})[mode] ??= [0, 0]);
    cell[1]++;
    if (bad) cell[0]++;
  };

  const files = new Map();
  for (const test of set.cases) {
    let chunks = [];
    for (const name of test.files) {
      if (!files.has(name))
        files.set(name, (await read(loadDocuments, set.docs, name)).chunks);
      chunks = chunks.concat(files.get(name));
    }
    const page = chunks.filter(
      (c) => c.metadata.source === test.file && c.metadata.page === test.page,
    );
    // The scanned amounts are in no text, so there is nothing to compare with.
    const table =
      test.kind === "amount-only-in-scan"
        ? null
        : (set.tidy[test.id.split("/")[0]] ??
          test.files.flatMap((name) => set.tidy[name]));
    const key = `${table}\0${test.kind}\0${test.question}\0${test.answer}`;
    if (table && !known.has(key))
      known.set(
        key,
        await answerIsWrong(
          checkAnswer,
          table.map((pageContent, i) => ({ id: `table-${i}`, pageContent })),
          test,
        ),
      );
    if (table) add(tidy, test, "tidy", known.get(key));
    for (const [mode, sources] of [
      ["whole", chunks],
      ["page", page],
    ]) {
      const bad = await answerIsWrong(checkAnswer, sources, test);
      add(cells, test, mode, bad);
      if (table) add(lost, test, mode, bad && !known.get(key));
      if (bad) {
        errors.push({ mode, test });
        wrong.add(`${test.id} ${mode}`);
      }
    }
  }
  for (const test of set.cases)
    if (test.twin)
      for (const mode of ["whole", "page"])
        add(
          breaks,
          test,
          mode,
          wrong.has(`${test.id} ${mode}`) && !wrong.has(`${test.twin} ${mode}`),
        );

  for (const test of set.loads) {
    const loaded = await read(loadDocuments, set.docs, test.file, test.keep);
    const bad = loadIsWrong(test, loaded);
    add(cells, test, "load", bad);
    if (bad) errors.push({ mode: "load", test });
  }
  return { cells, tidy, lost, breaks, errors };
}

module.exports = { loadIsWrong, loadSet, names, read, score };

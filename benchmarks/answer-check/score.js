/**
 * Scores checkAnswer on a test set (sources.json + cases.jsonl).
 *
 * A wrong answer is caught when the sentence that holds the mistake is in
 * `unsupported`. A right answer is a false alarm when it isn't `grounded`.
 * Each answer is checked twice: with allowAbstention and allowFraming ("on",
 * what `rag-pipeline query` and the starters use) and without ("off").
 *
 * With them off, checkAnswer reports every "the documents don't say" sentence
 * as unsupported, by design. So a right one isn't counted as a false alarm
 * there.
 */

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MODES = {
  on: { allowAbstention: true, allowFraming: true },
  off: {},
};

const isRight = (kind) => kind.startsWith("right-");
const abstains = (kind) => kind === "right-gap" || kind === "right-scope";

function loadSet(dir) {
  const files = ["sources.json", "cases.jsonl"].map((name) =>
    fs.readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n"),
  );
  return {
    sha256: crypto.createHash("sha256").update(files.join("\0")).digest("hex"),
    sources: JSON.parse(files[0]),
    cases: files[1]
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
  };
}

/** Whether checkAnswer got this case wrong. */
async function isError(checkAnswer, sources, test, mode) {
  const result = await checkAnswer({
    question: test.question,
    answer: test.answer,
    sources: sources[test.source].map((pageContent, i) => ({
      id: `doc-${i + 1}`,
      pageContent,
    })),
    ...MODES[mode],
  });
  if (isRight(test.kind)) return !result.grounded;
  const flagged = result.unsupported.map((u) =>
    typeof u === "string" ? u : (u.text ?? u.sentence ?? ""),
  );
  return !flagged.some((sentence) => !test.bad || sentence.includes(test.bad));
}

/**
 * @returns {{ cells, errors }} cells[layout][kind][mode] = [errors, answers],
 * and the cases it got wrong as [{ mode, test }].
 */
async function score(checkAnswer, set) {
  const cells = {};
  const errors = [];
  for (const test of set.cases)
    for (const mode of Object.keys(MODES)) {
      if (mode === "off" && abstains(test.kind)) continue;
      const kinds = (cells[test.layout] ??= {});
      const cell = ((kinds[test.kind] ??= {})[mode] ??= [0, 0]);
      cell[1]++;
      if (await isError(checkAnswer, set.sources, test, mode)) {
        cell[0]++;
        errors.push({ mode, test });
      }
    }
  return { cells, errors };
}

/** Add up cells: keyBy(layout, kind) names the row, or null to leave it out. */
function sum(cells, keyBy) {
  const rows = {};
  for (const [layout, kinds] of Object.entries(cells))
    for (const [kind, modes] of Object.entries(kinds)) {
      const key = keyBy(layout, kind);
      if (key === null) continue;
      const row = (rows[key] ??= {});
      for (const [mode, [errors, total]] of Object.entries(modes)) {
        const t = (row[mode] ??= [0, 0]);
        t[0] += errors;
        t[1] += total;
      }
    }
  return rows;
}

/** Every cell of `now` with more errors than in `before`. */
function worse(before, now) {
  const out = [];
  for (const [layout, kinds] of Object.entries(before))
    for (const [kind, modes] of Object.entries(kinds))
      for (const [mode, [errors, total]] of Object.entries(modes)) {
        const [e, t] = now[layout]?.[kind]?.[mode] ?? [NaN, 0];
        // Also when the cell has gone or its size changed: not comparable.
        if (!(e <= errors) || t !== total)
          out.push({
            layout,
            kind,
            mode,
            before: [errors, total],
            now: [e, t],
          });
      }
  return out;
}

module.exports = { MODES, isRight, loadSet, score, sum, worse };

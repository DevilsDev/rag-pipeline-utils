'use strict';

/**
 * Two numbers of one kind, each with its own sentence: "Reception answers on
 * 020-7946-0318. The night desk has its own number, 020-7946-0355."
 */

const { splitSentences } = require('../evaluate/scoring');
const { sourceText, root } = require('./claim-words');
const { wordsOf, plain } = require('./statements');

const CODE =
  /(?<![\p{L}\p{N}.,/-])[\p{L}\p{N}]{1,12}(?:-[\p{L}\p{N}]{1,12}){1,5}(?![\p{L}\p{N}/-])/gu;
/** "4471-B" and phone numbers; not "9-18", "2003-2004" or "two-week". */
const isCode = (text) =>
  text.replace(/\P{N}/gu, '').length >= 4 &&
  !/^(?:19|20)\d\d-\d/.test(text) &&
  !/\p{L}{4}/u.test(text);
const codesIn = (text) => [...new Set((text.match(CODE) || []).filter(isCode))];
const shapeOf = (code) => code.replace(/\p{N}/gu, '9').replace(/\p{L}/gu, 'a');

// Words that only say that a number is one
const LABELS = new Set(
  'phone telephone number code call reach line contact dial ring own order'
    .split(' ')
    .map(root),
);
const aboutOf = (text) =>
  wordsOf(plain(text.replace(CODE, ' '))).filter((w) => !LABELS.has(w));

// "It contains a desk" goes on about the order before it
const GOES_ON =
  /^\W*(?:it|its|they|their|this|that|these|those|he|she|his|her|there|here)\b/i;
/** The headings, table rows and sentences of a text. */
function unitsOf(text) {
  const units = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length > 0) {
      units.push(...splitSentences(paragraph.join('\n')));
    }
    paragraph = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || /^[#|]/.test(line)) flush();
    if (/^[#|]/.test(line)) units.push(line);
    else if (line !== '') paragraph.push(line);
  }
  flush();
  return units;
}

const read = new Map();
/** What the sources say of each code, up to the next one. */
function partsOf(source) {
  const text = sourceText(source);
  if (!read.has(text)) {
    if (read.size > 500) read.clear();
    const parts = [];
    if (codesIn(text).length > 1) {
      let heading = [];
      let last = null;
      // The code in the title of a table: all of its rows are about it
      let title = null;
      const ofAll = [];
      for (const unit of unitsOf(text)) {
        const codes = codesIn(unit);
        const words = aboutOf(unit);
        const isRow = unit.startsWith('|');
        if (isRow && title) title.titled = true;
        if (codes.length > 0) {
          last = {
            codes,
            words: new Set([...heading, ...words]),
            sentence: unit,
          };
          parts.push(last);
          if (!isRow) title = last;
        } else if (/^\s*#/.test(unit)) {
          heading = words;
          last = null;
        } else if (last && GOES_ON.test(unit)) {
          for (const w of words) last.words.add(w);
        } else ofAll.push(...words);
      }
      // "All policies cover storms" is said of each
      for (const { words } of parts) for (const w of ofAll) words.add(w);
    }
    read.set(text, parts);
  }
  return read.get(text);
}

/**
 * The sentence on what a claim names, when the claim gives it the number of
 * another sentence. Or null.
 *
 * @param {string} claim
 * @param {Array<string|Object>} sources
 * @returns {{code: string, sentence: string}|null}
 */
function swappedCode(claim, sources) {
  const codes = codesIn(claim);
  if (codes.length !== 1) return null;
  const [code] = codes;
  const parts = sources.flatMap(partsOf);
  const holding = parts.filter((p) => p.codes.includes(code));
  if (holding.length === 0 || holding.some((p) => p.titled)) return null;
  const known = new Set(parts.flatMap((p) => [...p.words]));
  const words = aboutOf(claim).filter((w) => known.has(w));
  if (words.length === 0) return null;
  const right = parts.find(
    (p) =>
      !p.codes.includes(code) &&
      p.codes.some((c) => shapeOf(c) === shapeOf(code)) &&
      words.every((w) => p.words.has(w)),
  );
  // Nothing around the number holds all that the claim says of it
  return right && holding.every((p) => !words.every((w) => p.words.has(w)))
    ? { code, sentence: right.sentence }
    : null;
}

module.exports = { swappedCode };

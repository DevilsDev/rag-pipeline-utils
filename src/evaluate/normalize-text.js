'use strict';

/**
 * Text normalisation shared by tokenizing, sentence splitting and the
 * grounding checks, so a source extracted from a PDF or a web page reads the
 * same as typed text: format characters (zero-width spaces and joiners, soft
 * hyphens, byte-order marks, direction marks) are removed, and NFKC folds
 * full-width digits and letters to ASCII and every kind of space, such as
 * the no-break space, to a plain space. "14kg" reads the same as "14 kg".
 */

const FORMAT_CHAR = /\p{Cf}/u;
const FORMAT_CHARS = /\p{Cf}/gu;
// ASCII text has no format characters and is already NFKC
const NON_ASCII = /[^\x00-\x7F]/;
// Between a number and its unit: "14kg", "2.5m", "10-12cm". Case matters, so
// not in "5G" or "4K"; nor in a name such as "B12m", nor in "$14m"
const GLUED_UNIT =
  /(?<=(?<![\p{L}\p{N}.,$€£-]|[$€£]\s)-?\d[\d.,-]{0,14})(?<=\d)(?=(?:k?g|m[gl]|mcg|[µμ]g|[ckm]?m[23]?|[cd]?[lL]|oz|lbs?|ft|k?Wh|[kM]?W|[GM]Wh|[km]?V|[kMG]?Hz|[KkMGT]B|[MG]bps|mAh|mph|rpm|psi|kcal|dB|ha|kmh|days?|weeks?|months?|years?|hours?|minutes?|seconds?|h(?:ou)?rs?|mins?|secs?|miles?|met(?:er|re)s?|(?:lit|kilomet|centimet|millimet)(?:er|re)s?|(?:kilo|milli)?grams?|kilos?|euros?|EUR|USD|GBP|CHF|SEK|NOK|DKK)(?![\p{L}\p{N}]))|(?<=(?<![\p{L}\p{N}])(?:EUR|USD|GBP|CHF))(?=\d)/gu;
// "10h" and "10 h", not "8h30"
const HOURS =
  /(?<=(?<![\p{L}\p{N}.,:/])\d{1,4}(?:[.,]\d{1,2})?) ?h(?![\p{L}\p{N}/'’])/gu;
// A table's "Date Time" cell: "6/9/2004 1430" is at 14:30
const DATE_AND_TIME =
  /(?<=(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2}) )([01]?\d|2[0-3])([0-5]\d)(?= *(?:\||$))/gm;
// A PDF that writes its spaces as dots: "Kijik.Lake.(site.5)"
const DOTS_FOR_SPACES =
  /(?<![^\s|(])\p{Lu}[\p{L}\d()'’-]*(?:\.[\p{L}\d()'’-]+){2,}(?![^\s|,;:.])/gu;
const spaced = (name) =>
  (name.match(/\p{L}{3,}/gu) || []).length > 1
    ? name.replace(/\.(?!\d)|(?<!\d)\./g, ' ')
    : name;

/**
 * @param {string} text
 * @returns {string} The text with format characters removed, in NFKC, and a
 *   space between a number and its unit; "10h" is "10 hours", and
 *   "6/9/2004 1430" in a table is "6/9/2004 14:30"
 */
function normalizeText(text) {
  let source = String(text);
  if (NON_ASCII.test(source)) {
    source = source.replace(FORMAT_CHARS, '').normalize('NFKC');
  }
  return source
    .replace(GLUED_UNIT, ' ')
    .replace(HOURS, ' hours')
    .replace(DATE_AND_TIME, '$1:$2')
    .replace(DOTS_FOR_SPACES, spaced);
}

/**
 * normalizeText one character at a time, without that space, keeping where each character of
 * the result came from, so positions found in the normalised text can be
 * mapped back to the original (sentence splitting returns the original
 * text). Per character, NFKC doesn't compose combining marks with the
 * letter before them, which doesn't move any sentence boundary.
 *
 * @param {string} text
 * @returns {{ text: string, offsets: number[] }} `offsets[i]` is the index in
 *   `text` of the character that produced character i of the result;
 *   `offsets[result.length]` is `text.length`
 */
function normalizeWithOffsets(text) {
  const source = String(text);
  if (!NON_ASCII.test(source)) {
    const offsets = new Array(source.length + 1);
    for (let i = 0; i <= source.length; i++) offsets[i] = i;
    return { text: source, offsets };
  }
  let out = '';
  const offsets = [];
  let i = 0;
  for (const char of source) {
    if (!FORMAT_CHAR.test(char)) {
      const folded = char.normalize('NFKC');
      out += folded;
      for (let k = 0; k < folded.length; k++) offsets.push(i);
    }
    i += char.length;
  }
  offsets.push(source.length);
  return { text: out, offsets };
}

module.exports = { normalizeText, normalizeWithOffsets };

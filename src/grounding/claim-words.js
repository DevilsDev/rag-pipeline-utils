'use strict';

/**
 * The words the abstention and borrowed-number checks compare: what a text is
 * about, apart from its numbers and their units.
 */

const { tokenize, extractNumbers, STOPWORDS } = require('../evaluate/scoring');

// Words that give a number's unit or bound, not what it is about: "up to
// 300 euros", "two days per week". They are not the subject of a clause.
const UNIT_WORDS = new Set(
  (
    'up over under least most about around once twice per each every a an ' +
    'day days week weeks month months year years hour hours minute minutes ' +
    'euro euros eur dollar dollars usd pound pounds percent time times ' +
    'maximum minimum max min total'
  ).split(' '),
);

/** A token as a number value ("300", "twenty" -> "20"), or null. */
function numberOf(token) {
  if (/^\d+$/.test(token)) return String(Number(token));
  const { values } = extractNumbers(token);
  return token !== 'one' && values.length === 1 ? values[0] : null;
}

/** The content words of a text: no stopwords, numbers or unit words. */
function subjectOf(text) {
  return [
    ...new Set(
      tokenize(text)
        .filter(
          (t) =>
            !STOPWORDS.has(t) &&
            !UNIT_WORDS.has(t) &&
            t !== 'one' &&
            numberOf(t) === null,
        )
        .map(stem),
    ),
  ];
}

/** A token without a plural "s", for loose matching ("days", "policies"). */
function stem(token) {
  if (token.length > 4 && token.endsWith('ies'))
    return `${token.slice(0, -3)}y`;
  if (token.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

/** A word without its ending, so "working from home" is "work from home". */
function root(token) {
  const word = stem(token);
  const cut = word.replace(/(?:ing|ed)$/, '');
  if (cut === word || cut.length < 3) return word.replace(/(?<=\w{3})e$/, '');
  return cut.replace(/([^aeiouls])\1$/, '$1').replace(/ll$/, 'l');
}

/** Text of a source in the shapes the checks accept. */
function sourceText(source) {
  if (typeof source === 'string') return source;
  if (!source) return '';
  return (
    source.content ||
    source.pageContent ||
    source.text ||
    (source.node && (source.node.text || source.node.content)) ||
    ''
  );
}

module.exports = {
  UNIT_WORDS,
  numberOf,
  subjectOf,
  stem,
  root,
  sourceText,
};

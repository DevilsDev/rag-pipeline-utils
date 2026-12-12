'use strict';

/**
 * Abstentions: answers that say the sources don't hold the answer ("I don't
 * know", "The handbook doesn't say"). Such a sentence makes no claim, so it
 * is not a hallucination; what matters is whether abstaining was right,
 * which depends on whether the sources cover the question.
 */

const {
  splitSentences,
  tokenize,
  STOPWORDS,
} = require('../evaluate/scoring');

// What the answer refers to when it abstains.
const SOURCE_NOUNS =
  '(?:context|contexts|documents?|docs|sources?|passages?|text|texts|information|materials?|handbook|manual|policy|policies|guide|records?|data|knowledge base|excerpts?|files?|articles?|pages?|search results|results)';
const NEGATED_VERB =
  '(?:doesn[\'’]t|does not|don[\'’]t|do not|didn[\'’]t|did not|isn[\'’]t|is not|aren[\'’]t|are not|wasn[\'’]t|was not)';
const REPORT_VERB =
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give|tell|indicate|answer|have)';

/**
 * Patterns for a sentence that abstains. Kept narrow on purpose: a claim
 * that merely contains "not" ("Guests are not allowed") must not match.
 */
const ABSTENTION_PATTERNS = [
  /^\s*(?:sorry,?\s*)?i\s+(?:do\s+not|don['’]t|really\s+don['’]t)\s+know\b/i,
  /^\s*i['’]?m\s+not\s+sure\b/i,
  /^\s*i\s+am\s+not\s+sure\b/i,
  /\bi\s+(?:could\s+not|couldn['’]t|cannot|can['’]t|was\s+unable\s+to|am\s+unable\s+to|did\s+not|didn['’]t)\s+(?:find|locate|see|determine|answer)\b/i,
  /\b(?:i\s+(?:do\s+not|don['’]t)\s+have|there\s+is\s+no|there['’]s\s+no|there\s+are\s+no)\s+(?:information|details?|mention|answer)\s+(?:about|on|regarding|for|of|in|to)\b/i,
  /^\s*no\s+(?:information|details?|mention)\b.*\b(?:was|were|is|are|could\s+be)\s+(?:found|available|provided|given)\b/i,
  new RegExp(
    `\\b${SOURCE_NOUNS}\\s+(?:provided\\s+|given\\s+|available\\s+)?${NEGATED_VERB}\\s+(?:\\w+\\s+){0,2}${REPORT_VERB}\\b`,
    'i',
  ),
  new RegExp(
    `\\bnot\\s+(?:mentioned|covered|specified|stated|included|addressed|described|found|available|provided)\\s+(?:anywhere\\s+)?in\\s+(?:the\\s+|these\\s+|those\\s+|your\\s+|any\\s+(?:of\\s+the\\s+)?)?(?:provided\\s+|given\\s+|available\\s+)?${SOURCE_NOUNS}\\b`,
    'i',
  ),
  // "They cover remote work and leave, but nothing on pets."
  /\b(?:but|and)\s+(?:say\s+|have\s+|contain\s+|mention\s+)?nothing\s+(?:on|about|regarding|concerning)\b/i,
  /\b(?:cannot|can['’]t|unable\s+to)\s+(?:answer|tell|say|determine)\b.*\b(?:based\s+on|from|with)\s+(?:the\s+)?(?:provided|given|available)?\s*(?:context|documents?|sources?|information)\b/i,
];

/**
 * A sentence that says what the sources cover, such as "They cover only
 * remote work and paid leave." Next to an abstention it explains the gap,
 * so it counts as part of the abstention; on its own it does not.
 */
const SCOPE_PATTERN = new RegExp(
  `^\\s*(?:they|these|those|it|(?:the|these|those|your|our)\\s+(?:reference\\s+|provided\\s+|available\\s+|retrieved\\s+)?${SOURCE_NOUNS})\\s+(?:only\\s+|mainly\\s+|mostly\\s+)?(?:cover|covers|address|addresses|discuss|discusses|deal\\s+with|deals\\s+with|talk\\s+about|talks\\s+about|focus\\s+on|focuses\\s+on|are\\s+about|is\\s+about|are\\s+only\\s+about|is\\s+only\\s+about|describe|describes)\\b`,
  'i',
);

// Numbers as written ("300", "1,000", "2.5"), without thousands separators
function numbersIn(text) {
  return (String(text || '').match(/\d+(?:[.,]\d+)*/g) || []).map((n) =>
    n.replace(/,(?=\d{3}\b)/g, ''),
  );
}

/**
 * Whether one sentence says what the sources cover (see SCOPE_PATTERN).
 * A sentence with a number counts only when `sources` are given and every
 * number in it appears in them: "They cover remote work (up to 300 euros
 * for a home office)" when a source says 300, not when none does.
 * @param {string} sentence
 * @param {Array<string|Object>} [sources]
 * @returns {boolean}
 */
function isScope(sentence, sources) {
  const text = String(sentence || '');
  if (!SCOPE_PATTERN.test(text)) return false;
  const numbers = numbersIn(text);
  if (numbers.length === 0) return true;
  if (!sources || sources.length === 0) return false;
  const known = new Set(
    sources.flatMap((source) => numbersIn(sourceText(source))),
  );
  return numbers.every((n) => known.has(n));
}

/**
 * Whether one sentence abstains.
 * @param {string} sentence
 * @returns {boolean}
 */
function isAbstention(sentence) {
  const text = String(sentence || '');
  return ABSTENTION_PATTERNS.some((pattern) => pattern.test(text));
}

// Question words that say what kind of answer is wanted, not what about.
const QUESTION_WORDS = new Set([
  'long',
  'many',
  'much',
  'often',
  'get',
  'gets',
  'got',
  'tell',
  'know',
  'please',
  'any',
  'there',
  'whats',
  'whos',
  'hows',
]);

/** A token without a plural "s", for loose matching ("days", "policies"). */
function stem(token) {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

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

/**
 * How much of the question the sources mention: the share of the
 * question's content words (stopwords and question words left out) that
 * appear in any source. A rough, word-level signal: a source can mention
 * every word and still not answer.
 *
 * @param {string} question
 * @param {Array<string|Object>} sources
 * @returns {number|null} 0..1, or null when the question has no content words
 */
function questionCoverage(question, sources) {
  const terms = [
    ...new Set(
      tokenize(question || '')
        .filter((t) => !STOPWORDS.has(t) && !QUESTION_WORDS.has(t))
        .map(stem),
    ),
  ];
  if (terms.length === 0) return null;
  const vocabulary = new Set();
  for (const source of sources || []) {
    for (const token of tokenize(sourceText(source))) {
      vocabulary.add(stem(token));
    }
  }
  const found = terms.filter((t) => vocabulary.has(t)).length;
  return found / terms.length;
}

// A question that asks when something happened or will happen: "When did
// the policy take effect?", "What year was it introduced?". "When can I work
// remotely?" asks for conditions and "When is the deadline?" may be
// answered by "within 30 days", so neither counts.
const ASKS_FOR_DATE = [
  /\bwhen\s+(?:did|was|were|will|has|have|had)\b/i,
  /\b(?:what|which)\s+(?:exact\s+|specific\s+)?(?:date|day|year|month|time\s+of\s+year|quarter)\b/i,
  /\b(?:since|until|till|by)\s+when\b/i,
  /\bhow\s+long\s+ago\b/i,
];

const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

// What a source would need to answer it: a year, a month, a weekday, a
// numeric date or a quarter. "Every year", "to the next year" or a
// version number (4.3.3) is not a date.
const DATE_IN_SOURCE = new RegExp(
  [
    '\\b(?:1[89]|20|21)\\d{2}\\b',
    `\\b(?:${MONTHS})\\.?\\s+\\d{1,2}\\b`,
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})\\b`,
    `\\b(?:in|since|from|until|by|on|of|during|before|after)\\s+(?:${MONTHS})\\b`,
    '\\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b',
    '\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b',
    '\\b\\d{1,2}[/.]\\d{1,2}[/.](?:\\d{4}|\\d{2})\\b',
    '\\bq[1-4]\\b',
  ].join('|'),
  'i',
);

/**
 * What kind of answer a question asks for, when the words alone don't show
 * it: 'date' for "When did…" or "What year…", otherwise null.
 * @param {string} question
 * @returns {'date'|null}
 */
function askedFor(question) {
  const text = String(question || '');
  return ASKS_FOR_DATE.some((p) => p.test(text)) ? 'date' : null;
}

/**
 * Whether the sources hold what the question asks for (see askedFor): for a
 * date question, a date of some kind. True when it asks for nothing special.
 * @param {string} question
 * @param {Array<string|Object>} sources
 * @returns {boolean}
 */
function sourcesHoldAsked(question, sources) {
  if (askedFor(question) !== 'date') return true;
  return (sources || []).some((source) =>
    DATE_IN_SOURCE.test(sourceText(source)),
  );
}

/**
 * @typedef {Object} AbstentionCheck
 * @property {boolean} abstained - At least one sentence says the sources
 *   don't hold the answer
 * @property {boolean} partial - Some sentences abstain and others make claims
 * @property {string[]} sentences - The sentences that abstain
 * @property {number|null} coverage - Share of the question's content words
 *   found in the sources; null without a question
 * @property {boolean|null} covered - coverage >= minCoverage, and for a
 *   question that asks for a date ("When did…", "What year…"), the sources
 *   hold a date; null without a question
 * @property {'date'} [missing] - Set when the sources have the question's
 *   words but not the date it asks for
 * @property {'answered'|'abstained'|'correct_abstention'|'unneeded_abstention'|'should_abstain'} verdict
 *   - Without a question: 'answered' or 'abstained'. With one:
 *   'correct_abstention' (abstained, sources don't cover the question),
 *   'unneeded_abstention' (abstained, but the sources seem to cover it),
 *   'should_abstain' (answered, though the sources don't cover it), or
 *   'answered'
 */

/**
 * Check whether an answer abstains, and whether it should have.
 *
 * @example
 * checkAbstention({
 *   question: "How long is parental leave?",
 *   answer: "The handbook doesn't say how long parental leave is.",
 *   sources: ["Full-time employees receive twenty days of paid vacation."],
 * }).verdict; // "correct_abstention"
 *
 * @param {Object} params
 * @param {string} params.answer
 * @param {Array<string|Object>} [params.sources]
 * @param {string} [params.question]
 * @param {number} [params.minCoverage=0.5] - Coverage at which the sources count as covering the question
 * @returns {AbstentionCheck}
 */
function checkAbstention({ answer, sources, question, minCoverage = 0.5 }) {
  if (typeof answer !== 'string') {
    throw new TypeError('answer must be a string');
  }
  const all = answer.trim() ? splitSentences(answer) : [];
  let sentences = all.filter(isAbstention);
  // "They cover only remote work and leave." explains an abstention
  if (sentences.length > 0) {
    sentences = all.filter((s) => isAbstention(s) || isScope(s, sources));
  }
  const abstained = sentences.length > 0;
  const partial = abstained && sentences.length < all.length;
  const coverage = question ? questionCoverage(question, sources) : null;
  let covered = coverage === null ? null : coverage >= minCoverage;
  // Right topic, no date: "When did the policy take effect?" against a
  // policy that never says when. Abstaining is right there.
  let missing;
  if (covered && !sourcesHoldAsked(question, sources)) {
    covered = false;
    missing = 'date';
  }

  let verdict;
  if (covered === null) verdict = abstained ? 'abstained' : 'answered';
  else if (abstained)
    verdict = covered ? 'unneeded_abstention' : 'correct_abstention';
  else verdict = covered ? 'answered' : 'should_abstain';

  return {
    abstained,
    partial,
    sentences,
    coverage,
    covered,
    ...(missing && { missing }),
    verdict,
  };
}

module.exports = {
  checkAbstention,
  isAbstention,
  isScope,
  questionCoverage,
  askedFor,
};

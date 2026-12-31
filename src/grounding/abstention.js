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
  extractNumbers,
  STOPWORDS,
} = require('../evaluate/scoring');
const {
  UNIT_WORDS,
  numberOf,
  subjectOf,
  stem,
  root,
  sourceText,
} = require('./claim-words');
const { borrowedNumber } = require('./borrowed-number');
const { sourcesAnswer, topicOf } = require('./covered-topic');
const { saysGap, maybeClaim, SOURCE } = require('./gap-sentence');
const { compareStatements } = require('./compare-statements');

// What the answer refers to when it abstains.
const SOURCE_NOUNS =
  '(?:context|contexts|documents?|docs|sources?|passages?|text|texts|information|materials?|handbook|leaflet|brochure|website|manual|policy|policies|guides?|guidelines|rules|sections?|records?|data|knowledge base|excerpts?|files?|articles?|pages?|search results|results)';
const NEGATED_VERB =
  "(?:doesn['’]t|does not|don['’]t|do not|didn['’]t|did not|isn['’]t|is not|aren['’]t|are not|wasn['’]t|was not)";
const REPORT_VERB =
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give|tell|indicate|answer|have)';

// What a source lacks, and on what: "no rule on", "nothing about"
const NOTHING =
  '(?:nothing|no\\s+(?:specific\\s+|explicit\\s+|further\\s+)?(?:information|details?|mention|rules?|guidance|sections?|provisions?|reference))';
const ON = '(?:about|on|regarding|concerning|of)\\b';

/**
 * Patterns for a sentence that abstains. Kept narrow on purpose: a claim
 * that merely contains "not" ("Guests are not allowed") must not match.
 */
const ABSTENTION_PATTERNS = [
  /^\s*(?:sorry,?\s*)?i\s+(?:do\s+not|don['’]t|really\s+don['’]t)\s+know\b/i,
  /^\s*i['’]?m\s+not\s+sure\b/i,
  /^\s*i\s+am\s+not\s+sure\b/i,
  /\bi\s+(?:could\s+not|couldn['’]t|cannot|can['’]t|was\s+unable\s+to|am\s+unable\s+to|did\s+not|didn['’]t)\s+(?:find|locate|see|determine|answer)\b/i,
  /\b(?:i\s+(?:do\s+not|don['’]t)\s+have|there\s+is\s+no|there['’]s\s+no|there\s+are\s+no)\s+(?:information|details?|mention|answer)\s+(?:about|on|regarding|for|of|to)\b/i,
  /^\s*no\s+(?:information|details?|mention)\s+(?:about|on|of|regarding|for|here|in|(?:is|are|was|were|could))\b.*\b(?:was|were|is|are|could\s+be)\s+(?:found|available|provided|given)\b/i,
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
  // "The handbook has no rule on gyms." "The policies say nothing about dogs."
  new RegExp(
    `\\b${SOURCE_NOUNS}\\s+(?:here\\s+)?(?:has|have|had|says?|contains?|gives?|makes?|offers?|holds?|provides?|includes?|states?)\\s+${NOTHING}\\s+${ON}`,
    'i',
  ),
  new RegExp(`\\b${SOURCE_NOUNS}\\s+(?:is|are)\\s+silent\\s+${ON}`, 'i'),
  // "There is nothing about dogs in these documents." "There's no section on…"
  new RegExp(
    `\\bthere(?:['’]s|\\s+is|\\s+are|\\s+was|\\s+were)\\s+${NOTHING}\\s+(?:here\\s+|in\\s+[^,.;]{1,40}?\\s+)?${ON}`,
    'i',
  ),
  // "I don't see anything about bikes."
  new RegExp(
    `\\bi\\s+(?:do\\s+not|don['’]t)\\s+(?:see|find)\\s+(?:anything|any\\s+(?:information|mention|details?|rules?))\\s+${ON}`,
    'i',
  ),
  // "I found no information about a canteen." "I see nothing on gyms."
  new RegExp(
    `\\bi\\s+(?:can\\s+)?(?:find|found|see|saw)\\s+${NOTHING}\\s+(?:here\\s+)?${ON}`,
    'i',
  ),
  // "The rules make no reference to phones." "Nothing is said about pets."
  new RegExp(
    `\\b${SOURCE_NOUNS}\\s+(?:here\\s+)?(?:make|makes|contain|contains|have|has|include|includes)\\s+no\\s+(?:reference|mention|references)\\s+(?:to|of)\\b`,
    'i',
  ),
  /\bnothing\s+is\s+(?:said|stated|mentioned|specified)\s+(?:here\s+)?(?:about|on|regarding|concerning)\b/i,
  // "Pets don't come up in the documents." "Uniforms are not part of these
  // documents."
  new RegExp(
    `\\b(?:(?:do|does)(?:n['’]t|\\s+not)\\s+come\\s+up|(?:is|are)(?:n['’]t|\\s+not)\\s+part)\\s+(?:in|of)\\s+(?:any\\s+of\\s+)?(?:the|these|those|this|your)\\s+(?:\\w+\\s+)?(?:documents?|docs|sources?|context|texts?|excerpts?|passages?|materials?|information|handbook|rules)\\b`,
    'i',
  ),
  // "Based on the documents, I can't tell whether…"
  new RegExp(
    `^\\s*(?:based\\s+on|from|going\\s+by)\\s+(?:the\\s+|these\\s+|your\\s+)?(?:\\w+\\s+)?${SOURCE_NOUNS}[^,]{0,40},?\\s+(?:i\\s+(?:cannot|can['’]t|am\\s+unable\\s+to)|it\\s+is(?:n['’]t|\\s+not)\\s+possible\\s+to)\\s+(?:tell|say|determine|answer|know)\\b`,
    'i',
  ),
  // "None of the documents mention…" "Nothing in the rules covers a gym."
  new RegExp(
    `^\\s*(?:none|nothing)\\s+(?:of|in)\\s+(?:the\\s+|these\\s+|those\\s+|your\\s+|our\\s+)?(?:\\w+\\s+)?${SOURCE_NOUNS}\\s+(?:mentions?|covers?|says?|address(?:es)?|discuss(?:es)?|describes?|explains?|specif(?:y|ies)|states?)\\b`,
    'i',
  ),
  /\b(?:cannot|can['’]t|unable\s+to)\s+(?:answer|tell|say|determine)\b.*\b(?:based\s+on|from|with)\s+(?:the\s+)?(?:provided|given|available)?\s*(?:context|documents?|sources?|information)\b/i,
];

/**
 * A sentence that says what the sources cover, such as "They cover only
 * remote work and paid leave." Next to an abstention it explains the gap,
 * so it counts as part of the abstention; on its own it does not.
 */
const SCOPE_PATTERN = new RegExp(
  `^\\s*(?:they|these|those|it|${SOURCE})\\s+(?:only\\s+|mainly\\s+|mostly\\s+)?(?:cover|covers|address|addresses|discuss|discusses|deal\\s+with|deals\\s+with|talk\\s+about|talks\\s+about|focus\\s+on|focuses\\s+on|are\\s+about|is\\s+about|are\\s+only\\s+about|is\\s+only\\s+about|describe|describes)\\b`,
  'i',
);

// Where a list of what the sources cover breaks into clauses: commas that
// don't sit inside a number ("1,000"), semicolons, colons, "and", "or", "but"
const CLAUSE_BREAK =
  /(?<!\d),|,(?!\d{3}\b)|[;:]|\b(?:and|or|but|plus|while|whereas)\b/i;

// Unit words that only bound a number ("up to", "per"): not checked as units
const BOUNDS = new Set(
  'up over under least most about around once twice per each every a an'.split(
    ' ',
  ),
);

/**
 * The clauses of a scope sentence that hold a number, each with its
 * numbers (as values, "twenty" and "20" both "20"), the unit word after
 * each number ("days", "euros") and its subject: its other content words.
 * The words that open the sentence ("They only cover") are left out. A
 * clause inside brackets with no subject of its own ("(up to 300 euros)")
 * takes the subject of the text before the bracket ("remote work").
 */
function numberedClauses(sentence) {
  const text = String(sentence).replace(SCOPE_PATTERN, ' ');
  const groups = [{ text: text.replace(/\([^()]*\)/g, ' , '), head: [] }];
  for (const match of text.matchAll(/([^(),;]*)\(([^()]*)\)/g)) {
    groups.push({ text: match[2], head: subjectOf(match[1]) });
  }
  const clauses = [];
  for (const group of groups) {
    for (const part of group.text.split(CLAUSE_BREAK)) {
      const numbers = [...new Set(extractNumbers(part || '').values)];
      if (numbers.length === 0) continue;
      const tokens = tokenize(part);
      const units = [];
      tokens.forEach((token, i) => {
        const next = tokens[i + 1];
        if (numberOf(token) !== null && next && UNIT_WORDS.has(next)) {
          units.push(stem(next));
        }
      });
      const subject = subjectOf(part);
      clauses.push({
        numbers,
        units: units.filter((u) => !BOUNDS.has(u)),
        subject: subject.length > 0 ? subject : group.head,
        head: group.head,
      });
    }
  }
  return clauses;
}

/** The sentences of the sources, each with its words and number values. */
function sourceSentences(sources) {
  return sources.flatMap((source) =>
    splitSentences(sourceText(source)).map((text) => ({
      words: new Set(tokenize(text).map(stem)),
      numbers: new Set(extractNumbers(text).parts),
    })),
  );
}

/**
 * Whether the sources state a clause's numbers, with their unit words, for
 * the clause's subject: in a source sentence that has every subject word,
 * or else in each of the sentences that share the most of them (ties broken
 * by the words before the clause's bracket). "a home office allowance of up to
 * 180 euros" fails, because the sentence about the home office allowance
 * says 300 and 180 is a hotel rate; "paid vacation of ten days" fails,
 * because ten days is sick leave.
 */
function stated(clause, sentences) {
  if (clause.subject.length === 0) return false;
  const shared = (words, sentence) =>
    words.filter((w) => sentence.words.has(w)).length;
  const holds = (sentence) =>
    clause.numbers.every((n) => sentence.numbers.has(n)) &&
    clause.units.every((u) => sentence.words.has(u));
  // A sentence with every subject word names the same thing: one of them
  // must hold the numbers ("sick leave of ten days" against both sentences
  // on sick leave)
  const whole = sentences.filter(
    (sentence) => shared(clause.subject, sentence) === clause.subject.length,
  );
  if (whole.length > 0) return whole.some(holds);
  // Otherwise the closest sentences, by the clause's own words and then by
  // the words before its bracket, must all hold them
  let closest = [];
  let best = [0, 0];
  for (const sentence of sentences) {
    const score = [
      shared(clause.subject, sentence),
      shared(clause.head, sentence),
    ];
    if (score[0] === 0) continue;
    const order = score[0] - best[0] || score[1] - best[1];
    if (order > 0) {
      best = score;
      closest = [sentence];
    } else if (order === 0) {
      closest.push(sentence);
    }
  }
  // A subject word they lack, but that another source sentence has, says the
  // number is on something else: "working from home for up to ten days"
  // against "Working from another country … ten working days", with a home
  // office mentioned elsewhere (F-036)
  const elsewhere = (word, sentence) =>
    !sentence.words.has(word) && sentences.some((s) => s.words.has(word));
  return (
    closest.length > 0 &&
    closest.every(
      (sentence) =>
        holds(sentence) &&
        !clause.subject.some((word) => elsewhere(word, sentence)),
    )
  );
}

/**
 * Whether one sentence says what the sources cover (see SCOPE_PATTERN).
 * A sentence with a number, in digits or in words, counts only when
 * `sources` are given and they state each number for what the sentence
 * ties it to: "They cover remote work (up to 300 euros for a home office)"
 * when a source says the home office allowance is 300 euros, not when none
 * does or when 300 euros is a hotel rate.
 * @param {string} sentence
 * @param {Array<string|Object>} [sources]
 * @returns {boolean}
 */
function isScope(sentence, sources) {
  const text = String(sentence || '');
  if (!SCOPE_PATTERN.test(text)) return false;
  const clauses = numberedClauses(text);
  if (clauses.length === 0) return !/\d/.test(text);
  if (!sources || sources.length === 0) return false;
  const { misplaced, confirmed, dropsCondition } = compareStatements(
    text,
    sources,
  );
  if (misplaced) return false;
  // Also with the policy in a heading or a table's column, but not without
  // the source's condition ("two days per week" with a manager's approval)
  if (confirmed && !dropsCondition) return true;
  const sentences = sourceSentences(sources);
  return (
    clauses.every((clause) => stated(clause, sentences)) &&
    borrowedNumber(text, sources) === null
  );
}

// Where a sentence turns from what the sources lack to what they hold:
// "…doesn't mention pets, only remote work", "…; it covers travel"
const TURN =
  /[;:–—]|\s-\s|,?\s\b(?:but|though|although|however|whereas|while)\b|,\s*(?=(?:only|just|it|they|which)\b)|\((?=(?:only|just|it|they|the)\b)|,\s*and\b|\sand\s(?=(?:it|they|the|only|just|you|your|there|sets?|says?|states?|gives?|allows?|limits?|caps?|covers?)\b)|\.\s/i;

/**
 * The runs of an abstaining sentence that don't abstain, each in one piece:
 * "for the Mill branch, a locker is 15 euros" of "The guide doesn't mention
 * dogs, but for the Mill branch, a locker is 15 euros."
 */
function claimsBeside(text, sources) {
  const runs = [];
  let run = '';
  for (const part of text.split(new RegExp(`(${TURN.source})`, 'i'))) {
    if (part && isAbstention(part, sources)) {
      runs.push(run);
      run = '';
    } else {
      run += part || '';
    }
  }
  return [...runs, run]
    .map((r) => r.replace(new RegExp(`^(?:${TURN.source})\\s*`, 'i'), ''))
    .filter((r) => extractNumbers(r).values.length > 0);
}
const misplacedIn = (claim, sources) =>
  compareStatements(claim, sources).misplaced !== null;

/**
 * Whether an abstaining sentence also gives a number the sources don't
 * state for what it ties it to: "The handbook doesn't mention pets, only
 * working from home for up to ten days per year" when ten days is the limit
 * for working from another country. Only the parts that don't abstain are
 * read, so "The handbook doesn't say whether 3 days' notice is enough" makes
 * no claim.
 * @param {string} sentence - One that abstains (see isAbstention)
 * @param {Array<string|Object>} [sources]
 * @returns {boolean}
 */
function hasWrongNumber(sentence, sources) {
  if (!sources || sources.length === 0) return false;
  const text = String(sentence).replace(/\s+/g, ' ');
  if (claimsBeside(text, sources).some((c) => misplacedIn(c, sources))) {
    return true;
  }
  const claims = text
    .split(TURN)
    .filter((part) => part && !isAbstention(part, sources))
    .filter((part) => extractNumbers(part).values.length > 0);
  if (claims.length === 0) return false;
  const held = new Set(sourceSentences(sources).flatMap((s) => [...s.numbers]));
  return claims.some(
    (claim) =>
      extractNumbers(claim).values.some((n) => !held.has(n)) ||
      borrowedNumber(claim, sources) !== null,
  );
}

// "A canteen isn't covered." "Travelling with a partner is not mentioned."
const NOT_MENTIONED = new RegExp(
  `^\\s*(?:(?:unfortunately|sorry|no|however),?\\s+)?([^,.;:]{1,80}?)\\s+(?:is|are|was|were)(?:n['’]t|\\s+not)\\s+(?:\\w+ly\\s+)?(mentioned|addressed|discussed|described|specified|stated|covered|included|listed)(?:\\s+(?:here|anywhere|at\\s+all|in\\s+(?:any\\s+of\\s+)?(?:this|these|it|them|(?:(?:the|these|those|your|our)\\s+)?(?:\\w+\\s+)?${SOURCE_NOUNS})))*\\s*(?=[.!;–—]|,\\s*(?:and|but|though|although|only)\\b|\\s(?:but|though|although)\\b|$)`,
  'i',
);
// Sources where "covered" is a benefit, so "X isn't covered" is a rule
const COVER_IS_BENEFIT =
  /\b(?:is|are|be|also|only|fully|not)\s+(?:covered|included)\b|\b(?:insur\w+|warrant\w+|coverage)\b/i;

/**
 * Whether a sentence says that a thing isn't mentioned, and the sources
 * bear it out. Unlike "The handbook doesn't mention…", "Dental treatment
 * isn't covered" can be a rule, so what it names must be missing from the
 * sources: one of its words for "mentioned", all of them for "covered" and
 * "included", which also need sources that don't use those words of a
 * benefit.
 * @param {string} sentence
 * @param {Array<string|Object>} [sources]
 * @returns {boolean}
 */
function isNotMentioned(sentence, sources) {
  const match = NOT_MENTIONED.exec(String(sentence || ''));
  if (!match || !sources || sources.length === 0) return false;
  const named = subjectOf(match[1]);
  if (named.length === 0 || extractNumbers(match[1]).values.length > 0) {
    return false;
  }
  const words = new Set(
    sources.flatMap((source) => tokenize(sourceText(source)).map(stem)),
  );
  const missing = named.filter((word) => !words.has(word));
  if (!/^(?:covered|included)$/i.test(match[2])) return missing.length > 0;
  return (
    missing.length === named.length &&
    !sources.some((source) => COVER_IS_BENEFIT.test(sourceText(source)))
  );
}

/**
 * Whether a sentence that may as well be a claim ("The menu leaves out
 * pork.", "The terrace isn't covered.") is about something else than the
 * question.
 */
function offTopic(sentence, question) {
  if (!maybeClaim(sentence) && !NOT_MENTIONED.test(sentence)) return false;
  if (BY_SOURCE.test(sentence)) return false;
  const topic = topicOf(sentence);
  const named = subjectOf((topic && topic.topic) || sentence).map(root);
  const asked = new Set(subjectOf(question).map(root));
  return named.length > 0 && !named.some((word) => asked.has(word));
}
const BY_SOURCE = new RegExp(
  `\\b(?:in|from|by|within)\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
  'i',
);

/**
 * Whether one sentence abstains.
 * @param {string} sentence
 * @param {Array<string|Object>} [sources] - Needed for a sentence that
 *   doesn't name the sources ("A canteen isn't mentioned.")
 * @param {string} [question] - What a sentence that may as well be a claim
 *   ("The terrace isn't covered.") must be about
 * @returns {boolean}
 */
function isAbstention(sentence, sources, question) {
  const text = String(sentence || '');
  if (question && offTopic(text, question)) return false;
  return (
    ABSTENTION_PATTERNS.some((pattern) => pattern.test(text)) ||
    saysGap(text) ||
    isNotMentioned(text, sources)
  );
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
 * @property {string[]} [contradicted] - Sentences that say the sources
 *   don't hold something they do ("The rules don't mention fire drills."),
 *   when there are any. They are not in `sentences`, so `allowAbstention`
 *   doesn't excuse them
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
  const abstained = all.some((s) => isAbstention(s, sources, question));
  // "The rules don't mention fire drills", when they do
  const contradicted = all.filter(
    (s) =>
      isAbstention(s, sources, question) &&
      sourcesAnswer(s, sources, question) !== null,
  );
  // "They cover only remote work and leave." explains an abstention
  const sentences = !abstained
    ? []
    : all.filter((s) =>
        isAbstention(s, sources, question)
          ? !contradicted.includes(s) && !hasWrongNumber(s, sources)
          : isScope(s, sources),
      );
  const partial =
    abstained && sentences.length + contradicted.length < all.length;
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
    ...(contradicted.length > 0 && { contradicted }),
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
  stem,
  subjectOf,
  sourceText,
};

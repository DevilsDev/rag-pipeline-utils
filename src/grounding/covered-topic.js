'use strict';

/**
 * Whether the sources hold what an abstaining sentence says they lack: "The
 * rules don't mention fire drills" when a rule says how often they are held.
 */

const { extractNumbers, tokenize, STOPWORDS } = require('../evaluate/scoring');
const { root, UNIT_WORDS, numberOf } = require('./claim-words');
const { indexOf, unnamed } = require('./compare-statements');
const { GENERIC, plain } = require('./statements');

const NOUN =
  '(?:context|contexts|documents?|documentation|docs|sources?|passages?|texts?|information|materials?|handbook|manual|polic(?:y|ies)|guides?|guidelines|rules?|sections?|records?|data|knowledge base|excerpts?|files?|articles?|pages?|results|leaflet|brochure|website|contract|terms|conditions)';
const NEGATED =
  "(?:doesn['’]t|does\\s+not|don['’]t|do\\s+not|didn['’]t|did\\s+not)";
const REPORT =
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give|tell|indicate|answer|have)';
const BE_NOT = "(?:is|are|was|were)(?:n['’]t|\\s+not)";
const TOLD =
  '(?:mentioned|covered|specified|stated|included|addressed|described|found|available|provided|discussed|listed)';

// What the sentence says is missing: its last group. Before it, the subject
// of "The Standard policy doesn't cover…"
const TOPICS = [
  new RegExp(
    `^(.*?\\b${NOUN}(?:\\s+(?:provided|given|available|here|i\\s+have|on\\s+\\S+))?)\\s+${NEGATED}\\s+(?:\\w+ly\\s+|actually\\s+|even\\s+)?${REPORT}\\b(.*)$`,
    'i',
  ),
  new RegExp(
    `^()(?:unfortunately,?\\s+|sorry,?\\s+|no,?\\s+)?(.*?)\\s+${BE_NOT}\\s+(?:\\w+ly\\s+)?${TOLD}\\b`,
    'i',
  ),
  /^()no\s+(?:information|details?|mention)\s+(?:about|on|of|regarding|for)\s+(.*?)\s+(?:was|were|is|are|could\s+be)\s+(?:found|available|provided|given)\b/i,
  /\b()(?:nothing|anything|silent|(?:no|any)\s+(?:\w+\s+)?(?:information|details?|mention|rules?|guidance|sections?|provisions?|reference|answer))\s+(?:here\s+|(?:in|from)\s+[^,.;]{1,40}?\s+)?(?:about|on|regarding|concerning|of|for|to)\s+(.*)$/i,
  /^\s*()(?:none|nothing)\s+(?:of|in)\s+[^,.;]{1,50}?\s+(?:mentions?|covers?|says?|address(?:es)?|discuss(?:es)?|describes?|explains?|specif(?:y|ies)|states?)\s+(.*)$/i,
  /\bi()\s+(?:could\s+not|couldn['’]t|cannot|can['’]t|was\s+unable\s+to|am\s+unable\s+to|did\s+not|didn['’]t|do\s+not|don['’]t)\s+(?:find|locate|see|determine|answer|tell|say|know)\s+(.*)$/i,
  new RegExp(
    `\\b(?:can\\s*not|can['’]t|unable\\s+to|not\\s+possible\\s+to)()\\s+(?:tell|say|determine|answer|know)\\s+(.*)$`,
    'i',
  ),
  new RegExp(
    `^()(.*?)\\s+(?:do|does)(?:n['’]t|\\s+not)\\s+come\\s+up\\s+in\\b`,
    'i',
  ),
  new RegExp(`^()(.*?)\\s+${BE_NOT}\\s+(?:a\\s+)?part\\s+of\\b`, 'i'),
  /\bnothing\s+is\s+said()\s+(?:about|on|regarding)\s+(.*)$/i,
  /\bi['’]?\s*a?m()\s+not\s+sure\s+(.*)$/i,
];

// "…in the documents provided", "based on the context"
const WHERE = new RegExp(
  `[,\\s]+(?:based\\s+on|from|with|in|within|by|anywhere\\s+in|according\\s+to)\\s+(?:any\\s+of\\s+)?(?:(?:the|these|those|this|your|our|either|any)\\s+)?(?:\\w+\\s+){0,2}?${NOUN}(?:\\s+(?:provided|given|available|i\\s+(?:have|was\\s+given)))?(?=\\s*(?:[.,;!?]|$))`,
  'gi',
);
// Where the sentence turns to what the sources do hold
const TURN =
  /[;:–—(]|\s-\s|,?\s\b(?:but|though|although|however|whereas|while)\b|,\s*(?=(?:only|just|it|they|which|so)\b)|,\s*and\b|\sand\s(?=(?:it|they|the|only|just|you|there)\b)|\.\s|[.!?]\s*$/i;

// What kind of answer a topic asks for
const ASKS = [
  ['duration', /\bhow\s+(?:long|often|soon|late|early)\b/i],
  [
    'amount',
    /\bhow\s+(?:much|many|high|large|big|far)\b|\bwhat\b.*\b(?:costs?|pays?|price|limit|fee|rate|maximum|minimum|amount)\b|\bthe\s+(?:exact\s+)?(?:costs?|price|limit|fee|rate|amount|number)\b/i,
  ],
  [
    'time',
    /\b(?:when|what\s+time|(?:what|which)\s+(?:date|day|year|month))\b/i,
  ],
  ['who', /\bwho\b/i],
  // Too open to tell from words
  ['open', /\b(?:why|how|where|which|whose|what)\b/i],
];
const TIME =
  /\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b|\b(?:1[89]|20)\d{2}\b|\b(?:before|after|within|until)\s+\S+/i;
const TIME_UNITS = new Set('day night week month year hour minute'.split(' '));

// Words that say what kind of answer is missing, not on what
const ASKING = new Set(
  (
    'anything any information detail exact exactly specific specifically how ' +
    'much many long often high whether what which who when where why if ' +
    'explicit further question answer regard concern regarding concerning ' +
    'about there someone people person anyone cost price fee number limit ' +
    'happen rule know tell find see held hold place unfortunately sorry'
  )
    .split(' ')
    .map(root),
);

const contentOf = (text) =>
  [
    ...new Set(
      tokenize(plain(text))
        .filter(
          (t) =>
            !STOPWORDS.has(t) &&
            !UNIT_WORDS.has(t) &&
            t !== 'one' &&
            numberOf(t) === null,
        )
        .map(root),
    ),
  ].filter((w) => !ASKING.has(w));

/** "approval" and "approves", "reimbursement" and "reimbursed". */
const loose = (word) =>
  word.length > 6
    ? word.replace(/(?:ement|ment|ation|ion|al|er|e)$/, '')
    : word;

/**
 * What an abstaining sentence says the sources lack.
 * @returns {{topic: string, policy: string}|null}
 */
function topicOf(sentence) {
  const text = String(sentence).replace(/\s+/g, ' ').trim();
  for (const pattern of TOPICS) {
    const match = pattern.exec(text);
    if (!match) continue;
    let topic = match[2].trim();
    // "The rules don't mention a canteen, only parking"
    const turn = TURN.exec(topic);
    if (turn) topic = topic.slice(0, turn.index);
    topic = ` ${topic}`.replace(WHERE, ' ').trim();
    // "nothing about …" inside "I couldn't find any information about …"
    topic = topic.replace(
      /^(?:anything|any\s+(?:\w+\s+)?(?:information|details?|mention|rules?|reference)|details?|information)\s+(?:about|on|regarding|concerning|of|for|to)\s+/i,
      '',
    );
    return { topic, policy: match[1] || '' };
  }
  return null;
}

/**
 * The words that tell which policy a sentence is about: "Standard" in "The
 * Standard policy doesn't cover…". Not "crew" in "the crew rules", which only
 * names the documents.
 */
function policyWords(subject) {
  const match =
    /\b(\p{L}[\p{L}\p{N}-]*)\s+(?:policy|plan|contract|tariff|package)\s*$/iu.exec(
      subject,
    );
  if (
    !match ||
    /^(?:the|this|your|our|insurance|company|provided)$/i.test(match[1])
  ) {
    return [];
  }
  return contentOf(match[1]);
}

/**
 * The source statement that holds what an abstaining sentence says is
 * missing, or null. It must name everything the sentence names, and give the
 * kind of answer it asks for: an amount for "how much", a date or a time for
 * "when". "How", "why" and "whether … applies to this" can't be told from
 * words, so they give null.
 *
 * @param {string} sentence - One that abstains
 * @param {Array<string|Object>} [sources]
 * @param {string} [question] - Read when the sentence names nothing itself
 *   ("The documents don't say.")
 * @returns {string|null} The source's sentence or table row
 */
function sourcesAnswer(sentence, sources, question) {
  if (!sources || sources.length === 0) return null;
  const found = topicOf(sentence);
  if (!found) return null;
  let { topic } = found;
  let named = contentOf(topic);
  if (named.length === 0) {
    // "I don't know" says nothing about the sources
    if (!question || /^\s*(?:sorry,?\s*)?i\b/i.test(sentence)) return null;
    topic = question;
    named = contentOf(question);
  }
  // "…how this applies to part-time staff" leaves out what "this" is
  if (/\b(?:this|that|it|these|those)\b/i.test(topic)) return null;
  if (extractNumbers(plain(topic)).values.length > 0) return null;
  const policy = policyWords(found.policy);
  const words = [...new Set([...named, ...policy])];
  const { all, vocabulary } = indexOf(sources);
  const main = words.filter((w) => !GENERIC.has(w) && !unnamed(w, vocabulary));
  if (main.length === 0) return null;
  const asks = (ASKS.find(([, pattern]) => pattern.test(topic)) || [null])[0];
  if (asks === 'open') return null;
  const whether = /\b(?:whether|if)\b/i.test(topic);
  if (whether && words.length < 2) return null;

  const looseWords = main.map(loose);
  for (const { statement } of all) {
    const held = new Set([...statement.sure].map(loose));
    if (!looseWords.every((w) => held.has(w))) continue;
    // Its own words, not only its heading's
    const own = new Set([...statement.own].map(loose));
    if (!looseWords.some((w) => own.has(w))) continue;
    // "The Basic policy doesn't cover storm damage" is what they say
    if (policy.length > 0 && statement.negated) continue;
    if (!gives(statement, asks)) continue;
    return statement.text;
  }
  return null;
}

/** Whether a statement gives the kind of answer asked for. */
function gives(statement, asks) {
  const { amount, text, denies } = statement;
  if (asks === 'amount') return amount !== null || denies;
  if (asks === 'duration') {
    return amount !== null && TIME_UNITS.has(amount.unit);
  }
  if (asks === 'time') {
    return TIME.test(text) || (amount !== null && TIME_UNITS.has(amount.unit));
  }
  return true;
}

module.exports = { sourcesAnswer, topicOf };

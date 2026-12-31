'use strict';

/**
 * Whether the sources hold what an abstaining sentence says they lack: "The
 * rules don't mention fire drills" when a rule says how often they are held.
 */

const { extractNumbers, tokenize, STOPWORDS } = require('../evaluate/scoring');
const { root, stem, UNIT_WORDS, numberOf } = require('./claim-words');
const { indexOf, unnamed } = require('./compare-statements');
const { GENERIC, plain } = require('./statements');
const {
  saysGap,
  FRAME,
  NOUN,
  NOT_DO,
  BE_NOT,
  TELLS,
  TOLD,
  SEEK,
} = require('./gap-sentence');

const REPORT =
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give|tell|indicate|answer|have|deal\\s+with|touch\\s+(?:up)?on|go\\s+into|refer\\s+to|bring\\s+up|speak\\s+(?:of|about))';

// What the sentence says is missing: its last group. Before it, the subject
// of "The Standard policy doesn't cover…"
const TOPICS = [
  // "Dogs: not mentioned in the guide." "You won't find dogs in the guide."
  new RegExp(`^()([^:.;]{1,60}):\\s+not\\s+(?:\\w+ly\\s+)?${TOLD}\\b`, 'i'),
  /^\s*(?:unfortunately,?\s+)?you\s+(?:won['’]t|will\s+not|can['’]t|cannot)\s+find()\s+(.*)$/i,
  // "Not stated in the guide: dogs."
  new RegExp(
    `^\\s*not\\s+(?:\\w+ly\\s+)?${TOLD}\\s+(?:in|by)()\\s+[^:.;]{1,60}:\\s+(.*)$`,
    'i',
  ),
  // "That isn't something the guide covers: dogs never come up."
  /[:,;]()\s+([^:,;]{1,60}?)\s+never\s+comes?\s+up\b/i,
  // "Nowhere does the guide mention dogs."
  new RegExp(
    `^\\W*nowhere\\s+(?:do|does|did)\\s+(.*?\\b${NOUN})\\s+(?:\\w+ly\\s+)?${REPORT}\\b(.*)$`,
    'i',
  ),
  new RegExp(`^(.*?\\b${NOUN})\\s+overlooks?\\s+(.*)$`, 'i'),
  // "The guide is quiet on the subject of dogs."
  /\b()(?:silent|quiet)\s+(?:about|on)\s+the\s+(?:subject|topic|matter|question)\s+of\s+(.*)$/i,
  // "The guide leaves dogs out."
  new RegExp(
    `^(.*?\\b${NOUN})\\s+leaves?\\s+(?!out\\b)(.*?)\\s+(?:out|unmentioned|unanswered|unaddressed)\\s*[.!]?$`,
    'i',
  ),
  // "It isn't stated how much…", "It's unclear whether…"
  new RegExp(
    `^(?:unfortunately,?\\s+)?(?:it|this)()\\s*(?:(?:is|was|['’]s|remains)\\s+(?:unclear|unknown|unstated|unspecified|uncertain|impossible\\s+to\\s+${SEEK})|${BE_NOT}\\s+(?:\\w+ly\\s+)?(?:clear|known|possible\\s+to\\s+${SEEK}|${TOLD}))\\s+(.*)$`,
    'i',
  ),
  new RegExp(
    `^(.*?\\b${NOUN}(?:\\s+(?:provided|given|available|here|i\\s+have|on\\s+\\S+))?)\\s+${NOT_DO}\\s+(?:\\w+ly\\s+|actually\\s+|even\\s+)?${REPORT}\\b(.*)$`,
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
    `^()(.*?)\\s+(?:do|does)(?:n['’]t|\\s+not)\\s+(?:come\\s+up|appear|feature|figure)\\s+(?:anywhere\\s+)?in\\b`,
    'i',
  ),
  new RegExp(`^()(.*?)\\s+${BE_NOT}\\s+(?:a\\s+)?part\\s+of\\b`, 'i'),
  /\bnothing\s+is\s+said()\s+(?:about|on|regarding)\s+(.*)$/i,
  /\bi['’]?\s*a?m()\s+not\s+sure\s+(.*)$/i,
];

// "…in the documents provided", "based on the context"
const WHERE = new RegExp(
  `[,\\s]+(?:based\\s+on|from|with|in|within|by|anywhere\\s+in|according\\s+to)\\s+(?:any\\s+of\\s+)?(?:(?:the|these|those|this|your|our|either|any)\\s+)?(?:\\w+\\s+){0,2}?${NOUN}(?:\\s+(?:provided|given|available|i\\s+(?:have|was\\s+given)))?(?=\\s*(?:[.,;!?]|$)|\\s+(?:how|what|whether|if|who|when|where|why|which)\\b)`,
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
const TIME_UNITS = new Set(
  'day night week month year hour minute clock dated'.split(' '),
);

// Words that say what kind of answer is missing, not on what
const ASKING = new Set(
  (
    'anything any information detail exact exactly specific specifically how ' +
    'much many long often high whether what which who when where why if ' +
    'explicit further question answer regard concern regarding concerning ' +
    'about there someone people person anyone cost price fee number limit ' +
    'happen rule know tell find see held hold place unfortunately sorry ' +
    'given exist enough sufficient us determine outside beyond scope cant doesnt dont'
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
    // "Theft isn't mentioned in the Basic policy"
    const [where] = ` ${topic}`.match(WHERE) || [];
    topic = ` ${topic}`.replace(WHERE, ' ').trim();
    // "nothing about …" inside "I couldn't find any information about …"
    topic = topic.replace(
      /^(?:anything|any\s+(?:\w+\s+)?(?:information|details?|mention|rules?|reference)|details?|information)\s+(?:about|on|regarding|concerning|of|for|to)\s+/i,
      '',
    );
    // "…what applies to dogs", "what the rules on dogs are"
    topic = topic.replace(
      /^(?:what|which\s+rules?|how)\s+(?:(?:applies|apply|happens?|goes)|(?:the\s+)?(?:rules?|policy)(?:\s+(?:is|are))?)\s+(?:to|for|on|about|with)\s+/i,
      '',
    );
    // "I can't say if tablets can be crushed, as the guide doesn't cover this."
    if (/^(?:it|this|that|these|those|them)?$/i.test(topic) && match[1]) {
      break;
    }
    return { topic, policy: match[1] || where || '' };
  }
  return saysGap(text) ? restOf(text) : null;
}

// "The guide never", "the fee schedule leaves out": who lacks it, and how
const LACKER = new RegExp(
  `\\b(?:the|these|those|this|your|our)\\s+(?:[\\w-]+\\s+){0,3}?${NOUN}\\s+(?=(?:never|lacks?|omits?|leaves?|fails?|skips?|is|are|${NOT_DO}|${TELLS})\\b)`,
  'gi',
);

// "…outside the scope of the fee schedule"
const OF_SOURCE = new RegExp(
  `\\b(?:scope\\s+of|absent\\s+from|missing\\s+(?:from|in)|omitted\\s+from)\\s+(?:[\\w-]+\\s+){0,4}?${NOUN}\\b`,
  'gi',
);

/** What is left of a sentence without the words that say it is missing. */
function restOf(text) {
  const parts = text.split(new RegExp(TURN.source, 'gi'));
  const last = parts.findIndex((part) => part && saysGap(part));
  const upTo = parts.slice(0, last + 1).join(' ') || text;
  const topic = ` ${upTo}`
    .replace(/['’]s\b/g, ' ')
    .replace(WHERE, ' ')
    .replace(LACKER, ' ')
    .replace(OF_SOURCE, ' ')
    .replace(
      /\b(?:it|i|you|this|that|these|those|what)\b(?!\s+(?:is|are|the)\b)/gi,
      ' ',
    )
    .split(' ')
    .filter((word) => {
      const token = tokenize(word)[0];
      return !token || !(FRAME.has(token) || FRAME.has(stem(token)));
    })
    .join(' ')
    .trim();
  return { topic, policy: '' };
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
    // "The data sheets don't mention the price", when nothing has one
    const asked = /\b(?:prices?|costs?|fees?|numbers?|limits?)\b/i.exec(topic);
    if (asked && !indexOf(sources).vocabulary.has(root(asked[0]))) return null;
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
  // "…how to store the tablets", when they say "Store the tablets…"
  const howTo = /\bhow\s+to\s+(\p{L}+)/iu.exec(topic);
  if (asks === 'open' && !howTo) return null;
  const whether = /\b(?:whether|if)\b/i.test(topic);
  if (whether && words.length < 2) return null;

  const looseWords = main.map(loose);
  for (const { statement } of all) {
    const held = new Set([...statement.sure].map(loose));
    if (!looseWords.every((w) => held.has(w))) continue;
    // Its own words, not only its heading's, unless a mention is denied
    const own = new Set([...statement.own].map(loose));
    const mentioned = asks === null && !whether && statement.amount !== null;
    if (!mentioned && !looseWords.some((w) => own.has(w))) continue;
    // "The Basic policy doesn't cover storm damage" is what they say
    if (policy.length > 0 && statement.negated) continue;
    if (!gives(statement, asks)) continue;
    if (howTo) {
      const [first] = tokenize(statement.text);
      if (!first || root(first) !== root(howTo[1].toLowerCase())) continue;
    }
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

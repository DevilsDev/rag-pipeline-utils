'use strict';

/**
 * Whether the sources hold what an abstaining sentence says they lack: "The
 * rules don't mention fire drills" when a rule says how often they are held.
 */

const { extractNumbers, tokenize, STOPWORDS } = require('../evaluate/scoring');
const {
  root,
  stem,
  UNIT_WORDS,
  numberOf,
  sourceText,
} = require('./claim-words');
const { compareStatements, indexOf, unnamed } = require('./compare-statements');
const { GENERIC, plain, amountsIn, wordsOf } = require('./statements');
const { isMainPrice, isOtherKind } = require('./cell-kinds');
const {
  answeredBy,
  clausesIn,
  FROM_THEN,
  form,
  onlyPast,
  givesAskedSize,
  loose,
} = require('./asked-answer');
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
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give|tell|indicate|answer|have|make\\s+(?:it\\s+)?clear|deal\\s+with|touch\\s+(?:up)?on|go\\s+into|refer\\s+to|bring\\s+up|speak\\s+(?:of|about))';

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
  // "The guide leaves open whether dogs are allowed."
  new RegExp(`^(.*?\\b${NOUN})\\s+leaves?\\s+(?:it\\s+)?open\\s+(.*)$`, 'i'),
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
  // "Nothing in the rules covers parental leave for managers"
  /^\s*()(?:none|nothing)\s+(?:of|in)\s+[^,.;]{1,50}?\s+(?:mentions?|covers?|says?|address(?:es)?|discuss(?:es)?|describes?|explains?|specif(?:y|ies)|states?)\s+(?:anything\s+(?:about|on)\s+)?(.*)$/i,
  // "No limit for theft is given in the documents."
  new RegExp(
    `^()\\W*no\\s+(?!(?:information|details?|mention)\\b)([^,.;:]{1,80}?)\\s+(?:is|are|was|were)\\s+(?:\\w+ly\\s+)?${TOLD}\\s+(?:anywhere\\s+)?(?:in|by)\\b`,
    'i',
  ),
  /\b()(?:nothing|anything|silent|(?:no|any)\s+(?:\w+\s+)?(?:information|details?|mention|rules?|guidance|sections?|provisions?|references?|answer|figures?|amounts?|values?|numbers?))\s+(?:here\s+|(?:in|from)\s+[^,.;]{1,40}?\s+)?(?:about|on|regarding|concerning|of|for|to)\s+(.*)$/i,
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
    /\bhow\s+(?:much|many|high|large|big|far)\b|\bwhat\b.*\b(?:costs?|charges?|pays?|price|limit|fee|rate|maximum|minimum|amount|allowance|entitlement|cap)\b|\bthe\s+(?:exact\s+)?(?:costs?|price|limit|fee|rate|amount|number)\b/i,
  ],
  [
    'time',
    /\b(?:when|what\s+time|(?:what|which)\s+(?:date|day|year|month))\b/i,
  ],
  ['who', /\bwho\b/i],
  // "what the warranty on the motor is"
  [
    'value',
    /^\s*what\s+(?:the|its|their|our)\s.*\s(?:is|are)(?:\s+(?:for|in|at|under|with|on)\s.*)?$/i,
  ],
  ['value', /^\s*(?:what|which)\s+(?:[\p{L}-]+\s+){1,3}appl(?:y|ies)\s+to\s/iu],
  // Too open to tell from words
  ['open', /\b(?:why|how|where|which|whose|what)\b/i],
];
const TIME =
  /\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b|\b(?:1[89]|20)\d{2}\b|\b(?:before|after|within|until)\s+\S+/i;
const TIME_UNITS = new Set(
  'day night week month year hour minute clock dated'.split(' '),
);

// Words for an amount, which the sources need not use: they say "Managers get
// 30 days" of an allowance
const VALUES = new Map(
  Object.entries({
    amount:
      'allowance entitlement quota ceiling cap figure amount value number payout maximum',
    cost: 'price cost fee charge rate fare',
    duration: 'duration length period',
  }).flatMap(([kind, words]) =>
    words.split(' ').map((word) => [root(word), kind]),
  ),
);
const COSTS = 'price cost fee charge pay rent premium sell buy'
  .split(' ')
  .map(root);
const COST_ASKED =
  /\b(?:cost|prices?|priced|fees?|fares?|charges?)\b|\b(?:how|what|which)\b.*\bcosts\b|\bthe\s+costs\b/i;
const LIMITS = 'limit cover insure reimburse refund maximum'
  .split(' ')
  .map(root);
// "Basic: 500 euros."
const LABELLED =
  /^[^.:]{1,60}(?::|\s[–—-])\s*(?:up\s+to\s+)?\S*\d[^:]*$|^\W*(?:up\s+to\s+)?\S?\d[^.:]{1,60}\.?\s*$/i;
// "the monthly fee", for "3 euros a month"
const SAID_OTHERWISE = new Set(
  'monthly weekly yearly annual daily hourly maximum minimum high low'
    .split(' ')
    .map(root),
);
const MAYBE_RULE =
  /\b(?:cover(?:s|ed)?|includ(?:e|es|ed)|exclude[sd]?|insur(?:e|es|ed)|offer(?:s|ed)?|provide[sd]?)\b/i;
// "Dental care falls outside the Bronze policy"
const OUTSIDE_IT =
  /\b(?:falls?|is|are|lies?)\s+outside\s+(?:of\s+)?(?:the\s+)?(?:scope\s+of\s+)?(?:the\s+)?\p{L}[\p{L}\d-]*\s+(?:polic(?:y|ies)|contract|agreement|programme|program)\b/iu;
const ASK_WORD =
  /\b(?:who|whom|what|which|when|where|why|how|whether|if|to|anything|everything)\b/i;
const POINTS = /\b(?:this|that|it(?!\s+(?:costs?|takes?)\b)|these|those)\b/i;
/** "who founded the society", for "The society was founded in 1923" */
function byNobody(topic, text) {
  const [, verb] = /\bwho\s+(\p{L}+)/iu.exec(topic) || [];
  if (
    !verb ||
    /^(?:to|is|are|was|were|has|have|had|can|may|must|should|will|gets?|does|do)$/i.test(
      verb,
    )
  ) {
    return false;
  }
  // "who plans night work"
  if (!tokenize(text).some((t) => form(t) === form(verb.toLowerCase()))) {
    return true;
  }
  const [, done, rest] =
    /\b(?:is|are|was|were|be|been)\s+(?:\p{L}+ly\s+)?(\p{L}+)\b(.*)$/iu.exec(
      text,
    ) || [];
  return (
    done !== undefined &&
    form(done.toLowerCase()) === form(verb.toLowerCase()) &&
    !/\bby\s+(?!the\s+(?:hour|day|week|month)\b)/i.test(rest)
  );
}
// "how much the deposit is"
const HOW_MUCH_IS = /^how\s+much\s+(?:the|an?)\s+[^,]*\s(?:is|are)\W*$/i;
const AT_LEAST = /\b(?:at\s+least|minimum|no\s+less\s+than)\b/i;
// Words that any sentence on money can leave out, but a question about them
// can't
const PAYS = new Set('pay paid cost charge'.split(' ').map(root));
const MATTERS = new Set([
  ...PAYS,
  ...'refund compensate offer grant exclude free'.split(' ').map(root),
]);
const FREE = root('free');
const WEIGH = root('weigh');
const WEIGHT = root('weight');
// Verbs for what a table only gives as an amount, and nouns for its rows
const GIVEN = new Set(
  'spend spent give gave given send sent sending total parcel package trip journey entry entrance admission crossing'
    .split(' ')
    .map(root),
);
const OF_A_TIME =
  /\b(\p{L}{3,}|\d+)-(minute|hour|day|night|week|month|year)\b/iu;
const PERIOD_OF = new Map(
  Object.entries({
    hourly: 'hour',
    daily: 'da(?:y|ily)',
    weekly: 'week',
    monthly: 'month',
    yearly: 'year|annual',
    annual: 'year|annual',
  }).map(([word, said]) => [root(word), new RegExp(`\\b(?:${said})`, 'i')]),
);
const HOW_IS =
  /\bhow\s+(long|high|tall|wide|deep|heavy|far|fast|old|big|large)\s.*\s(?:is|are|was|were)\W*$/i;
const HOW = new Map(
  Object.entries({
    long: 'length',
    high: 'height',
    tall: 'height',
    wide: 'width',
    deep: 'depth',
    heavy: 'weight',
    far: 'distance',
    fast: 'speed',
    old: 'age',
    big: 'size area',
    large: 'size area',
  }).map(([how, words]) => [how, words.split(' ').map(root)]),
);
// Of these a table gives no price just because it names the thing
const ANOTHER_SERVICE =
  /^(?:clean|repair|insur|cancel|return|replac|chang|extend|deliver|decorat|park|ship|mend|fix|servic|maintain|inspect|test|upgrad|renew|insulat|paint|mov|stor|heat|light|sell|build|los|break|damag)/i;
/**
 * The verb for having what a table names: "to rent the library hall",
 * "booking half a day", "visiting Castle Hill". Tables only name the thing.
 */
function usedOn(topic, vocabulary, all) {
  const match =
    /\b(?:to\s+(\p{L}{3,})|(\p{L}{3,}ing))\s+(?:(?:the|an?|into)\s+)?(\p{L}[\p{L}-]*)/iu.exec(
      topic,
    );
  if (!match) return null;
  const [, base, ing, next] = match;
  const verb = root((base || ing).toLowerCase());
  const thing = root(next.toLowerCase());
  return !vocabulary.has(verb) &&
    !ANOTHER_SERVICE.test(base || ing) &&
    (/^half$/i.test(next) ||
      all.some(({ statement: s }) => s.cell && s.sure.includes(thing)))
    ? verb
    : null;
}
const WHAT_WAS = /^\s*what\s+(?!happen)/i;
const ONE = /\bone\s+(?=(?:minute|hour|day|night|week|month|year)\b)/gi;
const MONEY = new Set(['euro', 'dollar', 'pound', 'cent', 'chf']);

// Words that say what kind of answer is missing, not on what
const ASKING = new Set(
  (
    'anything any information detail exact exactly specific specifically how ' +
    'much many long often high whether what which who when where why if ' +
    'explicit further question answer regard concern regarding concerning ' +
    'about there someone people person anyone cost price fee number limit ' +
    'happen rule know tell find see held hold place unfortunately sorry ' +
    'given exist enough sufficient us determine outside beyond scope cant doesnt dont last'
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

/**
 * What an abstaining sentence says the sources lack.
 * @returns {{topic: string, policy: string}|null}
 */
function topicOf(sentence) {
  const text = String(sentence)
    .replace(/\s+/g, ' ')
    .trim()
    // "According to the documents, it is not stated how much…"
    .replace(
      new RegExp(
        `^(?:according\\s+to|based\\s+on|going\\s+by|from)\\s+(?:\\w+\\s+){0,3}?${NOUN},\\s+(?=(?:it|there|i|nothing|no)\\b)`,
        'i',
      ),
      '',
    );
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
    // "The guide doesn't tell us what…", "…enough information to say what…"
    topic = topic.replace(
      /^(?:(?:enough|sufficient)\s+(?:\w+\s+){0,2}?to\s+(?:say|tell|determine|know|answer)\s+|(?:us|me|you)\s+(?=(?:what|which|who|when|where|why|how|whether|if)\b))/i,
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
    const [, after] =
      /^\s+(?:in|by|under|from|of)\s+(.*?)[\s.!]*$/i.exec(
        text.slice(match.index + match[0].length),
      ) || [];
    return { topic, policy: match[1] || where || after || '' };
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
  const policy = policyWords(found.policy);
  // "Theft isn't included in the Basic policy" can be a rule
  if (
    (policy.length > 0 && MAYBE_RULE.test(sentence)) ||
    OUTSIDE_IT.test(sentence)
  ) {
    const { contradicted, supportedBy } = compareStatements(sentence, sources);
    if (contradicted) return contradicted.sourceSentence;
    if (supportedBy) return null;
  }
  // What happens to a deposit takes more than a mention of it
  if (/\bwhat\s+happens\s+to\b/i.test(sentence)) return null;
  let { topic } = found;
  let named = contentOf(topic);
  if (named.length === 0) {
    // "…how much the fee is"
    const told = POINTS.test(topic) ? null : answeredBy(topic, sources);
    if (told) return told;
    // "The data sheets don't mention the price", when nothing has one
    const asked = /\b(?:prices?|costs?|fees?|numbers?|limits?)\b/i.exec(topic);
    if (asked && !indexOf(sources).vocabulary.has(root(asked[0]))) return null;
    // "I don't know" says nothing about the sources
    if (!question || /^\s*(?:sorry,?\s*)?i\b/i.test(sentence)) return null;
    topic = question;
    named = contentOf(question);
  }
  const room = roomFor(topic, sources);
  if (room) return room;
  // "…how this applies to part-time staff" leaves out what "this" is
  if (POINTS.test(topic)) return null;
  const told = answeredBy(topic, sources);
  if (told) return told;
  const verbatim =
    policy.length === 0 &&
    !/\bwhat\s+happens\b/i.test(sentence) &&
    mentioned(topic, sources);
  if (verbatim) return verbatim;
  // "the half-day rate"
  if (OF_A_TIME.test(topic)) {
    topic = topic.replace(OF_A_TIME, '$1 $2,');
    named = contentOf(topic);
  }
  // "…a price for two weeks", which only a row called "Two weeks" can hold
  const numbers = extractNumbers(plain(topic)).values.length;
  const sized = numbers > 0 ? sizesIn(topic) : [];
  if (sized.length !== numbers) return null;
  const { all, vocabulary } = indexOf(sources);
  let asks = (ASKS.find(([, pattern]) => pattern.test(topic)) || [null])[0];
  const plainer = named.filter(
    (w) =>
      vocabulary.has(w) ||
      !SAID_OTHERWISE.has(w) ||
      // "the monthly price", when nothing is said of a month
      (PERIOD_OF.has(w) &&
        // What a policy pays is a year's, also where nobody says so
        !/\b(?:limits?|max(?:imum)?|cover|allowance|caps?|benefits?)\b/i.test(
          topic,
        ) &&
        !sources.some((s) => PERIOD_OF.get(w).test(sourceText(s)))),
  );
  if (plainer.length > 0) named = plainer;
  // "…how deep the pool is", for a column called "Depth"
  const [, how] = HOW_IS.exec(topic) || [];
  const measure =
    how && HOW.get(how.toLowerCase())?.find((word) => vocabulary.has(word));
  if (measure) {
    asks = 'amount';
    named = [...named.filter((w) => w !== root(how.toLowerCase())), measure];
  }
  // "The handbook doesn't give the leave allowance", for "30 days of leave"
  const values = named.filter((w) => VALUES.has(w) && !vocabulary.has(w));
  if (values.length > 0 && values.length < named.length) {
    named = named.filter((w) => !values.includes(w));
    if (asks !== 'duration') {
      asks = values.some((w) => VALUES.get(w) === 'duration')
        ? 'duration'
        : 'amount';
    }
  }
  // "…what the Plus policy costs", when they only give its limits
  const cost = COST_ASKED.test(topic);
  if (cost && asks === null && !/\b(?:whether|if)\b/i.test(topic)) {
    asks = 'amount';
  }
  if (
    cost &&
    LIMITS.some((w) => vocabulary.has(w)) &&
    !COSTS.some((w) => vocabulary.has(w))
  ) {
    return null;
  }
  const words = [...new Set([...named, ...policy])];
  const used = usedOn(topic, vocabulary, all);
  const main = words
    // "how much it weighs", for a column called "Weight"
    .map((w) =>
      w === WEIGH && !vocabulary.has(w) && vocabulary.has(WEIGHT) ? WEIGHT : w,
    )
    .filter(
      (w) =>
        !GENERIC.has(w) &&
        !unnamed(w, vocabulary) &&
        // The "kg" of "up to 5 kg"
        !sized.some((size) => size.endsWith(` ${w}`)) &&
        // "how much Defense spent on foreign aid"
        (vocabulary.has(w) || !(GIVEN.has(w) || (cost && used === w))),
    );
  // "…whether members are paid", "…refunds for season tickets"
  const verbs = words.filter((w) => MATTERS.has(w));
  if (main.length === 0) return null;
  // "…how to store the tablets", when they say "Store the tablets…"
  const howTo = /\bhow\s+to\s+(\p{L}+)/iu.exec(topic);
  // "…what Defense gave in 2003" asks for the one cell with that row and column
  const oneCell = asks === 'open' && WHAT_WAS.test(topic);
  if (asks === 'open' && !howTo && !oneCell) return null;
  const whether = /\b(?:whether|if)\b/i.test(topic);
  if (whether && words.length < 2) return null;

  const looseWords = main.map(loose);
  const holds = ({ sure }) => {
    const held = new Set(sure.map(loose));
    return looseWords.every((w) => held.has(w));
  };
  // "## Theft" above "Basic: 500 euros" says whose limits these are
  const labelled = all
    .map(({ statement }) => statement)
    .filter((s) => s.amount !== null && holds(s));
  const underHeading =
    (asks === 'amount' || asks === 'value') &&
    labelled.every(
      (s) =>
        (s.cell || LABELLED.test(plain(s.text))) &&
        s.amount.unit === labelled[0].amount.unit,
    );
  const single = sized.length > 0 ? [] : sizesIn(topic.replace(ONE, '1 '));
  const many = /\bhow\s+many\b|\bnumber\s+of\b/i.test(topic);
  for (const { statement } of all) {
    if (!holds(statement)) continue;
    if (sized.length > 0 && !isRowOf(statement, sized, cost, named)) continue;
    if (oneCell && !isCellOf(statement, main)) continue;
    if (statement.cell && statement.header) {
      // "…for one week", for the rows "1 day" and "2 days"
      if (single.length > 0 && !isUnsizedOr(statement.label, single)) continue;
      // "…what the premium costs", for "Excess"
      if (
        cost &&
        isOtherKind(statement.header) &&
        !wordsOf(plain(statement.header)).every((w) => named.includes(w))
      ) {
        continue;
      }
    }
    // A sentence that names somebody is read by answeredBy
    if (
      asks === 'who' &&
      !statement.cell &&
      (words.length < 2 || byNobody(topic, statement.text))
    ) {
      continue;
    }
    // "…when the bakery opens", for "Her father opened it in 1985"
    if (asks === 'time' && !statement.cell && onlyPast(topic, statement.text)) {
      continue;
    }
    if (!givesAskedSize(topic, statement.text)) continue;
    if (/\blasts?\W*$/i.test(topic) && FROM_THEN.test(statement.text)) continue;
    // "…what the Basic policy costs", for "It pays up to 500 euros for theft"
    if (
      /\bcosts?\b/i.test(topic) &&
      /\bpays?\s+(?:out\s+)?up\s+to\b/i.test(statement.text) &&
      !/\bcosts?\b/i.test(statement.text)
    ) {
      continue;
    }
    // "…what the minimum order is"
    if (/\bminimum\b/i.test(topic) && !AT_LEAST.test(statement.text)) continue;
    // "Lessons run on Tuesdays; the sauna is extra at 4 euros"
    if (
      cost &&
      !statement.cell &&
      !underHeading &&
      !beside(statement, looseWords)
    ) {
      continue;
    }
    if (verbs.length > 0 && !verbs.every((w) => tellsOf(statement, w, asks))) {
      continue;
    }
    // Its own words, not only its heading's, unless a mention is denied
    const own = new Set([...statement.own].map(loose));
    const mentioned =
      statement.amount !== null &&
      ((asks === null && !whether) || underHeading || sized.length > 0);
    if (!mentioned && !looseWords.some((w) => own.has(w))) continue;
    // "The Basic policy doesn't cover storm damage" is what they say
    if (policy.length > 0 && statement.negated) {
      continue;
    }
    if (!gives(statement, asks)) continue;
    const { unit } = statement.amount || {};
    // "…the price of a locker", for "2 lockers"; "how many…", for "15 euros"
    if (
      statement.amount !== null &&
      !unit &&
      !statement.cell &&
      (cost ||
        (many && !statement.amount.of && !LABELLED.test(plain(statement.text))))
    ) {
      continue;
    }
    // "how many drivers there are", for "Drivers earn 19 euros"
    if (
      many &&
      !statement.cell &&
      !underHeading &&
      statement.amount !== null &&
      unit &&
      !tokenize(topic).map(root).includes(root(unit))
    ) {
      continue;
    }
    if (HOW_MUCH_IS.test(topic) && TIME_UNITS.has(unit)) continue;
    if (unit && asks !== null && cost !== MONEY.has(unit) && (cost || many)) {
      continue;
    }
    if (howTo) {
      const [first] = tokenize(statement.text);
      if (
        !first ||
        first.endsWith('ing') ||
        root(first) !== root(howTo[1].toLowerCase())
      )
        continue;
    }
    return statement.text;
  }
  return null;
}

/** "2 week" for "two weeks" */
function sizesIn(text) {
  return amountsIn(plain(text))
    .filter(({ value }) => value !== null)
    .map(({ value, unit }) => `${value} ${unit}`);
}

const ROOM =
  /\bhow\s+many\s+(?:\p{L}+\s+)?(?:people|persons|guests|passengers|adults|children|visitors)?\s*(?:the|an?|each|every)\s+(.{2,60}?)\s+(?:can\s+)?(sleep|seat|hold|carr(?:y|ie)|accommodate|fit|take)s?\W*$/iu;
/** "The Lyra tent sleeps two", for "how many people the Lyra tent sleeps". */
function roomFor(topic, sources) {
  const [, thing, verb] = ROOM.exec(topic) || [];
  if (!thing) return null;
  const names = tokenize(thing).map(form);
  const says = new RegExp(
    `\\b${verb.replace(/^carr.*$/i, 'carr(?:y|ie)')}s?\\s+(?:up\\s+to\\s+|about\\s+)?(\\p{L}+|\\d+)(?=\\s*(?:[.,;!?)]|$)|\\s+(?:and|or|but|in|at|with)\\b)`,
    'iu',
  );
  for (const source of sources) {
    for (const clause of clausesIn(source)) {
      const [, count] = says.exec(clause.text) || [];
      if (
        count &&
        (/^\d/.test(count) || numberOf(count.toLowerCase()) !== null) &&
        names.every((w) => clause.words.has(w))
      ) {
        return clause.sentence;
      }
    }
  }
  return null;
}

/** Whether a row is called by these sizes, or by none at all. */
function isUnsizedOr(label, sizes) {
  const own = sizesIn(String(label || ''));
  return own.length === 0 || own.every((size) => sizes.includes(size));
}

/** Whether a table cell is the one whose row and column are both named. */
function isCellOf({ cell, label, header, amount }, words) {
  if (!cell || !label || !header || amount === null) return false;
  const inBoth = [label, header].map((name) => wordsOf(plain(name)));
  return inBoth.every(
    (own) => own.length > 0 && own.every((w) => words.includes(w)),
  );
}

/**
 * Whether a table cell is in the row of just these sizes and, where a price
 * is asked for, holds one: not the deposit beside it.
 */
function isRowOf({ cell, label, header }, sizes, cost, named) {
  if (!cell || !label || !header) return false;
  const own = sizesIn(label);
  return (
    own.length === sizes.length &&
    own.every((size) => sizes.includes(size)) &&
    (!cost ||
      isMainPrice(header) ||
      wordsOf(plain(header)).every((w) => named.includes(w)))
  );
}

// "lost property", not "the price of a towel"
const PHRASE =
  /^(?:(?:the|an?|any)\s+)?(\p{L}[\p{L}-]*(?:\s+\p{L}[\p{L}-]*){1,3})$/iu;
/** The sentence that holds, word for word, what is said to be missing. */
function mentioned(topic, sources) {
  const [, phrase] = PHRASE.exec(topic.replace(/[.!\s]+$/, '')) || [];
  if (!phrase || ASK_WORD.test(phrase) || /\b(?:and|or)\b/i.test(phrase)) {
    return null;
  }
  const words = new RegExp(
    `(?<![\\p{L}\\p{N}-])${phrase.replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}-])`,
    'iu',
  );
  for (const source of sources) {
    const found = clausesIn(source).find((c) => words.test(c.text));
    if (found) return found.sentence;
  }
  return null;
}

/** Whether the clause with a statement's amount names what is asked about. */
function beside({ text, amount, own }, words) {
  if (amount === null) return true;
  const clause = plain(text)
    .split(/;/)
    .find((part) => part.includes(amount.value));
  const near = new Set(own.map(loose));
  return words.some(
    (w) => near.has(w) && (!clause || contentOf(clause).map(loose).includes(w)),
  );
}

/** Whether a statement speaks of paying, or of refunds, as the topic does. */
function tellsOf({ maybe, amount, text }, word, asks) {
  if (maybe.includes(word)) return true;
  // "Transfers cost nothing"
  if (word === FREE && /\b(?:nothing|no\s+(?:charge|fee|cost))\b/i.test(text)) {
    return true;
  }
  // "how much Basic pays for theft"
  return PAYS.has(word) && asks === 'amount' && amount !== null;
}

/** Whether a statement gives the kind of answer asked for. */
function gives(statement, asks) {
  const { amount, text, denies } = statement;
  if (asks === 'amount' || asks === 'value') return amount !== null || denies;
  if (asks === 'duration') {
    return (
      amount !== null &&
      TIME_UNITS.has(amount.unit) &&
      !/^(?:clock|dated)$/.test(amount.unit)
    );
  }
  if (asks === 'time') {
    return TIME.test(text) || (amount !== null && TIME_UNITS.has(amount.unit));
  }
  return true;
}

module.exports = { sourcesAnswer, topicOf };

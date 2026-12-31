'use strict';

/**
 * What the amount in a column is for: "Excess" is what a customer pays,
 * "Limit" what the insurer does. An answer seldom repeats the header, so
 * "Theft is covered up to 50 euros" has to be tied to its column by meaning.
 */

const { tokenize, STOPWORDS } = require('../evaluate/scoring');
const { root } = require('./claim-words');
const { plain } = require('./statements');

// Also "property" and "total", which say little elsewhere
const wordsOf = (text) =>
  tokenize(text)
    .filter((t) => !STOPWORDS.has(t))
    .map(root);

// An amount, before "a month"
const EACH =
  '(?:[\\d.,]*\\d|euros?|dollars?|pounds?|cents?|pence|[€$£])\\s*(?:a|an|per|each|every|/)\\s*';
const per = (word, adverb) => [
  new RegExp(`\\b(?:${word}s?|${adverb})\\b`, 'i'),
  new RegExp(`${EACH}${word}\\b|\\b${adverb}\\b`, 'i'),
];

const PERIODS = [
  per('hour', 'hourly'),
  per('day', 'daily'),
  per('week', 'weekly'),
  per('month', 'monthly'),
  per('year', 'yearly|annual|annually'),
];

/**
 * Kinds of amounts: how a header names one, how an answer says it, and
 * whether an answer also says so of other kinds ("costs").
 */
const KINDS = [
  // Insurance and allowances
  [
    /\b(?:limits?|max(?:imum)?|caps?|ceiling|cover(?:age|ed)?|insured|benefits?|allowance|payout|we\s+pay)\b/i,
    /\b(?:(?:pays?|paid|pay\s+out|covers?|covered|insure[sd]?|reimburse[sd]?|refund(?:s|ed)?|claims?|compensate[sd]?)\b[^.;]*?\b(?:up\s+to|at\s+most|as\s+much\s+as|(?:a\s+)?maximum(?:\s+of)?|no\s+more\s+than|not\s+more\s+than)|the\s+most\s+(?:we|you|the|they|it)\b|(?:is|are)\s+capped\s+at|(?:limit|cap)\s+(?:is|of))\b/i,
  ],
  [
    /\b(?:excess|deductible|co-?pay(?:ment)?|own\s+(?:share|risk|contribution)|you\s+pay)\b/i,
    /\b(?:excess|deductibles?|deducts?|co-?pay(?:ment)?|own\s+(?:share|risk|contribution)|pays?\s+the\s+first|out\s+of\s+(?:your\s+|their\s+)?(?:own\s+)?pocket|(?:pays?|bears?|covers?)\b[^.;]*\b(?:yourself|yourselves|themselves|himself|herself)|(?:is|are)\s+(?:on\s+you|borne\s+by))\b/i,
  ],
  [
    /\bpremiums?\b/i,
    /\b(?:premiums?|(?:insuring|insurance\s+for)\b[^.;]*\bcosts?)\b/i,
  ],
  // Prices and what comes with them
  [/\binsurance\b/i, /\binsur(?:e[sd]?|ing|ance)\b/i],
  [
    /\b(?:bags?|baggage|luggage)\b/i,
    /\b(?:bags?|baggage|luggage|suitcases?)\b/i,
  ],
  [/\bparking\b/i, /\bpark(?:s|ed|ing)?\b/i],
  [/\bbreakfast\b/i, /\bbreakfast\b/i],
  [
    /\b(?:deposit|bond|security|caution)\b/i,
    /\b(?:deposits?|bond|as\s+(?:a\s+)?security|refundable|gets?\b[^.;]*\bback\b[^.;]*\b(?:return|bring|hand)|(?:returned|refunded)\s+(?:when|once|after|at))\b/i,
  ],
  [
    /\b(?:joining|sign-?up|registration|connection|activation|admission|enrol?lment|set-?up|installation|one-(?:off|time))\b/i,
    /\b(?:one-(?:off|time)|once|join(?:ing)?|sign(?:ing)?(?:\s+|-)up|connect(?:ing|ion)?|activat(?:e|ing|ion)|enrol?l(?:ing|ment)?|register(?:ing)?|registration|set(?:ting)?(?:\s+|-)up|install(?:ing|ation)?)\b/i,
  ],
  [
    /\b(?:penalty|fine|late|overdue|cancell?ation)\b/i,
    /\b(?:penalt(?:y|ies)|fined?|late|overdue|too\s+long|miss(?:es|ing)?|cancel(?:s|l?ing|l?ation)?)\b/i,
  ],
  [/\b(?:cleaning)\b/i, /\b(?:clean(?:ing|ed)?|tid(?:y|ying))\b/i],
  [
    /\b(?:delivery|shipping|postage)\s+(?:fee|cost|charge|price|rate)s?\b|\b(?:postage|shipping)\b/i,
    /\b(?:deliver(?:s|ed|ing|y)?|ship(?:s|ped|ping)?|postage|post(?:ed|ing)|sen[dt](?:ing)?)\b/i,
  ],
  [/\b(?:materials?|supplies)\b/i, /\b(?:materials?|supplies)\b/i],
  [/\b(?:parts?|components?)\b/i, /\b(?:parts?|components?)\b/i],
  [
    /\b(?:labou?r|work|fitting)\b/i,
    /\b(?:labou?r|work|fitting|mechanic|installing|hours?\s+of\s+work)\b/i,
  ],
  [
    /\b(?:price|cost|rate|fee|fare|rent|charge|tuition|hire|rental)s?\b/i,
    /\b(?:costs?|priced?|fees?|fares?|rents?|tuition|charges?|lets\s+for|pays?|(?:hiring|renting|hired|rented)|(?:sold|sells?|goes?)\s+for|buys?|bought|set(?:s)?\s+you\s+back)\b/i,
    true,
  ],
  ...PERIODS,
  // Who pays
  [/\b(?:adults?|grown-?ups?)\b/i, /\b(?:adults?|grown-?ups?)\b/i],
  [
    /\b(?:child(?:ren)?|kids?|juniors?|under\s+\d+s?)\b/i,
    /\b(?:child(?:ren)?|kids?|juniors?|boys?|girls?|under\s+\d+)\b/i,
  ],
  [
    /\b(?:students?|concessions?|reduced)\b/i,
    /\b(?:students?|concessions?|reduced|pupils?)\b/i,
  ],
  [
    /\b(?:seniors?|pensioners?|over\s+\d+s?)\b/i,
    /\b(?:seniors?|pensioners?|retire(?:d|es)|older\s+people|over\s+\d+)\b/i,
  ],
  [
    /^(?!.*\bnon-?).*\b(?:members?)\b/i,
    /^(?!.*\b(?:non-?members?|not\s+(?:a\s+)?members?|without\s+(?:a\s+)?membership)\b).*\b(?:members?)\b/i,
  ],
  [
    /\b(?:non-?members?|guests?|visitors?|public)\b/i,
    /\b(?:non-?members?|not\s+(?:a\s+)?members?|without\s+(?:a\s+)?membership|guests?|visitors?|the\s+public)\b/i,
  ],
  [/\b(?:single|one[- ]way|outbound)\b/i, /\b(?:single|one[- ]way)\b/i],
  [
    /\b(?:return|round[- ]trip)\b(?!\s+(?:window|period|time|by|within|days?|policy))/i,
    /\b(?:return\s+(?:ticket|fare|trip|journey)|round[- ]trip|there\s+and\s+back|both\s+ways)\b/i,
  ],
  // Money in and out
  [
    /\b(?:budget(?:ed)?|planned|plan|target|goal|forecast|expected|estimated?|allocated|quota)\b/i,
    /\b(?:budget(?:ed)?|plan(?:s|ned)?|targets?|goals?|forecasts?|expected|estimated?|allocated|supposed\s+to|aim(?:s|ed)?|set\s+aside|earmarked|quota|(?:was|were)\s+(?:due|meant)\s+to)\b/i,
  ],
  [
    /\b(?:actual(?:ly)?|spent|spending|achieved|result|reached|real|used)\b/i,
    /\b(?:actual(?:ly)?|spent|(?<!\bto\s)spend(?:s|ing)?|achieved|reached|used|ended\s+up|in\s+the\s+end|in\s+reality|turned\s+out)\b/i,
  ],
  [
    /\b(?:revenues?|turnover|sales|income|receipts)\b/i,
    /\b(?:revenues?|turnover|turn(?:s|ed)\s+over|sales|sold|income|receipts|t(?:akes|ook)\s+in|br(?:ings|ought)\s+in)\b/i,
  ],
  [
    /\b(?:expens(?:e|es)|expenditures?|costs|outgoings)\b/i,
    /\b(?:expens(?:e|es)|expenditures?|outgoings|spent|costs)\b/i,
  ],
  [
    /\b(?:profits?|earnings|surplus|margin)\b/i,
    /\b(?:profits?|surplus|in\s+the\s+black|margin)\b/i,
  ],
  [/\bloss(?:es)?\b/i, /\b(?:loss(?:es)?|lost|loses?|in\s+the\s+red)\b/i],
  [/\b(?:gross|before\s+tax)\b/i, /\b(?:gross|before\s+(?:tax|deductions))\b/i],
  [
    /\b(?:net|after\s+tax|take-?home)\b/i,
    /\b(?:net|after\s+(?:tax|deductions)|take-?home|takes?\s+home)\b/i,
  ],
  [/\bbonus(?:es)?\b/i, /\b(?:bonus(?:es)?|on\s+top)\b/i],
  [
    /\b(?:salary|wages?|base\s+pay|basic\s+pay|pay)\b/i,
    /\b(?:salary|salaries|wages?|earns?|earned|(?:is|are)\s+paid)\b/i,
  ],
  [/\bimports?\b/i, /\b(?:import(?:s|ed|ing)?|bought\s+abroad)\b/i],
  [/\bexports?\b/i, /\b(?:export(?:s|ed|ing)?|sold\s+abroad)\b/i],
  // Measures
  [
    /^(?!.*\b(?:max(?:imum)?|allowed|gross|user|rider|lifting)\b).*\b(?:weight|mass)\b/i,
    /\b(?:weigh(?:s|ed|ing)?|weight|mass|heavy)\b/i,
  ],
  [
    /\b(?:payload|loads?|(?:carrying|loading|lifting)\s+capacity|(?:max(?:imum)?|allowed|user|rider|lifting)\s+weight|supports)\b/i,
    /\b(?:payload|(?:can|may)\s+(?:be\s+)?(?:carr(?:y|ied)|lift(?:ed)?|hold|load(?:ed)?|transport|take|bear|support)|carr(?:y|ies)|loads?|lifts?|supports?|holds?|cargo)\b/i,
  ],
  [/\b(?:width|wide|breadth)\b/i, /\b(?:width|wide|breadth|across)\b/i],
  [/\b(?:length|long)\b/i, /\b(?:length|long)\b/i],
  [
    /\b(?:height|high|tall|altitude|elevation|ceiling)\b/i,
    /\b(?:height|high|tall|altitude|rises?)\b/i,
  ],
  [/\b(?:depth|deep)\b/i, /\b(?:depth|deep)\b/i],
  [/\b(?:thickness|thick)\b/i, /\b(?:thickness|thick)\b/i],
  [/\b(?:diameter)\b/i, /\b(?:diameter)\b/i],
  [
    /\b(?:range|reach)\b/i,
    /\b(?:range|reach(?:es)?|on\s+(?:a|one)\s+charge|drives?|flies|gets?\s+you)\b/i,
  ],
  [/\b(?:distance)\b/i, /\b(?:distance|away|far)\b/i],
  [
    /\b(?:climb|ascent|elevation\s+gain)\b/i,
    /\b(?:climbs?|climbing|ascent|ascends?|uphill)\b/i,
  ],
  [
    /\b(?:lowest|min(?:imum)?|low|coldest|least|smallest|from)\b/i,
    /\b(?:lowest|minimum|coldest|as\s+(?:cold|low|little)\s+as|(?:cools?|goes|gets?|falls?|drops?)\s+(?:down\s+)?to|at\s+least|no\s+less\s+than|not\s+less\s+than|starts?\s+(?:at|from))\b/i,
  ],
  [
    /\b(?:highest|max(?:imum)?|high|hottest|warmest|most|largest|peak|upper|to)\b/i,
    /\b(?:highest|maximum|hottest|warmest|(?:warmer|hotter|higher|more|longer)\s+than|as\s+(?:hot|warm|high|much|many)\s+as|(?:warms?|heats?|rises?)\s+(?:up\s+)?to|at\s+most|at\s+the\s+most|up\s+to|peaks?)\b/i,
  ],
  [
    /\b(?:average|mean|typical)\b/i,
    /\b(?:average|mean|typical(?:ly)?|usual(?:ly)?)\b/i,
  ],
  // Times
  [
    /\b(?:delivery|arriv(?:es|al)|lead)\s*(?:times?|days?|in)?\b(?!\s*(?:fee|cost|charge|price)s?)/i,
    /\b(?:arrives?|deliver(?:s|ed|y)|reach(?:es)?\s+(?:you|them|customers)|gets?\s+(?:to\s+you|there)|takes?)\b/i,
  ],
  [
    /\breturns?\s*(?:window|period|time|by|within|days?|policy)?\b/i,
    /\b(?:(?:send|sent|bring|give|given|hand)\s+(?:them\s+|it\s+|items?\s+)?back|be\s+returned|returns|returned|return\s+(?:window|period|it|them|items?))\b/i,
  ],
  [/\b(?:warranty|guarantee)\b/i, /\b(?:warrant(?:y|ied)|guaranteed?)\b/i],
  [
    /\b(?:repair|service)s?\s*(?:time|days?|duration)\b/i,
    /\b(?:repair(?:s|ed|ing)?|fix(?:es|ed|ing)?|mend(?:ed|ing)?)\b/i,
  ],
  [/\b(?:probation|trial)\b/i, /\b(?:probation(?:ary)?|trial)\b/i],
  [
    /\bnotice\b/i,
    /\b(?:notice|resign(?:s|ing)?|in\s+advance|ahead|beforehand|leav(?:e|ing)\s+the\s+(?:company|job))\b/i,
  ],
  [
    /\b(?:holidays?|vacation|annual\s+leave|days?\s+off)\b/i,
    /\b(?:holidays?|vacation|annual\s+leave|days?\s+off)\b/i,
  ],
  [
    /\b(?:opens?|opening|from|start(?:s|ing)?)\b/i,
    /\b(?:opens?|opening|starts?|begins?)\b/i,
  ],
  [
    /\b(?:closes?|closing|until|ends?)\b/i,
    /\b(?:closes?|closing|shuts?|ends?|until|till)\b/i,
  ],
  [
    /\b(?:departs?|departure|leaves)\b/i,
    /\b(?:departs?|departure|leaves?|sets?\s+off)\b/i,
  ],
  [
    /\b(?:arriv(?:es|al))\b/i,
    /\b(?:arriv(?:es?|al)|gets?\s+(?:in|there)|reach(?:es)?)\b/i,
  ],
  [/\b(?:prep(?:aration)?)\b/i, /\b(?:prep(?:are|aring|aration)?)\b/i],
  [
    /\b(?:cook(?:ing)?|baking|oven)\b/i,
    /\b(?:cook(?:s|ed|ing)?|bak(?:e|es|ed|ing)|oven)\b/i,
  ],
  [/\b(?:charg(?:e|ing)\s+time)\b/i, /\b(?:charg(?:e|es|ed|ing)|full)\b/i],
  [
    /\b(?:battery(?:\s+life)?|run(?:ning)?\s*time)\b/i,
    /\b(?:battery|lasts?|runs?)\b/i,
  ],
  [
    /\b(?:crossing|travel|journey|flight|driving|walking|running|processing|waiting)\s*times?\b|\bduration\b/i,
    /\b(?:takes?|lasts?|needs?)\b/i,
  ],
  [
    /\b(?:check-?in|boarding)\b/i,
    /\b(?:check(?:s|ing)?(?:\s+|-)in|boarding|be\s+there|before\b[^.;]*\b(?:leaves?|departs?|departure))\b/i,
  ],
  [
    /\b(?:renewals?|renewed)\b/i,
    /\b(?:renew(?:s|als?|ing|ed)?|after\s+the\s+first\s+(?:year|month))\b/i,
  ],
  [
    /\b(?:first|1st)\s+year\b|\byear\s+(?:1|one)\b/i,
    /(?<!\bafter\s+the\s+)\bfirst\s+year\b|\byear\s+(?:1|one)\b/i,
  ],
  [/\bdownloads?\b/i, /\b(?:downloads?|downloading|receiv(?:e|es|ing))\b/i],
  [/\buploads?\b/i, /\b(?:uploads?|uploading|send(?:s|ing)?)\b/i],
  [
    /\b(?:pass(?:ed)?|successful)\b/i,
    /^(?!.*\b(?:not|n't|never|un)\b).*\b(?:pass(?:ed)?|successful)\b/i,
  ],
  [
    /\b(?:fail(?:ed|ures?)?|unsuccessful)\b/i,
    /\b(?:fail(?:ed|ures?)?|unsuccessful|(?:not|n't)\s+pass(?:ed)?)\b/i,
  ],
  [
    /\b(?:households?|homes?|private|residential|domestic)\b/i,
    /\b(?:households?|homes?|private(?:ly)?|residential|residents)\b/i,
  ],
  [
    /\b(?:industry|industrial|business(?:es)?|commercial)\b/i,
    /\b(?:industry|industrial|business(?:es)?|commercial|compan(?:y|ies)|factor(?:y|ies))\b/i,
  ],
  // Days
  [
    /\b(?:weekdays?|mon(?:day)?\s*(?:-|–|to)\s*fri(?:day)?)\b/i,
    /\b(?:weekdays?|during\s+the\s+week|(?:mon|tues|wednes|thurs)days?)\b/i,
  ],
  [
    /\b(?:weekends?|sat(?:urday)?s?|sun(?:day)?s?)\b/i,
    /\b(?:weekends?|saturdays?|sundays?)\b/i,
  ],
  [
    /\b(?:night|nightly|evening)s?\b/i,
    /\b(?:at\s+night|overnight|night-?time|evenings?|after\s+dark)\b/i,
  ],
  [
    /\b(?:day(?:time)?|daytime)\s+(?:rate|sound|tariff|price)?/i,
    /\b(?:by\s+day|daytime|during\s+the\s+day)\b/i,
  ],
  [
    /\b(?:summer|high\s+season|peak\s+season)\b/i,
    /\b(?:summer|high\s+season|peak\s+season|(?:june|july|august))\b/i,
  ],
  [
    /\b(?:winter|low\s+season|off-?season)\b/i,
    /\b(?:winter|low\s+season|off-?season|(?:december|january|february))\b/i,
  ],
  // People
  [
    /\b(?:seat(?:s|ed|ing)?|sitting)\b/i,
    /\b(?:seat(?:s|ed|ing)?|sit(?:s|ting)?|chairs?)\b/i,
  ],
  [/\bstanding\b/i, /\b(?:stand(?:s|ing)?|on\s+their\s+feet)\b/i],
  [/\b(?:men|males?)\b/i, /\b(?:men|males?)\b/i],
  [/\b(?:women|females?)\b/i, /\b(?:women|females?)\b/i],
  [/\b(?:births?|born)\b/i, /\b(?:births?|born)\b/i],
  [/\b(?:deaths?|died)\b/i, /\b(?:deaths?|die[sd]?)\b/i],
  [
    /\b(?:applications?|applicants?|applied)\b/i,
    /\b(?:applications?|applicants?|appl(?:y|ied))\b/i,
  ],
  [
    /\b(?:accepted|admitted|approved|granted|admissions)\b/i,
    /\b(?:accept(?:s|ed)?|admit(?:s|ted)?|approved?|granted|got\s+in)\b/i,
  ],
  [
    /\b(?:rejected|refused|declined)\b/i,
    /\b(?:reject(?:s|ed)?|refused?|declined?|turned\s+(?:down|away))\b/i,
  ],
  [/\b(?:hired|joined|joiners?|new)\b/i, /\b(?:hired|joined|joiners?|new)\b/i],
  [/\b(?:left|leavers?|resigned)\b/i, /\b(?:left|leavers?|resigned|quit)\b/i],
];

const cache = new Map();
/** The kinds that a header names. */
function kindsOf(header) {
  if (!cache.has(header)) {
    if (cache.size > 5000) cache.clear();
    cache.set(
      header,
      KINDS.filter(([named]) => named.test(header)),
    );
  }
  return cache.get(header);
}

const PRICE_NAME = /^(?:prices?|costs?|rates?|fees?|fares?|rents?|tuition)$/;
// What a price is of, or for how long: "Monthly rent", "Rate per night (EUR)"
const BESIDE_PRICE = new Set(
  (
    'the full regular normal standard basic base list total our unit sale sales purchase ' +
    'ticket room entry entrance course hire rental hourly daily nightly weekly monthly ' +
    'yearly annual per a an for one each in hour day night week month year person piece ' +
    'item euro euros dollar dollars pound pounds usd eur gbp'
  ).split(' '),
);
/** "Price", "Monthly rent", "Rate per night (EUR)". Not "Booking fee". */
function isMainPrice(header) {
  const words = header.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return (
    words.some((w) => PRICE_NAME.test(w)) &&
    words.every((w) => PRICE_NAME.test(w) || BESIDE_PRICE.has(w))
  );
}

/**
 * How well what a claim says fits a header: 3 for its own words, 2 for a
 * kind of amount, 1 for a kind that is said of others too, 0 for nothing.
 * `common` are the words that don't tell this header from the others.
 */
function fit(header, claim, claimWords, common, shared) {
  const own = wordsOf(header).filter((w) => !common.has(w));
  if (own.length > 0 && own.every((w) => claimWords.has(w))) return 3;
  const kinds = kindsOf(header).filter((k) => !shared.includes(k));
  // "Joining fee" is no answer to what something costs, "Monthly price" is
  const special = kinds.some((k) => !k[2] && !PERIODS.includes(k));
  let best = 0;
  for (const [, said, loose] of kinds) {
    if (loose && special) continue;
    // "Booking fee" fits "costs" less than "Ticket price" does
    const most = !loose ? 2 : isMainPrice(header) ? 1 : 0.5;
    if (best < most && said.test(claim)) best = most;
  }
  return best;
}

// What else a claim names: "€180, plus materials", "€22 without the deposit",
// "before the bonus", "…, and the deposit comes on top", "open until 5 pm"
const WITHOUT = new RegExp(
  [
    '\\b(?:plus|without|excluding|excludes?|not\\s+(?:including|counting)|on\\s+top\\s+of|besides|apart\\s+from|in\\s+addition\\s+to)\\s+(?:(?:the|a|an|any|your|its)\\s+)?[\\p{L}-]+(?:\\s+(?:fees?|costs?|charges?))?',
    '\\b(?:before|after)\\s+(?:the|your|any)\\s+(?:excess|deductible|bonus|deposit|discount|fees?)',
    '\\b(?:the|a|an|your)\\s+[\\p{L}-]+\\s+(?:fee\\s+|cost\\s+)?(?:comes?|is|are)\\s+(?:on\\s+top|extra|separate)',
    '\\bUS\\s+dollars?\\b',
    '\\bopen\\s+(?=until\\b|till\\b)',
  ].join('|'),
  'giu',
);

/** A text without the words of a name. */
function without(text, name) {
  const words = new Set(tokenize(name));
  return words.size === 0
    ? text
    : text.replace(/[\p{L}\p{N}]+/gu, (w) =>
        words.has(w.toLowerCase()) ? ' ' : w,
      );
}

// A longer row or column is of things, not of kinds of amounts
const MAX_CELLS = 60;

const PRICE_WORDS = new Set(
  'cost price pay charge buy sell sold hire rent book get want person hour day night week month year euro dollar pound cent'
    .split(' ')
    .map(root),
);
/** Whether a claim names nothing but a cell's row and that it has a price. */
const onlyPrice = (text, { sure }) =>
  wordsOf(text).every(
    (w) => /^#?\d/.test(w) || PRICE_WORDS.has(w) || sure.includes(w),
  );

/** What all these headers say, which tells none from the others. */
function sharedBy(headers) {
  const lists = headers.map((h) => new Set(wordsOf(h)));
  const kinds = headers.map(kindsOf);
  return {
    common: new Set(
      [...lists[0]].filter((w) => lists.every((list) => list.has(w))),
    ),
    // "Hire per day" and "Insurance per day"
    shared: PERIODS.filter((k) => kinds.every((l) => l.includes(k))),
  };
}

/**
 * The cell that a claim is about by what it says of its amount, when the
 * amount is that of another column in the row (or, in a table on its side,
 * of another row in the column). `from` are the cells that give the amount.
 */
function cellSaid(claim, from, amount, differs) {
  const whole = plain(claim).replace(WITHOUT, ' ');
  let found;
  for (const { statement, index } of from) {
    let better;
    for (const [others, name] of [
      [statement.across, 'header'],
      [statement.down, 'label'],
    ]) {
      if (!others || better || others.length > MAX_CELLS) continue;
      // The names of the row say nothing of the column: "standard delivery"
      const text = without(
        whole,
        name === 'header' ? statement.label : statement.header,
      );
      const words = new Set(wordsOf(text));
      const names = [...new Set(others.map((s) => s[name]))];
      if (names.length < 2) continue;
      const { common, shared } = sharedBy(names);
      const own = fit(statement[name], text, words, common, shared);
      // Said in part: "the night rate", of the "Night sound level"
      const partly = wordsOf(statement[name]).some(
        (w) => !common.has(w) && words.has(w),
      );
      const isKind = kindsOf(statement[name]).length > 0;
      const least = Math.max(own, partly ? 2 : 0);
      const other =
        own < 2 &&
        others.find(
          (s) =>
            s.amount &&
            s[name] !== statement[name] &&
            // The names of the rows are of things, if not of kinds
            (name === 'header' || kindsOf(s[name]).length > 0) &&
            differs(s.amount, statement.amount) &&
            fit(s[name], text, words, common, shared) > least &&
            // "Checked bag" is no price of its own beside "Fare"
            (isKind ||
              (isMainPrice(s[name]) && onlyPrice(text, statement)) ||
              fit(s[name], text, words, common, shared) > 1),
        );
      if (other) better = { statement: other, index };
    }
    if (!better) return undefined;
    found = found || better;
  }
  return found;
}

/**
 * Whether a claim says of its amount what the header of its cell does, and
 * names that of `other`, a cell beside it, at most in passing: "€19, plus
 * the joining fee".
 */
function saysHeader(claim, cell, other) {
  const { across, header, label } = cell;
  if (!across || across !== other.across || across.length > MAX_CELLS) {
    return false;
  }
  const text = without(plain(claim).replace(WITHOUT, ' '), label);
  const words = new Set(wordsOf(text));
  const { common, shared } = sharedBy(across.map((s) => s.header));
  const own = fit(header, text, words, common, shared);
  return own > fit(other.header, text, words, common, shared);
}

/** Whether a header names another kind of amount than a price: "Excess". */
const isOtherKind = (header) => {
  const kinds = kindsOf(header);
  return kinds.length > 0 && !kinds.some((k) => k[2] || PERIODS.includes(k));
};

module.exports = { cellSaid, saysHeader, isMainPrice, isOtherKind };

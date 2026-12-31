'use strict';

/**
 * Reads a text into statements: what it says, each with what it is said
 * about. "The Standard policy covers theft up to 500 euros and water damage
 * up to 900 euros" is two statements: 500 euros (standard, policy, theft)
 * and 900 euros (standard, policy, water, damage). The same facts under a
 * "Standard policy" heading, in a table with a "Standard" column, or in a
 * list give the same two statements, so an answer can be compared with the
 * policy and the coverage each amount belongs to, whatever the layout.
 */

const {
  splitSentences,
  tokenize,
  extractNumbers,
  STOPWORDS,
} = require('../evaluate/scoring');
const { normalizeText } = require('../evaluate/normalize-text');
const { readable } = require('./layouts');
const { UNIT_WORDS, numberOf, root, stem } = require('./claim-words');
const { whenOf, monthsIn, dayColumn } = require('./when');
const { numberedColumns, isTime, withoutTime } = require('./numbered-columns');
const { placeOf } = require('./sibling-tables');
const { codeOf, flat, isNegative } = require('./exact-rows');

const NUMBER_WORD =
  '(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)';
const UNIT =
  '(?:days?|nights?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|seconds?|secs?|euros?|eur|dollars?|usd|pounds?|gbp|francs?|chf|yen|jpy|rupees?|inr|yuan|cny|kr|kron(?:er|or|a|e)|sek|nok|dkk|zloty|pln|cad|aud|nzd|cents?|pence|percent|points?|' +
  'mgperkg|mlperkg|gperl|mgperl|kmh|db|decibels?|mph|km|kilomet(?:er|re)s?|cm|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|m|met(?:er|re)s?|miles?|yards?|feet|foot|ft|inch(?:es)?|' +
  'kg|kilograms?|kilos?|mg|milligrams?|mcg|micrograms?|grams?|g|tonnes?|tons?|lbs?|ounces?|oz|' +
  'ml|millilit(?:er|re)s?|cl|dl|lit(?:er|re)s?|l|gallons?|[kmgtp]b|[kmgt]bps|kwh|kw|watts?|w|volts?|v|amps?|hz|[kmg]hz|bar|psi|kcal|calories|degrees?|fahrenheit|clock|dated|' +
  'mmol|mol|m2|m3|cm2|ha|hectares?|acres?|rpm|ma|mah|ah|mwh|gwh|mw|gw|ohms?|lux|lumens?|' +
  '\\p{L}{1,4}[23]?per(?:min|h|hr|s|sec|l|ml|dl|g|kg|m|m2|m3|ha|cm2)|timesper(?:hour|day|night|week|month|year))';
// "40 l/min", "120 kWh/m²": one unit, written as one word
const RATE =
  /(\d\s?)([\p{L}]{1,4}[23]?)\s?\/\s?(min|h|hr|s|sec|l|ml|dl|g|kg|m2|m3|m|ha|cm2)(?![\p{L}\p{N}])/giu;
const RATE_WORDS = [
  ['milligrams?|mg', 'mg'],
  ['micrograms?|[µμu]g|mcg', 'mcg'],
  ['kilograms?|kg', 'kg'],
  ['grams?|g', 'g'],
];
const PER_WORDS = [
  ['lit(?:er|re)|l', 'l'],
  ['cubic\\s+met(?:er|re)|m3|m³', 'm3'],
  ['kilograms?|kg', 'kg'],
  ['square\\s+met(?:er|re)|m2|m²', 'm2'],
  ['hectare|ha', 'ha'],
];
const PER = new RegExp(
  `(?<![\\p{L}])(?:${RATE_WORDS.map(([w]) => `(${w})`).join('|')})\\s*(?:/|per\\s)\\s*(?:${PER_WORDS.map(([w]) => `(${w})`).join('|')})(?![\\p{L}\\d])`,
  'giu',
);
const asRate = (match) => {
  const at = match.slice(1).findIndex((m) => m !== undefined);
  const by = match
    .slice(1 + RATE_WORDS.length)
    .findIndex((m) => m !== undefined);
  return `${RATE_WORDS[at][1]}per${PER_WORDS[by][1]}`;
};
const NUMBER_OF =
  /(?<![\p{L}\p{N}])(\p{L}{3,})\s+(?:[Nn]o\.|N[Oo]\.|[Nn]r\.?)\s?(?=[\p{L}\d/-]*\d)([\p{L}\d][\p{L}\d/-]*)/gu;
// "77-A", "4471-B"
const CODE_FIRST =
  /(?<![\p{L}\p{N}.,/-])(\d{1,6})-(\p{Lu}{1,2})(?![\p{L}\p{N}/-])/gu;
// "RC/12"
const SLASHED =
  /(?<![\p{L}\p{N}/-]|\d\s)(\p{Lu}{2,6})\/(\d{1,6})(?![\p{L}\p{N}/-])/gu;
// "42-KD-9", "GS-07F-1001", "MW-3B", not "9.9L" or "3.5-4M"
const LONG_CODE =
  /(?<![\p{L}\p{N}.,/$€£-])(?!\d+\.\d|\p{Lu}{1,8}-?\d{1,6}(?:-?\p{Lu}{0,3})(?![\p{L}\p{N}/-]|\.[\p{L}\p{N}]))(?=[\p{Lu}\d/.-]{0,30}\d)(?=[\d/.-]{0,30}\p{Lu})[\p{Lu}\d]{1,12}(?:[-/.][\p{Lu}\d]{1,12}){1,4}(?![\p{L}\p{N}/-]|\.\d)/gu;
// Names of two capitals that are also small words, unless all is in capitals
const CAPITALS =
  /(?<!\p{Lu}{2}[\s,]{1,2})(?<![\p{L}\p{N}.'’-]|\d\s)(IT|US|AM|AS|AN|BE|DO|HE|WE|SO|AT|IF|UP)(?![\p{L}\p{N}'’]|-\p{L}|[\s,]{1,2}\p{Lu}{2})/gu;
const ONE_OF =
  /(?<![\p{L}\p{N}.,-])(?:one|1)-(?!(?:third|half|quarter|fifth|tenth|on|to|by|off|time|way)\b|\p{L}+no\b)(\p{L}{3,})(?=\s+\p{L})/giu;
const IS_UNIT = new RegExp(`^${UNIT}$`, 'iu');
const NUMBER = `(?:\\d+(?:[.,]\\d+)*(?:\\s+(?:thousand|million|billion)\\b)?|${NUMBER_WORD}(?:[\\s-]+(?:and\\s+)?${NUMBER_WORD})*)`;
// A number, then its unit, with at most one word between ("ten working
// days"); or a number and the word after it ("six classes")
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{N}.,])(${NUMBER})(?:[\\s-]+(?:(?!per\\b|a\\b|an\\b|and\\b|or\\b|to\\b|for\\b|in\\b|on\\b)\\p{L}+(?:-\\p{L}+)?[\\s-]+)?(${UNIT})\\b(?!/)|[\\s-]+(\\p{L}{3,})|(?![\\p{L}\\p{N}]))`,
  'giu',
);
const CURRENCY = {
  $: 'dollars',
  '€': 'euros',
  '£': 'pounds',
  '¥': 'yen',
  '₹': 'rupees',
};
const SIZES = { m: 'million', mn: 'million', bn: 'billion', k: 'thousand' };
const UNIT_NAMES = {
  eur: 'euro',
  usd: 'dollar',
  gbp: 'pound',
  kilometer: 'km',
  kilometre: 'km',
  kilogram: 'kg',
  kilo: 'kg',
  milligram: 'mg',
  microgram: 'mcg',
  gram: 'g',
  millilitre: 'ml',
  milliliter: 'ml',
  litre: 'l',
  liter: 'l',
  metre: 'm',
  meter: 'm',
  centimetre: 'cm',
  centimeter: 'cm',
  millimetre: 'mm',
  millimeter: 'mm',
  foot: 'ft',
  feet: 'ft',
  inche: 'inch',
  ounce: 'oz',
  lb: 'lb',
  watt: 'w',
  volt: 'v',
  franc: 'chf',
  jpy: 'yen',
  inr: 'rupee',
  hr: 'hour',
  min: 'minute',
  sec: 'second',
  amp: 'a',
  hectare: 'ha',
  krona: 'kr',
  krone: 'kr',
  kronor: 'kr',
  kroner: 'kr',
};
const MONEY = '(?:eur|usd|gbp|chf|euros?|dollars?|pounds?)';

// A number that names a group, not an amount: "years 7 and 8", "zone 2"
const LABEL_NUMBER =
  /(?<!(?:\d|two|three|four|five|six|seven|eight|nine|ten|dozen|one|few|more|several)\s)\b(years?|severity|priority|steps?|chapters?|articles?|units?|rooms?|lines?|routes?|gates?|terminals?|models?|sizes?|buildings?|grades?|class(?:es)?|levels?|tiers?|zones?|phases?|plans?|groups?|bands?|categor(?:y|ies)|types?|options?|stages?|rounds?|stations?|lots?|lanes?|courts?|halls?|blocks?|modules?|lessons?|versions?|tables?|figures?|sections?|platforms?|pitch(?:es)?|sectors?|cycles?|tranches?|wards?|floors?)\s+(\d{1,2})((?:\s*(?:,|and|or|to|-|–|&)\s*\d{1,2})*)(?![\d.,]*\d|\s*(?:%|€|percent\b|euros?\b|eur\b|days?\b|weeks?\b|months?\b|hours?\b|minutes?\b))/gi;
// "Zone A", "Class B and C": a letter that names a group
const LABEL_LETTER =
  /\b((?:[Zz]one|[Cc]lass(?:es)?|[Gg]rade|[Ll]evel|[Tt]ier|[Pp]hase|[Pp]lan|[Gg]roup|[Bb]and|[Cc]ategor(?:y|ies)|[Tt]ype|[Oo]ption|[Ss]tage|[Bb]uilding|[Bb]lock|[Ww]ing|[Ww]ard|[Tt]erminal|[Gg]ate|[Rr]oute|[Ll]ine|[Mm]odel|[Ss]ize|[Ss]eries|[Ss]chedule|[Vv]itamin|[Hh]epatitis|[Pp]ackage|[Pp]olicy|[Tt]ariff|[Pp]roduct|[Tt]eam|[Ss]ite|[Aa]rea|[Rr]egion)s?)\s+([A-HJ-Z])((?:\s*(?:,|and|or|&)\s*[A-HJ-Z](?![\p{L}\p{N}'’]))*)(?![\p{L}\p{N}'’])/gu;
// "Shade B", "Shade A is…": any other name with a letter
const NAMED_LETTER =
  /\b(?!(?:The|And|But|For|From|With|Only|Also|This|That|Not|See|Is|Are)\b)(\p{Lu}\p{Ll}{2,})\s+([B-HJ-Z]|A(?=\s*(?:[.,;:)!?|]|$)|\s+(?:is|are|was|were|has|have|had|can|must|gets?|costs?|covers?|includes?|pays?|allows?|takes?|lasts?|comes|needs?|requires?|and|or|we|you)\b))(?![\p{L}\p{N}'’.-]\S|[\p{L}\p{N}'’])/gu;
// "Class II", "Phase IV"
const NAMED_ROMAN =
  /\b(?:((?:[Cc]lass|[Tt]ype|[Pp]hase|[Ss]tage|[Pp]art|[Gg]rade|[Ll]evel|[Tt]ier|[Gg]roup|[Cc]ategory|[Zz]one|[Ss]chedule|[Aa]nnex|[Oo]ption|[Pp]lan|[Ll]ot)\s+)(I)|(\p{Lu}\p{Ll}{2,}\s+)(I{2,3}|I[VX]|VI{0,3}|XI{0,3}))(?![\p{L}\p{N}])(?!\s+(?:am|was|have|had|will|would|can|could|do|did)\b)/gu;
// "db.small": one name
const DOTTED = /(?<![\p{L}\p{N}@/.])([A-Za-z][a-z\d]+)\.(?=[a-z][a-z\d]+)/g;
// "Severity 2 has…", "Tower 3 is…": a named thing, by what follows it
// ("Nova 8 Max" and "QZ-9 Pro" are other things than "Nova 8" and "QZ-9")
const VARIANT =
  '(?:Pro|Max|Plus|Mini|Ultra|Lite|Light|XL|XS|SE|Air|Turbo|Sport)';
const NAMED_NUMBER =
  /\b(?!(?:Over|Under|About|Around|Only|Within|After|Before|Until|From|With|Than|Least|Most|These|Those|Some)\b)(\p{Lu}\p{Ll}{2,}(?:\s+\p{Ll}{4,})?)\s+(\d{1,3})(?=\s+(?:Pro|Max|Plus|Mini|Ultra|Lite|Light|XL|XS|SE|Air|Turbo|Sport)(?:name)?\b|\s+(?:is|are|was|were|has|have|had|can|must|gets?|costs?|covers?|includes?|pays?|allows?|takes?|lasts?|weighs?|runs?|opens?|closes?|holds?|needs?|requires?|comes|contains?|shows?|gives?|offers?|starts?|ends?|becomes?|answered|\p{Ll}{2,}ed)\b|\s*(?:[.,](?!\d)|[;:()!?]|$))/gu;
// "the Aero 15 reaches…"
const THE_NAMED = new RegExp(
  `\\b((?:[Tt]he|[Aa]n?|[Oo]ur|[Yy]our|[Tt]his|[Ee]ach)\\s+)(?!First\\b|Last\\b|Next\\b)(\\p{Lu}\\p{Ll}{2,}|\\p{Lu}\\p{Ll}{2,}\\s+\\p{Ll}{4,}(?=\\s+\\d+\\s+(?:we|you|they|it|in|on|of|for|at|with|and|or|by|to|from|while|whereas)\\b))\\s+(\\d{1,3})(?![\\p{L}\\p{N}%€$£]|[.,]\\d|\\s*[%€$£°]|[\\s-]+(?:${UNIT}|EUR|USD|GBP|CHF|JPY|INR|CAD|AUD|NZD|SEK|NOK|DKK|PLN|CNY)\\b)`,
  'gu',
);
// "Costs about 5", "Minimum age 18": no name
const NOT_A_NAME =
  /\s(?:is|are|was|were|than|over|under|about|around|only|within|after|before|until|from|with|least|most|these|those|some|age|aged|limit|score|total|count|number|price|fee|rate|cost|costs|costing|between|reached|score[ds]?|fell|rose|takes|lasts|weighs|gives|pays|holds|maximum|minimum|guests|people|persons|children|adults|items|pieces|\p{Ll}+(?:ed|ly|ing))$/u;
const VARIANT_AFTER = new RegExp(
  `(\\p{L}no\\d{1,6}\\p{Lu}{0,3})((?:\\s+${VARIANT}(?:name)?(?![\\p{L}\\p{N}]))+)`,
  'gu',
);
// "HX-200", "A4": a code, not an amount
const CODE =
  /(?<![\p{L}\p{N}-])(?!(?:EUR|USD|GBP|CHF)\b)(?!(?:EUR|USD|GBP|CHF)\d)(\p{Lu}[\p{Lu}\p{N}]{0,7})[-_]?(\d{1,6}\p{Lu}{0,3})(?![\p{L}\p{N}]|[.,:]\d)/gu;
// "2024": what an amount is about ("in 2024"). Not "2000 units"
const YEAR =
  /(?<![\p{L}\p{N}.,:/$€£¥₹-])((?:19|20)\d\d)(?![\p{N}:/%€$£¥₹-]|[.,]\d)(\s+(\p{L}+))?/gu;
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const MONTH_NAME =
  '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\b\\.?';
const DAY_MONTH = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_NAME}(?:,?\\s+(?:19|20)\\d\\d\\b)?`,
  'g',
);
const MONTH_DAY = new RegExp(
  `\\b${MONTH_NAME}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*[%€$£:]|[.,]\\d|\\s+${UNIT}\\b)(?:,?\\s+(?:19|20)\\d\\d\\b)?`,
  'g',
);
/** A day as an amount to compare: "10 December" is "1210 dated". */
const dated = (whole, month, day) => {
  const m = MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1;
  return m === 0 || Number(day) < 1 || Number(day) > 31
    ? whole
    : `${m}${String(day).padStart(2, '0')} dated`;
};
/** A time of day as an amount to compare: "3 pm" is "1500 clock". */
const clock = (whole, hour, minute, half) => {
  let h = Number(hour);
  if (h > 23 || (half && h > 12)) return whole;
  if (half) h = (h % 12) + (/p/i.test(half) ? 12 : 0);
  // Not 0: midnight is 2400
  return `${h || 24}${minute || '00'} clock`;
};

const ONES = 'one two three four five six seven eight nine ten'.split(' ');
const COUNTED_LABEL = new RegExp(
  `\\b(year|phase|stage|step|week|round|level|tier|class|zone|group|grade|part|chapter|section|option|category)\\s+(${ONES.join('|')})\\b(?!\\s+${UNIT}\\b)`,
  'gi',
);
const DAYS = 'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split(
  ' ',
);
const dayAt = (name) =>
  DAYS.findIndex((day) => day.startsWith(name.slice(0, 3)));
const DAY_SHORT =
  '(?:Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat|Sun)(?:days?|nesdays?|sdays?|rsdays?|urdays?)?';
const DAY_NAME =
  /\b(Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat|Sun)\b\.?(?!\s*\p{Ll}{3,}\s+(?:sets|rises))/gu;
const DAY_RANGE = new RegExp(
  `\\b(${DAY_SHORT})\\.?\\s*(?:-|–|—|\\bto\\b|\\bthrough\\b)\\s*(${DAY_SHORT})\\b`,
  'g',
);
/** "Mon–Wed" is Monday, Tuesday, Wednesday; "Mon–Fri" the weekdays. */
function dayRange(whole, first, last) {
  const from = dayAt(first);
  const to = dayAt(last);
  if (from < 0 || to <= from) return whole;
  return [
    ...DAYS.slice(from, to + 1),
    ...(from === 0 && to === 4 ? ['weekdays'] : []),
  ].join(' ');
}

// "Employees over 55 receive…"
const AGE =
  /\b(over|under|aged|above|below)\s+(\d{1,2})(?=\s+(?:receives?|gets?|pays?|are|is|have|has|can|may|must|needs?)\b|\s*[,;]|\s*\.?\s*$)/gi;

// "Children under 12"
const AGE_OF =
  /\b(child(?:ren)?|kids?|adults?|people|persons?|anyone|those|guests?|visitors?|passengers?|members?|patients?|teens?|teenagers?|students?|drivers?|players?|customers?|girls|boys|women|men|infants?|babies)\s+(over|under|aged|above|below)\s+(\d{1,2})(?![\p{L}\p{N}%€$£]|[.,:]\d|\s*[%€$£]|[\s-]+(?:to|and)\s+\d|\s+(?:or|and)\s+(?:under|over|younger|older|above|below)|\s+(?:months?|weeks?|days?|euros?|dollars?|pounds?|percent|kg|cm|hours?|minutes?|nights?)\b)/giu;
// "Staff aged 55 or under"
const AGE_AFTER =
  /\b(?:aged\s+)?(\d{1,2})\s+(?:or|and)\s+(under|over|younger|older|above|below|less|more)\b/gi;
const SIDE = { younger: 'under', below: 'under', less: 'under' };
// "day trips", "night shifts": a kind of trip, not a length of time
const TIME_KIND = /\b(\S+\s+)?(\S+\s+)?(day|night|week)\s+(\p{L}{4,})/giu;

/** Marks "day" in "a day trip" as part of a name. */
function timeKind(whole, before = '', prior = '', unit, noun) {
  const last = (prior || before).trim().toLowerCase();
  const earlier = (prior ? before : '').trim().toLowerCase();
  const name = noun.toLowerCase();
  if (
    STOPWORDS.has(name) ||
    UNIT_WORDS.has(name) ||
    PREPOSITION_WORDS.has(name) ||
    name.endsWith('ly') ||
    // "Hiring it for half a day costs…"
    /^(?:costs?|lasts?|takes?|comes)$/.test(name) ||
    earlier === 'half' ||
    /^(?:per|each|every|next|same|last|first|\d.*)$/.test(last) ||
    numberOf(last) !== null ||
    (/^an?$/.test(last) &&
      (UNIT_WORDS.has(earlier) || /^\d/.test(earlier) || earlier === 'once'))
  ) {
    return whole;
  }
  return `${before}${prior}${unit.toLowerCase()}no ${noun}`;
}
const PREPOSITION_WORDS = new Set(
  (
    'for in under with on at during against by from within outside after ' +
    'before when while until plus only without'
  ).split(' '),
);

// "the Plus policy", "Max costs…": a name, not "and" or "at most"
// "the Plan Start Plus 40 euros"
const NAMED_LIKE_WORDS =
  /(?<=\p{Lu}[\p{L}\d]*\s)(?<!^\s*\S+\s)(Plus|Max)\b(?=\s*[\d$€£])|(?<=\S\s?)\b(Plus|Max)\b(?!\s*(?:\d|[$€£:])|\.\s*\d)|\b(plus|max)\b(?=\s(?:policy|plan|tariff|package|members?|customers?)\b)|^\s?(Plus|Max)\b(?=\s*(?::|$)|\s(?:policy|plan|tariff|package|members?|customers?|limit|pays?|covers?|includes?|reimburses?|offers?|costs?|comes|is|has|gets?|do(?:es)?|leaves?|lacks?|won|isn|doesn)\b)/gu;

// The heading "PLUS" or "PLUS PLAN"
const IN_CAPITALS =
  /(?<=^[\s#*]{0,8}(?:\p{Lu}[\p{Lu}\d]{0,30}\s)?)(PLUS|MAX)\b(?=[\s*:]{0,4}$|\s\p{Lu}{4,20}[\s*:]{0,4}$)/gu;

const PLAN =
  '(?:plan|polic(?:y|ies)|tariff|tier|package|subscription|edition|version|bundle|account|users?|members?|customers?|subscribers?)s?';
// "The Free plan", a "Free" column and "Free: 5 GB". Not "it is free"
const FREE_PLAN = new RegExp(
  `\\b(?:[Ff]ree|FREE)(?=\\s+(?:${PLAN}|PLAN|TIER|VERSION|ACCOUNT|PACKAGE)\\b)|(?<=^[\\s#*•-]{0,8})(?:Free|FREE)(?=[\\s*]{0,4}(?:$|[:–—|]))`,
  'g',
);
// "the Value plan", "on the One tier"
const NAMED_PLAN = new RegExp(
  `(?<=(?:\\b(?:[Tt]he|[Oo]n|[Ww]ith|[Uu]nder|[Ff]or|[Yy]our|[Oo]ur|and|or)\\s|^[\\s#*•-]{0,8}))\\p{Lu}(?:\\p{Ll}{1,30}|\\p{Lu}{1,30})(?=\\s(?:${PLAN}|PLAN|POLICY|TARIFF|TIER|PACKAGE)\\b)`,
  'gu',
);

// "twice a day": an amount of its own
const FREQUENCY = new RegExp(
  `\\b(?:(once|twice|thrice)|(\\d{1,3}|${NUMBER_WORD})\\s+times)\\s+(?:(?:a|per|each|every|an)\\s+(hour|day|night|week|month|year)|(dai|week|month|year)ly)\\b`,
  'gi',
);
const TIMES = { once: 1, twice: 2, thrice: 3 };
const frequency = (_, word, number, unit, often) =>
  `${word ? TIMES[word.toLowerCase()] : number} timesper${(
    unit || often.replace(/^dai$/i, 'day')
  ).toLowerCase()}`;

/** A text with its amounts and group numbers written one way. */
function plain(text) {
  return (
    normalizeText(String(text))
      .replace(/\s+/g, ' ')
      .replace(AGE_OF, (_, who, word, n) => `${who} ${word}no${n}`)
      .replace(/\b(it|that|what|there)['’]s(?=\s)/gi, '$1 is')
      // "Band A's rate" is Band A's, and "€52m" is 52 million euros
      .replace(/(?<=[\p{L}\p{N}])['’]s(?=\s)/gu, '')
      .replace(
        /([$€£]\s?\d+(?:[.,]\d+)*)\s?(m|mn|bn|k)\b/gi,
        (_, number, size) => `${number} ${SIZES[size.toLowerCase()]}`,
      )
      // A bound, not a denial: "must not exceed 120 mg"
      .replace(
        /\b(?:(?:must|may|can|should|do|does|shall)\s*not\s+(?:exceed|be\s+(?:more|longer|higher)\s+than)|(?:no|not)\s+more\s+than)(?=\s)/gi,
        'up to',
      )
      .replace(/\b(?:no|not)\s+(?:less|fewer)\s+than(?=\s)/gi, 'at least')
      .replace(DOTTED, '$1')
      // "10-12 weeks"
      .replace(
        /(?<![\p{L}\p{N}.,/:-])(\d{1,3}(?:\.\d+)?)\s?[-–]\s?(\d{1,3}(?:\.\d+)?)(?![\p{L}\d/:-]|[.,]\d)/gu,
        (whole, from, to) =>
          Number(from) < Number(to) && !/^0\d/.test(to)
            ? `${from} to ${to}`
            : whole,
      )
      .replace(/\s=\s/g, ': ')
      .replace(IN_CAPITALS, '$1name')
      .replace(FREE_PLAN, 'freename')
      .replace(NAMED_PLAN, (name) =>
        STOPWORDS.has(name.toLowerCase()) || GENERIC.has(name.toLowerCase())
          ? `${name}name`
          : name,
      )
      .replace(NAMED_LIKE_WORDS, (_, a, b, c, d) => `${a || b || c || d}name`)
      // "AR_9" is "AR-9"
      .replace(/(?<=[\p{L}\p{N}])_(?=\p{N})|(?<=\p{N})_(?=[\p{L}\p{N}])/gu, '-')
      .replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}/g, ' ')
      .replace(
        /([$€£¥₹])\s?(\d+(?:[.,]\d+)*(?:\s+(?:thousand|million|billion)\b)?)/gi,
        (_, sign, number) => `${number} ${CURRENCY[sign]}`,
      )
      .replace(
        /(\d)\s?([$€£¥₹])/g,
        (_, digit, sign) => `${digit} ${CURRENCY[sign]}`,
      )
      .replace(
        new RegExp(
          `\\b(eur|usd|gbp|chf|jpy|inr|cad|aud|nzd|sek|nok|dkk|pln|cny)\\s?(\\d+(?:[.,]\\d+)*)(?!\\s*${MONEY}\\b)`,
          'gi',
        ),
        '$2 $1',
      )
      .replace(/(\d)\s?%/g, '$1 percent')
      .replace(/(\d)\s?°\s?F\b/g, '$1 fahrenheit')
      .replace(/(\d)\s?°(?:\s?C\b)?/g, '$1 degrees')
      .replace(
        /\b(?:at|to|until|till|from|by)\s+(noon|midday|midnight)\b/gi,
        (whole, at) =>
          whole.replace(at, /midnight/i.test(at) ? '2400 clock' : '1200 clock'),
      )
      .replace(DAY_RANGE, dayRange)
      .replace(DAY_NAME, (_, day) => `${DAYS[dayAt(day)]}`)
      // "7:30-17:00", "9 am-5 pm"
      .replace(
        /(?<![\d:.,/-])(\d{1,2}(?::\d{1,2}|(?:[:.]\d{2})?\s?[ap]\.?m\b\.?))\s?[-–—]\s?(?=\d{1,2}(?::\d|(?:[:.]\d{2})?\s?[ap]\.?m\b))/gi,
        '$1 to ',
      )
      .replace(
        /(?<![\d:.,/-])(\d{1,2})(?:[:.](\d{2}))?\s?([ap])\.?\s?m\b\.?/gi,
        clock,
      )
      .replace(/(?<![\d:.,/-])(\d{1,2}):(\d{1,2})(?!:?\d)/g, (whole, h, m) =>
        // "17:0" in a data file. Not "a ratio of 2:1"
        m.length === 2 || (m === '0' && Number(h) > 0)
          ? clock(whole, h, m.padEnd(2, '0'))
          : whole,
      )
      .replace(/( clock)\s?[-–—]\s?(?=\d+ clock)/g, '$1 to ')
      .replace(/\b(?:19|20)\d\d-(\d{2})-(\d{2})\b/g, (whole, month, day) =>
        dated(whole, MONTHS[month - 1] || '', day),
      )
      .replace(DAY_MONTH, (whole, day, month) => dated(whole, month, day))
      .replace(MONTH_DAY, dated)
      // "In year two"
      .replace(
        COUNTED_LABEL,
        (_, name, n) => `${name} ${ONES.indexOf(n.toLowerCase()) + 1}`,
      )
      // "11 euros online" and "14 euros at the door"
      .replace(
        /(?<!\b(?:in|on|at|for|from|by|of|the|an?)\s)\b(online|offline|abroad|overseas|indoors|outdoors)\b(?=\s*(?:[.,;:)]|$)|\s+(?:and|or|but|while)\b)/gi,
        'on $1',
      )
      // "Non-members", who are no members
      .replace(/\bnon[-\s](?=\p{L})/giu, 'non')
      // "Check-in" and "check-out" are two things
      .replace(
        /\b(check|clock|sign|log|drop|pick)[-\s](in|out|off|up)\b/gi,
        '$1$2',
      )
      .replace(YEAR, (whole, year, after = '', word = '') => {
        const counted =
          /00$/.test(year) &&
          word.length > 2 &&
          !STOPWORDS.has(word.toLowerCase());
        return counted || (word && IS_UNIT.test(word))
          ? whole
          : `yearno${year}${after}`;
      })
      // "Policy no. 1234", "policy no. 77-A"
      .replace(NUMBER_OF, (_, name, n) =>
        /^\d+$/.test(n) ? `${name}no${n}` : `${name} ${n}`,
      )
      .replace(CODE_FIRST, (_, digits, letters) => `codeno${digits}${letters}`)
      .replace(SLASHED, '$1no$2')
      .replace(LONG_CODE, (code) => `codeno${code.replace(/[-/.]/g, 'x')}`)
      .replace(CODE, (_, letters, digits) => `${letters}no${digits}`)
      .replace(THE_NAMED, (whole, the, name, n) =>
        NOT_A_NAME.test(name) ? whole : `${the}${name}no${n}`,
      )
      .replace(NAMED_NUMBER, (whole, name, n, at, all) =>
        NOT_A_NAME.test(name) ||
        (n.length > 2 && /\s/.test(name)) ||
        // "Walks per day: Puppies 4; Adult dogs 3."
        (/:\s(?:[^:.]{0,200}[;,]\s*(?:and\s+)?)?$/.test(
          all.slice(Math.max(0, at - 220), at),
        ) &&
          /^\s*(?:[;,.]|$)/.test(all.slice(at + whole.length)))
          ? whole
          : `${name}no${n}`,
      )
      .replace(
        VARIANT_AFTER,
        // "Pro Max": two of them
        (_, name, after) =>
          `${name}${after.replace(/\s+(\p{L}+?)(?:name)?(?=\s|$)/gu, ' $1variant')}`,
      )
      // "25 euros/night", "5 mg/kg", "50 km/h"
      .replace(/\bkm\s?\/\s?h\b/gi, 'kmh')
      // "IT" and "US", not "it" and "us"
      .replace(CAPITALS, (_, name) => `${name.toLowerCase()}name`)
      // "A one-bedroom flat" isn't one with two
      .replace(ONE_OF, (_, noun) => `one${noun.toLowerCase()} ${noun}`)
      // "12.4 milligrams per liter"
      .replace(PER, (...match) => asRate(match))
      .replace(RATE, '$1$2per$3')
      .replace(/\b(mg|ml)\s?\/\s?kg\b/gi, '$1perkg')
      .replace(/\b(m?g)\s?\/\s?l\b/gi, '$1perl')
      // "16 A"
      .replace(
        /(?<![\p{L}\p{N}.,-])(\d{1,4}(?:[.,]\d+)?)\s?A(?=\s*(?:[.,;:)|!?]|$)|\s+(?:is|for|in|at|on|per|and|or|to|from|while|whereas|but|with|fuse|cable|circuit|current|supply|breaker|plug|socket)\b)/gu,
        '$1 amps',
      )
      // "twice a day", "3 times per week"
      .replace(FREQUENCY, frequency)
      .replace(
        /([\p{L}€$£¥₹]|\d)\s?\/\s?(night|day|week|month|year|hour|person)\b/giu,
        '$1 per $2',
      )
      .replace(LABEL_LETTER, (_, word, first, rest) =>
        [first, ...(rest.match(/\b[A-Z]\b/g) || [])]
          .map(
            (letter) => `${stem(word.toLowerCase())}no${letter.toLowerCase()}`,
          )
          .join(' '),
      )
      .replace(
        NAMED_ROMAN,
        (_, label, one, name, number) =>
          `${(label || name).trim()}no${(one || number).toLowerCase()}`,
      )
      .replace(
        NAMED_LETTER,
        (_, name, letter) => `${name}no${letter.toLowerCase()}`,
      )
      .replace(LABEL_NUMBER, (_, word, first, rest) => {
        const name = stem(word.toLowerCase());
        const numbers = [first, ...(rest.match(/\d+/g) || [])].map(Number);
        if (numbers.length === 2 && /to|-|–/.test(rest)) {
          for (let n = numbers[0] + 1; n < numbers[1]; n++) numbers.push(n);
        }
        return numbers.map((n) => `${name}no${n}`).join(' ');
      })
      .replace(
        AGE_AFTER,
        (_, n, word) =>
          `${SIDE[word.toLowerCase()] || (/under/i.test(word) ? 'under' : 'over')}no${n}`,
      )
      .replace(AGE, (_, word, n) => `${word.toLowerCase()}no${n}`)
      .replace(TIME_KIND, timeKind)
  );
}

const MONTH =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;
const MONTH_BEFORE = new RegExp(
  `\\b${MONTH.source.slice(1, -1)}\\.?\\s+(?:\\d{1,2},?\\s+)?$`,
  'i',
);

/** plain() for a table's cell, where "2000" alone is an amount. */
const cellText = (cell) =>
  /^\s*(?:19|20)\d\d\s*$/.test(cell) ? cell.trim() : plain(cell);

// What stands before a number that says how high something is: "is 287", "a
// score of 412", not "5 out of 10"
const STATED =
  /(?:\b(?:is|are|was|were|be|seats?|sleeps?|holds?|costs?|pays?|scores?|totals?|numbers?|at|to|reached|scored?|has|have|had)|(?<!out\s)\bof|[:=|])\s*$/i;

/** The amounts of a plain() text, with where each stands. */
function amountsIn(text, { bareUnit } = {}) {
  const found = [];
  for (const match of text.matchAll(AMOUNT)) {
    const [whole, number, measure, counted] = match;
    const { values } = extractNumbers(number);
    if (values.length !== 1) continue;
    // "9:00", "A-1042", "10/12"
    const at = match.index;
    if (
      /[:/#]/.test(text[at - 1] || '') ||
      /[\p{L}\d]-$/u.test(text.slice(Math.max(0, at - 2), at))
    )
      continue;
    if (
      /^(?::\d|\/\d|\s?[ap]\.?m\b|(?:st|nd|rd|th)\b)/i.test(
        text.slice(at + number.length, at + number.length + 4),
      )
    )
      continue;
    // "555-0142" is one number, not 555
    const [joined] =
      /^(?:-\d+)+(?![\p{L}\d])/u.exec(text.slice(at + number.length)) || [];
    if (joined && !measure) {
      found.push({
        value: number + joined,
        unit: null,
        counted: false,
        stated: STATED.test(text.slice(Math.max(0, at - 12), at)),
        start: at,
        end: at + number.length + joined.length,
      });
      continue;
    }
    const word = (measure || counted || '').toLowerCase();
    // A date or a year: "December 10, 2026", "10 December"
    if (MONTH.test(counted || '')) continue;
    if (!measure && MONTH_BEFORE.test(text.slice(Math.max(0, at - 16), at)))
      continue;
    if (!measure && !bareUnit && /^(?:19|20)\d\d$/.test(number)) {
      // Not "2000 units"
      const round = /00$/.test(number) && counted && !STOPWORDS.has(word);
      const dated =
        /\b(?:in|since|from|until|before|after|by|the|year|of)\s*$/i.test(
          text.slice(0, at),
        );
      if (!round || dated) continue;
    }
    const plainWord = !measure && (STOPWORDS.has(word) || UNIT_WORDS.has(word));
    const name = stem(word);
    const unit =
      !word || plainWord ? bareUnit || null : UNIT_NAMES[name] || name;
    found.push({
      value: values[0],
      unit,
      counted: !measure && Boolean(unit) && unit !== bareUnit,
      stated: STATED.test(text.slice(Math.max(0, at - 12), at)),
      start: match.index,
      // What is counted is also what the amount is about ("six classes")
      end: match.index + (measure ? whole.length : number.length),
    });
  }
  return found;
}

// Words that say a source holds something, or how an amount is bounded, not
// what it is about
const GENERIC = new Set(
  (
    'only just also mainly mostly additionally however cover coverage include ' +
    'mention describe address discuss reimbursement handbook document source guide state ' +
    'say set give list deal explain pay paid reimburse limit limited ' +
    'maximum cap capped amount sum value rate provide offer grant allow ' +
    'entitle entitled receive get take cost charge apply available insure ' +
    'insured exclude free charge compensate refund reach go stand come be been being ' +
    'average overall'
  )
    .split(' ')
    .map(root),
);

// Read apart, as "negated" and "denies". Not "without": "without a permit"
const NEGATIONS = new Set(
  (
    'none never cannot cant isnt arent wasnt werent dont doesnt didnt wont ' +
    'hasnt havent yes ok'
  ).split(' '),
);

// A unit and nothing else
const SHORT_UNITS = new Set(
  (
    'mg ml mcg kg km cm mm cl dl lb lbs oz ft kmh mph kwh kw hz khz mhz ghz ' +
    'kb mb gb tb kbps mbps gbps chf kr db clock dated degrees fahrenheit ' +
    'm l g w v mmol mol m2 m3 cm2 ha rpm ma mah ah mwh gwh mw gw bar psi volts amps'
  ).split(' '),
);
const RATE_WORD = /^(?:[a-z]{1,4}[23]?per[a-z]{1,3}[23]?|timesper[a-z]+)$/;

// One copy of each word, however many statements hold it
const unique = (words) => [...new Set(words)];
/**
 * Each word once, and "examtwice" for one that is there twice: the "exam
 * date" of the Biology exam isn't its "result date". `text`: the words as
 * they were written, when `words` can hold one of them again.
 */
function withRepeats(words, text = words) {
  const again = (list) => list.filter((w, i) => list.indexOf(w) !== i);
  const twice = again(words);
  const written = twice.length > 0 ? again(text) : [];
  return unique([
    ...words,
    ...twice.filter((w) => written.includes(w)).map((w) => `${w}twice`),
  ]);
}

// Units that are words of their own: "the bar closes at 10"
const ALSO_WORDS = new Set(['bar', 'yard', 'points', 'point', 'pound']);

/** What a text is about: its content words, without numbers and units. */
function wordsOf(text) {
  return (
    tokenize(text)
      .filter(
        (t, i, all) =>
          !STOPWORDS.has(t) &&
          !UNIT_WORDS.has(t) &&
          !NEGATIONS.has(t) &&
          !(
            SHORT_UNITS.has(t) &&
            !(ALSO_WORDS.has(t) && !(i > 0 && numberOf(all[i - 1]) !== null))
          ) &&
          !RATE_WORD.test(t) &&
          t !== 'one' &&
          numberOf(t) === null,
      )
      // "Charging time" is not a charge
      .map((t) => (t === 'charging' ? t : root(t)))
  );
}

const VERB =
  /\b(?:is|are|was|were|be|has|have|had|can|may|must|will|shall|should|do|does|covers?|includes?|insures?|pays?|reimburses?|refunds?|limits?|caps?|costs?|receives?|gets?|allows?|offers?|provides?|grants?|gives?|takes?|(?<!\b(?:the|its|their|our|your|at)\s)lasts?|needs?|requires?|borrows?|earns?|charges?|sets?|carries|carry|comes?|works?|books?(?=\s+up\b)|keeps?|applies|apply|runs?|starts?|ends?|expires?|adds?|contains?|uses?|spends?|claims?(?=\s+up\b)|entitles?|compensates?|goes|go|puts?|states?|says?|lists?|describes?|opens|closes|(?:open|close)(?=\s+(?:at|from|until)\b)|departs?|arrives?|answers?|answered|weighs?|measures|holds|sleeps?|seats?|reach(?:es)?|rose|fell|grew|dropped|employs?|recommends?)\b(?:\s+(?:be|been|not|also|only|always|now|\p{L}+ed|paid|given|set|worth|due|available|entitled))*/iu;
const NEGATION =
  /\b(?:not|no|never|none|without|cannot|excluded|excludes?|exclusions?)\b|n['’]t\b/i;
// What says that something isn't covered, included, given or allowed
const DENIAL =
  /(?:\bnot|\bnever|\bcannot|n['’]t)\s+(?:\p{L}+ly\s+|be\s+|get\s+|eligible\s+|entitled\s+)*(?:cover|include|available|reimburse|refund|pay|paid|insure|allow|offer|provide|get|receive|have|part\s+of|eligible|entitled|given|grant|compensate|permit|recommend|take|claim|use)|\bexclude[sd]?\b|\b(?:is|are)\s+no\s+\p{L}|\bcomes?\s+without\s|^\s*no\s+\p{L}[^,;:.]{1,40}[.]?\s*$|\b(?:has|have|gets?|receives?|offers?|includes?|provides?|covers?)\s+no\s+\p{L}|:\s*(?:none|no|not\s+\p{L}+|n\/a|-|–|—)\s*\.?\s*$/iu;
// "…, but not legal costs or lost keys"
const BUT_NOT =
  /(?:,\s+(?:but\s+)?|\s+but\s+)not\s+(?!(?:only|just|more|less|all|every|always|yet|if|when|until|unless|before|after|be|been|being|cover\w*|includ\w*|allow\w*|pay|paid|reimburs\w*|get|for\s+more|\p{L}+ed)\b)([^.;:()\d]{2,80}?)\s*[.]?\s*$/iu;
const IS_DONE =
  /\b(?:is|are|was|were|be)\s+(?:\p{L}+ly\s+)?\p{L}+(?:ed|id)\b/iu;
const COVERS =
  /\b(?:cover|include|insure|reimburse|available|allow|offer|get|receive|entitle|pa(?:y|id))/i;
const PREPOSITION =
  /\b(for|in|under|with|on|at|during|against|by|from|within|outside|after|before)\b/i;
const PREPOSITIONS = new RegExp(`(?=${PREPOSITION.source})`, 'gi');
const PRONOUN =
  /^\s*(?:it|its|they|their|this|that|these|those|here|there|both|such|the\s+same|each(?=\s+(?:is|are|has|closes|opens|costs|gets|includes|covers|lasts|takes|comes)\b))\b/i;

// "an upper limit of", "the overage charge is": a noun, though it could be a
// verb ("the policy limits theft to…")
const NOUN_OR_VERB =
  /^(?:limits?|caps?|costs?|charges?|claims?|sets?|states?|works?|needs?|runs?|books?|starts?|ends?|takes?|refunds?|offers?|answers?|grants?|covers?|lists?|uses?|pay)$/i;

/** The first verb of a text, as a match, or null. */
function verbOf(text) {
  for (let from = 0; from < text.length; ) {
    const match = VERB.exec(text.slice(from));
    if (!match) return null;
    match.index += from;
    const before = text.slice(Math.max(0, match.index - 60), match.index);
    const after = text.slice(match.index + match[0].length);
    const noun =
      NOUN_OR_VERB.test(match[0].trim()) &&
      // "Hotel limit: …", "the Work visa", "a charge card", "the Plan Start"
      (/^\s*:/.test(after) ||
        (/^\s*\p{Lu}/u.test(match[0]) &&
          /\p{Lu}[\p{L}\d]*\s+$/u.test(before)) ||
        /\b(?:the|an?|our|your|its)\s+$/i.test(before) ||
        (/\b(?:an?|its|no|any)\s+(?:[\p{L}-]+\s+){0,3}$/iu.test(before) &&
          /^\s*(?:of|for|is|in|on|[,:.]|$)/i.test(after)) ||
        (/\b(?:the|this|our|your)\s+(?:[\p{L}-]+\s+){0,3}$/iu.test(before) &&
          /^\s*(?:of|is|are|was|were|:)(?:\s|$)/i.test(after)));
    if (!noun) return match;
    from = match.index + match[0].length;
  }
  return null;
}

/**
 * The phrases of the text before an amount: its verb (null when it has
 * none), and what stands before and after it, each a list of
 * `{ prep, words, text }`.
 */
function phrases(text) {
  const read = (part) =>
    part
      .split(PREPOSITIONS)
      // "For Silver the monthly fee is…"
      .flatMap((p) =>
        new RegExp(`^${PREPOSITION.source}`, 'i').test(p)
          ? p.split(/(?<=^\S+\s+\S.*)\s+(?=(?:the|its|their|an?)\s)/i)
          : [p],
      )
      .filter((p) => p && !/^(?:and|or|,|\s)*$/i.test(p) && p.length > 0)
      .map((p) => {
        const prep = new RegExp(`^${PREPOSITION.source}`, 'i').exec(p);
        return {
          prep: prep ? prep[1].toLowerCase() : null,
          words: wordsOf(p),
          text: p.trim(),
        };
      })
      .filter((p) => p.words.length > 0);
  const verb = verbOf(text);
  if (!verb) return { verb: null, before: read(text), after: [] };
  return {
    verb: wordsOf(verb[0]),
    before: read(text.slice(0, verb.index)),
    after: read(text.slice(verb.index + verb[0].length)),
  };
}

const wordList = (list) => list.flatMap((p) => p.words);
const PLACES = new Set(['in', 'on', 'at', 'within', 'outside']);
/** "50 km/h in towns, 90 on rural roads": two answers to "where?". */
const samePlace = (a, b) => a === b || (PLACES.has(a) && PLACES.has(b));
const isYear = (word) => word.startsWith('yearno');
/** Phrases without the years in them. */
const withoutYears = (list) =>
  list.map((p) =>
    p.words.some(isYear)
      ? { ...p, words: p.words.filter((w) => !isYear(w)) }
      : p,
  );
const lastWord = (list) => {
  const words = wordList(list);
  return words[words.length - 1];
};
const startsWithName = (p) =>
  /^(?:(?:the|a|an|our|your)\s+)?\p{Lu}/u.test(
    p.text.replace(/^(?:The|A|An)\s/, ''),
  );

// Where a sentence breaks into parts that can each hold an amount
const BREAK =
  /((?<!\d),|,(?!\d{3}\b)|[;:–—]|\s-\s|\b(?:and|or|but|plus|while|whereas|compared\s+(?:with|to)|(?:up|down)\s+from|versus|vs\.?)\b|(?<=\bin\s+yearno\d{4})\s+(?=(?:from|to|against|compared)\b))/i;
// A longer list of amounts is not told apart
const MAX_PARTS = 60;

/** Whether a part of a sentence has a subject and a verb of its own. */
function standsAlone(part) {
  const verb = VERB.exec(part);
  return Boolean(verb) && wordsOf(part.slice(0, verb.index)).length > 0;
}

/** Splits a sentence into pieces that each hold at most one run of amounts. */
function pieces(text) {
  const parts = text.split(BREAK);
  const out = [];
  let front = '';
  for (let i = 0; i < parts.length; i += 2) {
    const part = parts[i] || '';
    const mark = (parts[i - 1] || '').toLowerCase();
    const found = amountsIn(part);
    if (found.length === 0) {
      front += `${i > 0 ? mark || ',' : ''} ${part} `;
      continue;
    }
    // "Q1: 410"
    if (/^[:–—]$/.test(mark) && part.slice(0, found[0].start).trim() === '')
      found[0].stated = true;
    const joined = `${front}${front ? mark || ',' : ''} `;
    out.push({
      labels: found.slice(0, MAX_PARTS).map((a) => labelsOf(part, a)),
      one: ONE.test(front + part),
      // "With two dogs, …": what the next amount is about
      opens:
        out.length === 0 &&
        /^\s*(?:with|for|if|when|after|before|under|over|in|at|from|cancel)\b/i.test(
          part,
        ) &&
        /^(?:,|and)?$/.test((parts[i + 1] || '').trim()) &&
        VERB.test(parts[i + 2] || ''),
      front: joined + part.slice(0, found[0].start),
      back: part.slice(found[found.length - 1].end),
      middle: part.slice(found[0].end, found[found.length - 1].start),
      mark: mark.trim(),
      gaps: found.slice(1).map((a, n) => part.slice(found[n].end, a.start)),
      amounts: found,
    });
    front = '';
  }
  return { list: out, rest: front };
}

// "…to 19:00", "until 19:00"
const UNTIL = /\b(?:to|until|till)\s*$/i;
const HAS = /^(?:has|have|had|gets?|receives?|offers?|allows?|gives?)\b/i;
const IT_BEFORE = /\b(?:it|they)\s*$/i;

const LOWER =
  /\b(?:at\s+least|more\s+than|over|above|longer\s+than|minimum(?:\s+of)?)\s*$/i;
const UPPER = /\b(?:less\s+than|under|below|fewer\s+than|shorter\s+than)\s*$/i;

/**
 * An amount as a word that tells statements apart: "14 days" in "Cancel at
 * least 14 days before arrival and you get 100 percent back".
 */
function labelsOf(text, amount) {
  // "500 mg three times a day": each on its own
  if (/^timesper/.test(amount.unit || '')) return [];
  const lead = text.slice(Math.max(0, amount.start - 20), amount.start);
  const label = `#${amount.value}`;
  if (LOWER.test(lead)) return [label, `${label}+`];
  if (UPPER.test(lead)) return [label, `${label}-`];
  return [label];
}

/**
 * The rows a table names after a bound, as words: "Below 99 percent" is row
 * "rowno99000".
 */
const rowWord = ({ value }) => `rowno${Math.round(Number(value) * 1000)}`;
const bounded = (text, amount) =>
  /[+-]$/.test(labelsOf(text, amount).slice(-1)[0] || '');
const rowsOf = (cell) =>
  amountsIn(cell)
    .filter((a) => a.unit !== null && bounded(cell, a))
    .map((a) => ({ ...a, word: rowWord(a) }));
const rowKey = (a) => `${a.value} ${a.unit}`;

/**
 * A text with the bounds that name rows (index.rows) written as those rows:
 * in "Below 99 percent availability, Gold customers get 25 percent credit",
 * 99 percent is no amount that they get.
 */
function withRows(text, rows) {
  if (rows.length === 0) return text;
  const written = plain(text);
  const named = rowsOf(written).filter((a) => rows.includes(rowKey(a)));
  if (named.length === 0 || named.length === amountsIn(written).length) {
    return text;
  }
  return named.reduceRight(
    (rest, a) => `${rest.slice(0, a.start)}${a.word}${rest.slice(a.end)}`,
    written,
  );
}

/** The amounts and "one dog"s in a name, as words. */
function numberLabels(text) {
  const out = amountsIn(text).flatMap((a) => labelsOf(text, a));
  if (ONE.test(text)) out.push('#1');
  return out;
}
const ONE = /\bone\s+(?!of\b|or\b|and\b)\p{L}{3,}/iu;

/**
 * The amounts of one sentence, each with the words it is surely about
 * (`sure`) and those it may be about (`maybe`).
 */
function amountStatements(text) {
  // "theft (up to 500 euros)" is "theft up to 500 euros,". "remote work
  // (working from home for up to ten days)" is about working from home
  const inner = [];
  const flat = text
    .replace(/\(([^()]*)\)/g, (whole, inside, at) => {
      const [first] = amountsIn(inside);
      if (!first || wordsOf(inside.slice(0, first.start)).length === 0) {
        // "500 mg (adults, ibuprofen)" is about both
        const list = first ? inside : inside.replace(/\s*,\s*/g, ' for ');
        // "410 (new customers)"
        const after = !first && /\d\s*$/.test(text.slice(0, at));
        return ` ${after ? 'for ' : ''}${list} , `;
      }
      inner.push({ inside, before: text.slice(0, at) });
      return ' , ';
    })
    .replace(/[()\s]+/g, ' ');
  const bracketed = inner.flatMap(({ inside, before }) => {
    const maybe = wordsOf(before);
    // "Bronze (joining fee: 30 euros; guest fee: 8 euros)"
    const listed =
      /^\s*[^:]{1,60}:\s/.test(inside) &&
      maybe.length > 0 &&
      !VERB.test(before) &&
      amountsIn(before).length === 0;
    return amountStatements(inside).map((f) => ({
      ...f,
      sure: listed ? [...f.sure, ...maybe] : f.sure,
      maybe: [...f.maybe, ...maybe],
    }));
  });
  return [...outerStatements(flat), ...bracketed];
}

const TIMES_OF = { minute: 1, hour: 1, day: 1, week: 1, month: 1, year: 1 };

/** amountStatements for a text without brackets. */
function outerStatements(flat) {
  const all = new Set(wordsOf(flat));
  const { list, rest } = pieces(flat);
  if (list.length === 0) return [];
  // "Members pay 15 euros, non-members 25": euros too
  list.forEach((piece, i) => {
    const last = i > 0 ? list[i - 1].amounts.slice(-1)[0] : null;
    const [a] = piece.amounts;
    if (
      last &&
      last.unit !== null &&
      last.unit !== 'clock' &&
      piece.amounts.length === 1 &&
      a.unit === null &&
      !VERB.test(piece.front) &&
      (wordsOf(piece.front).length > 0
        ? /^\s*[.!]?\s*$/.test(piece.back) &&
          !/(?:[:–—=]|\b(?:of|at))\s*$/i.test(piece.front) &&
          // Not "memory 2 GB, storage 20 GB, connections 100"
          verbOf(list[0].front) !== null
        : // "28 pages in black and 19 in colour"
          /^\s*(?:and|or|but|,)\s*$/i.test(piece.front) &&
          PREPOSITION.exec(piece.back)?.index <= 1)
    ) {
      piece.amounts = [{ ...a, unit: last.unit, counted: last.counted }];
      piece.short = true;
      if (last.counted) piece.elided = last.unit;
    }
    // "…, those with more than five years 30"
    const [, b] = piece.amounts;
    if (
      last &&
      b &&
      piece.amounts.length === 2 &&
      a.unit in TIMES_OF &&
      b.unit === null &&
      piece.gaps[0].trim() === '' &&
      last.unit !== null &&
      /^\s*[.!]?\s*$/.test(piece.back)
    ) {
      piece.amounts = [a, { ...b, unit: last.unit, counted: last.counted }];
      piece.short = true;
      piece.qualified = true;
    }
  });
  // "412 fires, down from 455": fires too
  let counted = null;
  for (const piece of list) {
    // "Nine out of the 20 amino acids"
    piece.amounts = piece.amounts.map((a, i) => {
      const next = piece.amounts[i + 1];
      return next &&
        next.counted &&
        a.unit === null &&
        /^\s*(?:out\s+)?of\s+(?:the\s+|all\s+)?$/i.test(piece.gaps[i])
        ? { ...a, unit: next.unit, counted: true }
        : a;
    });
    piece.amounts = piece.amounts.map((a) => {
      if (a.counted) counted = a.unit;
      const elided =
        a.unit === null &&
        !a.of &&
        counted &&
        a === piece.amounts[0] &&
        /\b(?:from|to|than|against)\s*$/i.test(piece.front);
      if (!elided) return a;
      piece.elided = counted;
      return { ...a, unit: counted, counted: true };
    });
  }
  if (list.reduce((n, p) => n + p.amounts.length, 0) > MAX_PARTS) {
    // Each amount once, about anything the sentence names
    const maybe = [...all];
    const each = new Map();
    for (const { amounts } of list) {
      for (const a of amounts) {
        const key = `${a.value} ${a.unit}`;
        if (!each.has(key)) each.set(key, { amount: a, sure: [], maybe });
      }
    }
    return [...each.values()];
  }
  if (/\brespectively\b/i.test(flat)) return respectively(flat, all);

  let topic = []; // "Under the Standard policy, …"
  let subject = [];
  let verb = [];
  let object = [];
  // "36 months for Silver and Gold": Gold too
  const joined =
    /^\s*(?:and|or|,)\s+((?:the\s+)?[^,;:.]{1,60}?)\s*[.!]?\s*$/i.exec(rest);
  if (joined && !standsAlone(joined[1]) && !VERB.test(joined[1])) {
    const end = list[list.length - 1];
    if (PREPOSITION.test(end.back)) end.back += ` and ${joined[1]}`;
  }
  const tail = wordsOf(
    rest
      .split(BREAK)
      .filter((part) => !standsAlone(part))
      .join(' '),
  );
  const found = [];
  const backs = [];
  let opened = [];
  let carried = [];

  list.forEach((piece, index) => {
    let front = piece.front.replace(
      /^(?:\s*(?:[,;:–—-]|\b(?:and|or|but|plus|while|whereas|versus|vs\.?|compared\s+(?:with|to)|(?:up|down)\s+from)\b))+\s*/i,
      '',
    );
    let maybe = [];
    let gone = [];
    let labelled = false;
    // An opener: "Under the Standard policy, …", "Standard policy: …"
    const opener = /^\s*([^,:;]{1,80}?)\s*(,|:|\s[-–—]\s)(.*)$/s.exec(front);
    if (
      opener &&
      (opener[2] !== ',' ||
        PREPOSITION.exec(opener[1])?.index === 0 ||
        /^(?:once|when|if)\s+\p{L}+$/iu.test(opener[1])) &&
      (opener[2] === ':'
        ? verbOf(`${opener[1]}:`) === null
        : !VERB.test(opener[1]))
    ) {
      const lead = phrases(opener[1]).before;
      if (index > 0 && opener[2] === ',') {
        topic = topic.filter((t) => !lead.some((o) => o.prep === t.prep));
        topic.push(...lead);
      } else topic = lead;
      front = opener[3];
      labelled = lead.length > 0;
      if (index > 0) {
        subject = [];
        object = [];
      }
    }
    const here = phrases(front);
    const back = phrases(
      piece.back.replace(/^\s*(?:per|a|an|each|every)\s+\p{L}+/iu, ' '),
    );
    const backList = [...back.before, ...back.after];
    const named = [...here.before, ...here.after];

    // "…, whereas in 2022 it was 47 million euros": still the revenue
    const thatOf =
      index > 0 && /^\s*(?:that|those)\s+(?:of|for|in)\b/i.test(front);
    // "…, while Gold has 85 euros": of the same fee
    const elided =
      index > 0 &&
      here.verb !== null &&
      here.before.length > 0 &&
      here.after.length === 0 &&
      backList.length === 0 &&
      (thatOf || HAS.test(verbOf(front)[0]));
    if (elided) gone = object.filter((p) => !p.prep);
    if (thatOf && gone.length === 0) gone = subject.filter((p) => !p.prep);
    if (elided && gone.length === 0) gone = carried;
    // "Members pay 15 euros for the workshop, non-members 25"
    if (piece.short && backs.length > 0 && backList.length === 0) {
      gone = backs[backs.length - 1].filter(
        (p) => !p.prep || !named.some((b) => samePlace(b.prep, p.prep)),
      );
    }
    // "In Alpha, 12% of patients felt sick; in Beta, 31% did."
    if (index > 0 && /^\s*(?:do|does|did)\b/i.test(piece.back)) {
      gone = backs[index - 1] || [];
    }
    carried = gone;
    const again =
      index > 0 &&
      here.verb !== null &&
      IT_BEFORE.test(front.slice(0, verbOf(front).index)) &&
      here.before.every((p) => p.prep) &&
      subject.some((p) => !p.prep);
    if (again) {
      const own = new Set(here.before.map((p) => p.prep));
      topic = topic.filter((t) => !own.has(t.prep));
      subject = [
        ...subject.filter((p) => !p.prep || !own.has(p.prep)),
        ...here.before,
      ];
      verb = here.verb;
      if (here.after.length > 0) object = here.after;
      else {
        maybe.push(...wordList(object));
        object = [];
      }
    } else if (index === 0 || (here.verb && here.before.length > 0)) {
      // A statement of its own. An opening phrase stays: "Under Standard,
      // theft is … and water damage is …", unless this one has its own
      const own = new Set(here.before.map((p) => p.prep).filter(Boolean));
      topic = topic.filter((t) => index === 0 || !t.prep || !own.has(t.prep));
      const leading = here.before;
      subject = leading;
      verb = here.verb || [];
      object = here.after;
      if (index > 0) maybe = [];
    } else if (here.verb) {
      // "…and pays water damage up to 900 euros": the same subject
      verb = here.verb;
      if (here.after.length > 0) object = here.after;
      else maybe.push(...wordList(object));
    } else if (named.length > 0) {
      const nouns = named.filter((p) => !p.prep);
      const preps = named.filter((p) => p.prep);
      for (const p of preps) {
        // "…and in Switzerland 190 euros" replaces "in Germany"
        const same = (q) => q.prep === p.prep;
        const held = [topic, subject, object].some((l) => l.some(same));
        const drop = (l) => (held ? l.filter((q) => !same(q)) : l);
        topic = drop(topic);
        subject = drop(subject);
        object = drop(object);
        if (!held && nouns.length === 0 && !backs.some((b) => b.some(same))) {
          // "covers theft up to 500 euros and for water damage 900 euros"
          maybe.push(...wordList(object));
          if (object.length > 0) object = [];
          else {
            maybe.push(...wordList(subject));
            if (index > 0) subject = subject.filter((q) => q.prep);
          }
        }
      }
      if (nouns.length > 0) {
        // "The tenant gives two months' notice, the landlord four"
        if (backList.length === 0 && backs.length > 0 && !piece.short) {
          gone = backs[backs.length - 1].filter((p) => !p.prep).slice(0, 1);
        }
        const objects = object.filter((p) => !p.prep);
        const subjects = subject.filter((p) => !p.prep);
        const sameKind =
          subjects.length > 0 &&
          (lastWord(subjects) === lastWord(nouns) ||
            (startsWithName(nouns[0]) &&
              startsWithName(subjects[0]) &&
              objects.length > 0 &&
              !startsWithName(objects[0])));
        if (
          objects.length > 0 &&
          !(sameKind && lastWord(objects) !== lastWord(nouns))
        ) {
          object = [...nouns, ...preps];
        } else {
          // "The red wine at 17 degrees, the white at 9": wine too
          if (
            index > 0 &&
            wordList(nouns).length === 1 &&
            wordList(subjects).length > 1
          ) {
            maybe.push(lastWord(subjects));
          }
          subject = [
            ...nouns,
            ...preps,
            ...subject.filter((p) => p.prep && preps.length === 0),
          ];
        }
      } else {
        object = [...object, ...preps];
      }
    }

    // "In 2023 there were 412 fires, down from 455 in 2022": not 2023's
    // "For Class II the rate is 22 percent, compared with 14 for Class I"
    const theirs = new Set(
      index > 0 && !here.verb && named.length === 0
        ? backList.map((p) => p.prep).filter(Boolean)
        : [],
    );
    const dates = (list) => {
      const others = list.filter((p) => !theirs.has(p.prep));
      return wordList(backList).some(isYear) ? withoutYears(others) : others;
    };
    const sure = [
      ...wordList(dates(topic)),
      ...wordList(dates(subject)),
      ...verb,
      ...wordList(dates(object)),
      ...wordList(gone),
      ...wordList(backList),
      ...opened,
      ...(piece.one ? ['#1'] : []),
      ...(piece.elided ? [root(piece.elided)] : []),
    ];
    if (piece.opens) opened = [...sure, ...piece.labels.flat()];
    // With nothing of its own ("costs 500 euros and 900 euros"), an amount
    // can be about anything the sentence names
    const own =
      index === 0 ||
      Boolean(here.verb) ||
      labelled ||
      piece.qualified ||
      named.length > 0 ||
      backList.length > 0;
    // What follows the first amount may hold for the next, unless that has
    // its own ("in Germany … in Switzerland")
    for (const before of backs) {
      maybe.push(
        ...wordList(
          before.filter(
            (p) =>
              !backList.some((b) => samePlace(b.prep, p.prep)) &&
              // "for the Tourist visa, whereas for the Work visa it is…"
              !(p.prep && named.some((b) => b.prep === p.prep)),
          ),
        ),
      );
    }
    maybe.push(...tail);
    backs.push(backList);
    const several = piece.amounts.length > 1;
    const before = index > 0 ? list[index - 1].amounts.slice(-1)[0] : null;
    const middle = wordsOf(piece.middle);
    piece.amounts.forEach((amount, i) => {
      const alone = !piece.amounts.some(
        (a, j) =>
          j !== i &&
          comparable(a, amount) &&
          // "The two seminar rooms seat 35"
          !piece.qualified &&
          !(a.counted && amount.unit === null) &&
          !(amount.counted && a.unit === null),
      );
      // "5 projects and 2 GB": two things of one subject
      const coordinated =
        !own &&
        before !== null &&
        (before.unit !== null || /^[;,–—|-]$/.test(piece.mark)) &&
        amount.unit !== null &&
        before.unit !== amount.unit &&
        !(before.unit in TIMES_OF && amount.unit in TIMES_OF);
      const about = !own
        ? coordinated
          ? [...wordList(topic), ...wordList(subject), ...verb]
          : []
        : several && !alone
          ? sure.filter((w) => !wordList(backList).includes(w))
          : [
              ...sure,
              ...middle,
              // The other amounts beside it: "two dogs", for "25 euros"
              ...piece.labels.filter((_, j) => j !== i).flat(),
            ];
      // "Open from 10:00 to 19:00" closes at 19:00
      const until =
        amount.unit === 'clock' &&
        (i > 0
          ? UNTIL.test(piece.gaps[i - 1])
          : /\b(?:until|till|open\s+to)\s*$/i.test(piece.front));
      found.push({
        amount,
        sure: until ? about.map((w) => (w === 'open' ? 'clos' : w)) : about,
        maybe: !own ? [...all] : [...maybe, ...(several ? middle : [])],
        own: named.length > 0 || backList.length > 0,
        index,
      });
    });
  });

  // What stands after a later amount may hold for all of them: "500 euros
  // for theft and 900 euros for water damage under the Standard policy"
  const last = backs[backs.length - 1];
  for (const f of found) {
    if (f.index === backs.length - 1) continue;
    const own = backs[f.index];
    f.maybe.push(
      ...wordList(
        last.filter(
          (p, i) =>
            p.prep &&
            !own.some((b) => b.prep === p.prep) &&
            (i > 0 || own.length === 0),
        ),
      ),
    );
  }
  return found;
}

/** "Theft and water damage are covered up to 500 and 900 euros respectively." */
function respectively(text, all) {
  const found = amountsIn(text);
  const unit = [...found].reverse().find((a) => a.unit && !a.counted);
  const amounts = found.map((a) =>
    unit && (!a.unit || a.counted)
      ? { ...a, unit: unit.unit, counted: false }
      : a,
  );
  const undecided = amounts.map((amount) => ({
    amount,
    sure: [],
    maybe: [...all],
    own: true,
  }));
  // "Under the Standard policy, theft and water damage are…"
  const opener = /^\s*(?:for|in|under|with|on|at|during)\b[^,]{1,80},/i.exec(
    text,
  );
  const from =
    opener && opener[0].length < found[0].start ? opener[0].length : 0;
  const parts = text
    .slice(from, found[0].start)
    .split(/,\s*(?:and\s+)?|\band\b/i);
  if (parts.length !== amounts.length || parts.length < 2) return undecided;
  const first = phrases(parts[0]);
  const last = phrases(parts[parts.length - 1]);
  const names = parts.map((p) => wordsOf(p));
  let shared = wordsOf(text.slice(0, from));
  if (first.verb) {
    names[0] = wordList(first.after);
    shared = [...shared, ...wordList(first.before), ...first.verb];
  }
  if (last.verb) {
    names[parts.length - 1] = wordList(last.before);
    shared = [...shared, ...last.verb, ...wordList(last.after)];
  }
  // "The fee for Bronze, Silver and Gold is…"
  const at = parts[0].search(
    new RegExp(`${PREPOSITION.source}(?!.*${PREPOSITION.source})`, 'i'),
  );
  if (
    !first.verb &&
    at > 0 &&
    !parts.slice(1).some((p) => PREPOSITION.test(p)) &&
    wordsOf(parts[0].slice(0, at)).length > 0 &&
    wordsOf(parts[0].slice(at)).length > 0
  ) {
    names[0] = wordsOf(parts[0].slice(at));
    shared = [...shared, ...wordsOf(parts[0].slice(0, at))];
  }
  if (names.some((n) => n.length === 0)) return undecided;
  return amounts.map((amount, i) => ({
    amount,
    sure: [...names[i], ...shared],
    maybe: [],
    own: true,
  }));
}

/** Whether two amounts can answer the same "how much?". */
function comparable(a, b) {
  return (
    a.unit === b.unit ||
    (a.unit === null && (!a.of || isUnit(a.of, b.unit) || b.unit === null)) ||
    (b.unit === null && (!b.of || isUnit(b.of, a.unit)))
  );
}
/** "metre", from a column "Depth (metres)", is the unit of "14 m". */
const isUnit = (of, unit) =>
  of === unit || UNIT_NAMES[of] === unit || isConcentration(unit);
/** "43 mg/L" can stand in a column "Dissolved solids": those aren't counted. */
const isConcentration = (unit) => /^(?:m[gl]perkg|m?gperl)$/.test(unit || '');

// "Moss Lake (site 3)", "Fern Creek 2.5 kilometers above mouth"
const IN_BRACKETS = /\s*\([^()]*\)\s*$/;
const DISTANCE_FROM =
  /\b\d+(?:\.\d+)?\s\p{L}+\s(?:above|below|from|upstream|downstream|north|south|east|west|off|outside|inside)\b/gu;
/** Whether a row with a name only names a place, whose number is no amount. */
const isPlace = (name) => {
  const bare = name.replace(IN_BRACKETS, '').replace(DISTANCE_FROM, ' ');
  return /^\p{Lu}\p{L}+\s\p{L}/u.test(bare) && !/[\d%$€£:]/.test(bare);
};

const NO_VALUE =
  '(?:[-–—✗✘✕✖❌×x]|no|none|nothing|closed|n\\/?a|nil|un(?:available|insured|paid)|excluded|(?:is\\s+|are\\s+)?not\\s+(?:part\\s+of\\s+(?:this|it|the\\s+(?:plan|policy|package))|(?:\\p{L}+ly\\s+)?(?:covered|included|insured|available|offered|provided|reimbursed|refunded|refundable|paid|applicable|allowed|eligible|entitled|possible|granted|given|permitted|supported|reimbursable))|no\\s+(?:cover|coverage|entitlement|allowance|reimbursement|refund|support|access|benefit|protection))';
const CELL_NO = new RegExp(`^(?:${NO_VALUE}|)\\.?$`, 'iu');
// "Legal costs – none", "Legal costs (not covered)", "Legal costs: n/a"
const NO_ENTRY = new RegExp(
  `^([^:.!?()]{1,80}?)[*_]*\\s*(?:(?::|=|\\s[-–—])[*_]*\\s*${NO_VALUE}|\\(${NO_VALUE}\\))[*_]*\\s*[.]?\\s*$`,
  'iu',
);
// "Theft: 500 euros", "**Theft:** 500 euros"
const KEYED =
  /^(?:[^:.!?]{1,60}:[*_]*\s+\S|[^:.!?=]{1,60}\s=\s\S|\s*(?:\*\*|__)[^*_]{1,60}(?:\*\*|__)\s*[-–—|:,]\s*\S)/;
const HEADING_MARK = /^\s*#{1,6}\s+/;
// Not "14.2 km"
const LIST_MARK = new RegExp(
  `^\\s*(?:[-*•‣◦▪–—]|\\d{1,3}[.)]|[a-z][.)]|\\d{1,2}(?:\\.\\d{1,2})+\\.?(?!\\s+(?:${UNIT}|\\p{L}{1,4}[23]?/\\p{L}+|eur|usd|gbp|chf)\\b|\\s*[%°€$£]))\\s+`,
  'iu',
);
// "Table 2: Gold plan"
const CAPTION =
  /^\s*(?:[*_:]\s*)?(?:table|figure|tab\.|fig\.)\s*\d+\s*[:.–—-]\s+(?=\S)/i;
// "Section 5: Checked luggage"
const SECTION =
  /^\s*(?:section|chapter|part|article|annex|appendix|§)\s*\d+[.:)]?\s+(?=\p{L})/iu;
const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const wordCount = (line) => (line.match(/\S+/g) || []).length;

/** The cells of a table line, or null when it isn't one. */
function cellsOf(line) {
  if (line.length > 2000) return null;
  let cells = null;
  if (line.includes('|')) {
    // An empty first cell is kept: " | Fire | 700"
    const outer = /^\s*\|/.test(line) && /(?<!\\)\|\s*$/.test(line);
    // "\\|" is a "|" inside a cell
    cells = (outer ? line.trim().slice(1, -1) : line)
      .split(/(?<!\\)\|/)
      .map((c) => c.replace(/\\\|/g, '|'));
  } else if (/\S(?:\t| {2,})\s*\S/.test(line)) {
    cells = line.trim().split(/\t+| {2,}/);
  } else if (/\S,\s?\S/.test(line) && !/[.!?:]\s*$/.test(line)) {
    // Not "1,000", but "Ibuprofen,400 mg"
    cells = line.split(/(?<!\d),|,(?!\d{3}\b)/);
    if (
      cells.length < 3 ||
      cells.some((c) => wordCount(c) > 4 || VERB.test(c))
    ) {
      return null;
    }
  }
  return cells && cells.length > 1 ? cells.map((c) => c.trim()) : null;
}

/** Whether a line has a verb: "Work visa" has none. */
function saysSomething(text) {
  const verb = verbOf(text);
  return (
    verb !== null && (verb.index > 0 || !NOUN_OR_VERB.test(verb[0].trim()))
  );
}

/** Whether a line names what follows it: a heading, "Standard policy:". */
function headingOf(line, before, after) {
  const marked = HEADING_MARK.exec(line);
  if (marked) {
    return {
      level: marked[0].trim().length,
      text: line.replace(HEADING_MARK, ''),
    };
  }
  const caption = CAPTION.exec(line.replace(/[*_]{2,}/g, ''));
  if (caption && wordCount(line) <= 14 && !/[.!?]\s*$/.test(line)) {
    const named = line.replace(/[*_]{2,}/g, '').slice(caption[0].length);
    return { level: 8, text: named };
  }
  // "[Gold]" above "fee = 30"
  const bracketed = /^\s*\[([^\][]{1,60})\]\s*$/.exec(line);
  if (bracketed) return { level: 7, text: bracketed[1] };
  const section = SECTION.exec(line);
  if (section && wordCount(line) <= 12 && !/[.!?]\s*$/.test(line)) {
    return { level: 6, text: line.slice(section[0].length) };
  }
  const text = line.trim();
  if (!text || LIST_MARK.test(line)) {
    // "- Standard policy" above an indented list
    if (
      text &&
      after &&
      /^\s+/.test(after) &&
      LIST_MARK.test(after) &&
      !/^\s/.test(line) &&
      amountsIn(plain(text.replace(LIST_MARK, ''))).length === 0
    ) {
      return {
        level: 9,
        text: text.replace(LIST_MARK, '').replace(/:\s*$/, ''),
      };
    }
    return null;
  }
  if (/^(\*\*|__).+\1:?$/.test(text) && wordCount(text) <= 10)
    return { level: 7, text };
  if (/^=+$|^-+$/.test((after || '').trim()) && after.trim().length > 2) {
    return { level: after.includes('=') ? 1 : 2, text };
  }
  if (wordCount(text) > 8 || amountsIn(plain(text)).length > 0) return null;
  // "Based on customer reviews:" says where it is from, not what about
  if (/:$/.test(text)) {
    const about = text.slice(0, -1).replace(/^based\s+on\s[^,]*,?\s*/i, '');
    return { level: 8, text: about };
  }
  const standsAlone = before === undefined || before.trim() === '';
  if (
    standsAlone &&
    after !== undefined &&
    wordCount(text) <= 6 &&
    !/[.!?,;|]$/.test(text) &&
    !text.includes('|') &&
    !/\t| {2,}/.test(text) &&
    !NO_ENTRY.test(text) &&
    !saysSomething(text)
  ) {
    return { level: 7, text };
  }
  return null;
}

// "Marketing year 2003", "Week ending 05/18": when, not how many
const OF_A_PERIOD =
  /\b(?:market(?:ing)?|fiscal|financial|calendar|crop|tax|school|academic|current|previous|prior|last|this)\s+(?:year|month|week|quarter)\b|\b(?:year|month|week|day|quarter)s?\s+(?:end(?:ed|ing|s)?|begin(?:s|ning)?|to\s+date|ago)\b/gi;
/** The unit a table's header or title gives its bare numbers. */
function unitOf(title) {
  // "Walks per day" are no days
  const text = title
    .replace(/\b(?:per|each|every)\s+\p{L}+/giu, ' ')
    .replace(OF_A_PERIOD, ' ');
  const match =
    /[$€£%]|\b(?:eur|usd|gbp|euros?|dollars?|pounds?|percent|days?|weeks?|months?|years?|hours?|minutes?|nights?|km|kg)\b/i.exec(
      text,
    );
  if (!match) return null;
  if (match[0] === '%') return 'percent';
  const name = stem((CURRENCY[match[0]] || match[0]).toLowerCase());
  return UNIT_NAMES[name] || name;
}

// "Week", "Per month", "Yearly price": a column whose name is only a time
const PERIOD_TITLE =
  /^\s*(?:(?:per|an?|1|one)\s+)?(hour|day|night|week|month|quarter|year)s?\s*$/i;
const PERIOD_LABEL =
  /^\s*(?:(?:(?:per|an?|1|one)\s+)?(hour|day|night|week|month|quarter|year)|(dai|week|month|quarter|year|hour)ly)\s*:\s*/i;
/** "weekno" for "Week", "weekno weekly" for "Weekly". */
const periodWord = ([, unit, often]) =>
  unit
    ? `${unit.toLowerCase()}no`
    : `${often.toLowerCase().replace(/^dai$/, 'day')}no ${often.toLowerCase()}ly`;
// "Monthly", "Yearly price"
const PERIOD_ADVERB =
  /^\s*(?:(dai)|(hour|week|month|quarter|year)|annual)(?:ly)?\s*(?:prices?|rates?|fees?|costs?|rent|charges?|payments?)?\s*$/i;
/** The word for the time a column or row is named after: "weekno". */
function periodOf(title) {
  const match = PERIOD_TITLE.exec(title || '');
  if (match) return [`${match[1].toLowerCase()}no`];
  const often = PERIOD_ADVERB.exec(title || '');
  return often
    ? [`${often[1] ? 'day' : (often[2] || 'year').toLowerCase()}no`]
    : [];
}

/**
 * A text with the times it names written as the names of those columns:
 * "10 euros for a week" is the "Week" column's.
 */
const withPeriods = (text, periods) =>
  periods.length === 0
    ? text
    : text.replace(
        new RegExp(
          `(?<!\\bhalf\\s+)(?:\\bfor\\s+)?(?:\\b(?:an?|per|each|every|one|1|the)\\s+|\\s?/\\s?)(${periods
            .map((p) => p.slice(0, -2))
            .join('|')})\\b(?!\\s+(?:pass|ticket|trip|card|shift|visit))`,
          'gi',
        ),
        (_, unit) => ` for ${unit.toLowerCase()}no`,
      );

/** What the bare numbers of a column count: "book" for "Books". */
function lastCounted(title) {
  const words = tokenize(title).filter((t) => !STOPWORDS.has(t));
  const last = words[words.length - 1];
  return last && last.length > 3 && last.endsWith('s') ? stem(last) : null;
}

// "(in thousands)", "millions of dollars", "$ thousands". Not "thousands of visitors"
const SCALE_MONEY =
  '(?:(?:us|u\\.s\\.|constant|current|\\d{4})\\s+)*(?:(?:dollars?|euros?|pounds?)\\b|[$€£])';
const SCALE = new RegExp(
  [
    '\\b(?:in|expressed\\s+in|figures\\s+in)\\s+(?:(?:us|u\\.s\\.|constant|current|\\d{4})\\s+)*(?:(?:dollars?|euros?|pounds?)\\s+in\\s+)?(thousand|million|billion)s?\\b',
    `\\b(thousand|million|billion)s?\\s+of\\s+${SCALE_MONEY}`,
    '[$€£]\\s?(thousand|million|billion)s?\\b',
    // "(Millions)", "(USD million)", "(thousands of metric tons)"
    '[([]\\s*(?:[\\p{L}$€£.]+\\s+){0,2}(thousand|million|billion)s?(?:\\s+(?:of\\s+)?\\p{L}+(?:\\s+\\p{L}+)?)?\\s*\\*?[)\\]]',
    // "($M)", "€ bn"
    '[$€£]\\s?(m|mn|mln|bn|k)(?![\\p{L}\\d])',
    // "($000)", "US$ 000s", "(000 omitted)", "($1,000)", "(1,000 tons)"
    "([$€£]\\s?['’]?000(?:['’]?s)?(?![\\d,.])|[([]\\s*(?:us|usd|eur)?\\s?[$€£]?\\s?['’]?(?:1,?)?000(?:['’]?s)?(?:\\s+\\p{L}+){0,2}\\s*\\*?[)\\]])",
  ].join('|'),
  'iu',
);
const SCALES = {
  thousand: 3,
  k: 3,
  million: 6,
  m: 6,
  mn: 6,
  mln: 6,
  billion: 9,
  bn: 9,
};
/** The power of ten that a title gives the numbers of its table, or null. */
function scaleOf(title) {
  const match = SCALE.exec(title);
  if (!match) return null;
  const word = match.slice(1, 6).find(Boolean) || 'thousand';
  return SCALES[word.toLowerCase()];
}
/** The same for the header of a column, also "Total million bushels". */
function headerScale(cell) {
  const [, word] =
    /(?<!\d\s*)\b(thousand|million|billion)\s+\p{L}{3}/iu.exec(cell) || [];
  return scaleOf(cell) || (word ? SCALES[word.toLowerCase()] : null);
}
/** The money that a title with a scale counts in: "(Dollars in Thousands)". */
function moneyOf(title) {
  if (scaleOf(title) === null) return null;
  if (/\b(?:dollars?|usd)\b|\$/i.test(title)) return 'dollar';
  if (/\beur(?:os?)?\b|€/i.test(title)) return 'euro';
  return /\bpounds?\b|£/i.test(title) ? 'pound' : null;
}
/** "mgperl" for "milligrams per liter" or "(mg/L)". */
function rateOf(title) {
  const [match] = title.matchAll(PER);
  return match ? asRate(match) : null;
}
// "(1,000 tons)" doesn't count the percents and years of its table
const NOT_SCALED = new Set(
  'percent year month week day night hour minute second degree celsius fahrenheit'.split(
    ' ',
  ),
);
/** An amount of a table "in thousands" written out, or null. */
function scaledUp(amount, scale, cell, isOwn) {
  if (
    NOT_SCALED.has(amount.unit) ||
    // "Loans", in a table in thousands of dollars
    (amount.of && (!isOwn || NOT_SCALED.has(amount.of))) ||
    !/^-?\d+(?:\.\d+)?$/.test(amount.value) ||
    /\b(?:thousand|million|billion)\b|%/i.test(cell)
  ) {
    return null;
  }
  const value = Number(amount.value) * 10 ** scale;
  return value === 0 ? null : { ...amount, value: String(Math.round(value)) };
}

/**
 * The names in the sentence above a table: "What the Basic policy pays". Its
 * other words would make this table fit a claim better than the rest of it
 * on the next page. A list ("Basic, Plus and Premium") names no owner.
 */
function namesIn(lead) {
  const text = plain(lead);
  // "Budget by agency (dollars in thousands)": a title, not a sentence
  if (scaleOf(lead) !== null && !VERB.test(text.replace(ARE_IN, ' '))) {
    return wordsOf(text);
  }
  const isName = (w) => /^\p{Lu}[\p{L}\d]+$/u.test(w);
  const words = text.match(/[\p{L}\d]+|[,;:.]/gu) || [];
  const long = words.filter((w) => /^\p{L}{4,}$/u.test(w));
  // "Prices And Deposits For City Bikes"
  if (long.filter(isName).length > long.length / 2) {
    // "Appendix - Grant Case No. XB12-501": its code is one all the same
    return wordsOf(
      words.filter((w) => /^(?:codeno|\p{L}{2,}no\d)/u.test(w)).join(' '),
    );
  }
  const joins = (w) => /^(?:,|and|or|&)$/i.test(w || '');
  const names = [];
  for (let i = 1; i < words.length; i++) {
    if (!isName(words[i]) || /^[.:]$/.test(words[i - 1])) continue;
    let end = i;
    while (isName(words[end + 1] || '')) end++;
    // "the Basic and Plus policies", "the Basic policy and the Plus policy"
    const listed =
      [words[i - 1], words[i - 2], words[end + 1], words[end + 2]].some(
        joins,
      ) &&
      words.some((w, k) => (k < i - 1 || k > end + 1) && k > 0 && isName(w));
    if (!listed) names.push(...words.slice(i, end + 1));
    i = end;
  }
  return wordsOf(names.join(' '));
}

/** What the lines right above a table say of all of it. */
function leadWords(lead) {
  const lines = lead.split('\n').filter((line) => !isScaleLine(line));
  // A title: with a scale or a bracket below it, or "Table 12. …"
  const titled = lead.includes('\n');
  return lines.flatMap((line) =>
    (titled && !VERB.test(plain(line).replace(ARE_IN, ' '))) ||
    CAPTION.test(line.replace(/[*_]{2,}/g, ''))
      ? wordsOf(plain(line))
      : namesIn(line),
  );
}

/**
 * A header with a name above each of its groups of columns, written once
 * ("2003 | | 2004 | ") or in each column, with the name in each. Or null.
 */
function spreadHeader(header, columns) {
  const over = Array.from({ length: columns - 1 }, (_, c) => header[c + 1]);
  const names = [];
  for (const name of over) names.push(name || names.at(-1));
  if (!names[0]) return null;
  const starts = names.flatMap((n, i) => (n === names[i - 1] ? [] : [i]));
  const width = columns > 3 && starts.length > 1 ? starts[1] : 0;
  return width > 1 &&
    names.length === starts.length * width &&
    starts.every((start, i) => start === i * width)
    ? [header[0], ...names]
    : null;
}

/** "station" for "Stations, fathoms": what the title's rows are. */
function kindIn(titles) {
  const [, name] =
    titles
      .map((t) => /^[\s#*]*(\p{Lu}\p{Ll}{2,}s)(?=\s*(?:$|[,:(]))/u.exec(t))
      .find(Boolean) || [];
  return name ? name.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '') : '';
}

const RANGE = /^\s*(\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?)\s*$/i;
const TIMED = /\b(?:times?|hours?|clock)\b/i;
/** "1201 Soybeans": a name behind its code, not an amount of anything. */
const isCodedName = (cell) =>
  /^\s*\d{4,}\s+\p{L}{3}[\p{L}\s,()'’-]*$/u.test(cell) &&
  amountsIn(cellText(cell)).every((a) => a.unit === null || a.counted);

/**
 * The statements of a table: each cell that isn't a name, with its row's
 * names and its column's header.
 */
function tableStatements(rows, headings, lead = '') {
  // A title in the first row, with the header below it
  const [first, second] = rows;
  if (
    rows.length > 2 &&
    first.length > 2 &&
    first[0] &&
    first.slice(1).every((c) => c === '') &&
    second.slice(1).every((c) => c !== '')
  ) {
    const title = first[0].split(/<br\s*\/?>/i).join('\n');
    return tableStatements(rows.slice(1), [...headings, title], lead);
  }
  let header = rows[0];
  let body = rows.slice(1);
  const holds = (cell) =>
    amountsIn(cellText(cell)).length > 0 && !/^\s*(?:19|20)\d\d\s*$/.test(cell);
  // "March 31, 2003 | March 31, 2002", above amounts
  const dayOf = new Map();
  const daily = header.map((h, c) =>
    c > 0 && !body.some((r) => dayColumn(r[c] || '')) ? dayColumn(h) : null,
  );
  if (new Set(daily.filter(Boolean).map((d) => d.word)).size > 1) {
    header = header.map((h, c) => {
      if (!daily[c]) return h;
      dayOf.set(daily[c].name, { ...daily[c], text: h });
      return daily[c].name;
    });
  }
  // "Model | 12 | 24 | 36"
  const numbered = numberedColumns(header, body);
  if (numbered) {
    header = header.map((h, c) => (numbered[c] ? numbered[c].name : h));
  }
  // "1999 Old | 1999 New | Change". With another column between them, the
  // header of a PDF was read wrongly
  const years = header.flatMap((h, c) =>
    /^\s*(?:19|20)\d\d\b/.test(h) ? [c] : [],
  );
  const together = years.length === years.at(-1) - years[0] + 1;
  if (
    header.some(
      (cell, c) =>
        holds(cell) &&
        !(isColumnName(cell) && (together || !years.includes(c))),
    )
  ) {
    header = [];
    body = rows;
  }
  const columns = Math.max(...rows.map((r) => r.length));
  if (header.length > 0) {
    const spread = spreadHeader(header, columns);
    const [below] = body;
    // "2003 | | 2004 |" above "Imports | Exports | Imports | Exports"
    if (
      spread &&
      body.length > 1 &&
      (!below[0] || !header[0]) &&
      below.length === columns &&
      below
        .slice(1)
        .every((c) => /\p{L}/u.test(c) && !holds(c) && !CELL_NO.test(c)) &&
      new Set(below.slice(1)).size < columns - 1
    ) {
      header = spread.map((h, c) => [h, below[c]].filter(Boolean).join(' '));
      body = body.slice(1);
    } else if (spread) header = spread;
    // "2003: imports"
    header = header.map((h) => h.replace(/^(\s*(?:19|20)\d\d)\s*:\s+/, '$1 '));
  }
  // A column of names has no amount in it, and isn't yes or no
  const names = [];
  // One row of amounts under a caption has no name in it
  const unnamedRow =
    body.length === 1 && header.length > 1 && body[0].every((c) => holds(c));
  for (let c = 0; c < columns; c++) {
    const plainNames = body.filter(
      (r) => /\p{L}{3}/u.test(r[c] || '') && !holds(r[c]),
    ).length;
    names[c] =
      (c === 0 && !unnamedRow) ||
      !body.some(
        (r) =>
          (holds(r[c] || '') &&
            // "1201 SOYBEANS", beside "SUNFLOWER SEEDS"
            !(plainNames * 2 >= body.length && isCodedName(r[c]))) ||
          (r[c] && (CELL_NO.test(r[c]) || /^(?:yes|✓|✔)$/i.test(r[c]))),
      );
  }
  // What a sentence above the table says it is about, without the names of
  // its own rows and columns: "What Basic and Plus pay" tells neither apart
  const inside = new Set(
    rows.flatMap((row, i) =>
      (i === 0 ? row : row.slice(0, 1)).flatMap((c) => wordsOf(plain(c))),
    ),
  );
  const inherited = [
    ...headings.flatMap((h) => wordsOf(plain(h))),
    ...leadWords(lead).filter((word) => !inside.has(word)),
  ];
  // "(in US$ 000s) Country" can stand over the names too
  const caption = [header[0] || '', lead, ...headings].join('\n');
  const tableScale = scaleOf(caption);
  const titleUnit =
    unitOf(header[0] || '') ||
    // Not the year in "For the year 2004 (dollars in thousands)"
    moneyOf(caption) ||
    rateOf(caption) ||
    headings.map(unitOf).filter(Boolean).pop() ||
    null;
  // "By forecast period in hours" is what the columns 12, 24 and 36 are
  const tableUnit =
    numbered && titleUnit && isTime(titleUnit)
      ? unitOf(withoutTime(caption))
      : titleUnit;
  const out = [];
  // The cells of each row and of each column, beside which a cell stands
  const titles = Array.from({ length: columns }, (_, c) =>
    plain(header[c] || ''),
  );
  const columnCells = Array.from({ length: columns }, () => []);
  let group = [];
  let groupName;
  let groupText = '';
  const place = placeOf([...headings, ...lead.split('\n')]);
  // "14" in a table called "Stations, fathoms"
  const kind =
    !header[0] && body.length > 1 && body.every((r) => /^\s*\d+\s*$/.test(r[0]))
      ? kindIn([...lead.split('\n'), ...headings.slice().reverse()])
      : '';
  const bare = (cell) => cell.replace(/[*_`]+/g, ' ').trim();
  const months = monthsIn([lead, ...headings].join(' '));
  // The first columns, as long as they hold only dates and times of day
  const isTimed = (c) => TIMED.test(header[c] || '');
  const isWhen = (cell, c) => {
    const when = whenOf(bare(cell), { row: true, timed: isTimed(c), months });
    return when !== null && !/[\p{L}\d]/u.test(when.rest);
  };
  let dated = 0;
  while (
    dated < columns - 1 &&
    body.some((r) => r[dated]) &&
    body.every((r) => !r[dated] || isWhen(r[dated], dated))
  ) {
    dated++;
  }
  const timed = header.some((_, c) => c < Math.max(dated, 1) && isTimed(c));
  const datedBy = [];
  let above = [];
  for (const row of body) {
    const filled = row.filter((c) => c !== '');
    const name = normalizeText(row[0] || '');
    if (
      filled.length === 1 &&
      name &&
      columns > 2 &&
      (!holds(name) || isWhen(name, 0) || (columns > 3 && isPlace(name)))
    ) {
      // Another policy's rows are no neighbors of these
      columnCells.forEach((_, c) => (columnCells[c] = []));
      // As the claims are read: "Plus policy" is a name, not "plus"
      group = wordsOf(plain(name));
      groupName = holds(name)
        ? flat(name.replace(IN_BRACKETS, ''))
        : flat(plain(name));
      groupText = bare(name);
      continue;
    }
    const labels = [];
    const bounds = [];
    const extra = [];
    for (let c = 0; c < columns; c++) {
      if (!names[c]) continue;
      const cell = row[c] || (row.length > 1 ? above[c] : '') || '';
      above[c] = cell;
      labels.push(
        ...wordsOf(plain(cell)),
        ...numberLabels(plain(cell)),
        ...periodOf(cell),
      );
      const named = rowsOf(plain(cell));
      labels.push(...named.map((a) => a.word));
      bounds.push(...named.map(rowKey));
      extra.push(...wordsOf(plain(header[c] || '')));
    }
    const across = [];
    const code = names[0]
      ? codeOf(plain(row[0] || ''), plain(header[0] || kind))
      : null;
    const label = row
      .filter((_, c) => names[c])
      .map(plain)
      .join(' ');
    // "8/14 | 0830", with the date only in the first of its rows
    for (let c = 0; c < dated; c++) if (row[c]) datedBy[c] = bare(row[c]);
    const when = whenOf(
      [groupText, ...datedBy, dated ? '' : bare(row[0] || '')].join(' '),
      {
        row: true,
        timed,
        months,
      },
    );
    for (let c = 0; c < columns; c++) {
      if (names[c] || row[c] === undefined) continue;
      const cell = cellText(row[c]);
      const title = titles[c];
      const about = [
        ...inherited,
        ...group,
        ...labels,
        ...extra,
        ...wordsOf(title),
        ...numberLabels(title),
        ...periodOf(header[c]),
      ];
      const unit =
        moneyOf(header[c] || '') ||
        rateOf(header[c] || '') ||
        unitOf(header[c] || '') ||
        unitOf(row[0] || '') ||
        tableUnit;
      const day = dayOf.get(header[c]);
      const text = [
        ...row.filter((_, i) => names[i]),
        day ? day.text : numbered && numbered[c] ? numbered[c].text : header[c],
        row[c],
      ]
        .filter(Boolean)
        .join(' | ');
      const amounts = amountsIn(cell, { bareUnit: unit });
      // "27-28", as one amount too
      const [, low, high] = RANGE.exec(cell) || [];
      if (low && amounts.length > 0) {
        amounts.push({ ...amounts.at(-1), value: `${low} to ${high}` });
      }
      // "Books: 5" in a "Books" column is five books
      const counted = unit ? null : lastCounted(title);
      if (counted) {
        for (const a of amounts) if (a.unit === null) a.of = counted;
      }
      // "In thousands of dollars": 145 is 145,000 too
      const ownScale = headerScale(header[c] || '');
      const scale = ownScale || tableScale;
      if (scale) {
        for (const a of [...amounts]) {
          const scaled = scaledUp(a, scale, cell, ownScale !== null);
          if (scaled) amounts.push(scaled);
        }
      }
      const isNo = CELL_NO.test(cell.trim());
      const sure = withRepeats([...about, ...(isNo ? [] : wordsOf(cell))]);
      const cells = (amounts.length > 0 ? amounts : [null]).map((amount) => ({
        amount,
        sure,
        maybe: sure,
        own: unique(labels),
        cell: true,
        title: wordsOf(title),
        header: title,
        label,
        ...(code && { code }),
        ...(groupName && { group: groupName }),
        ...(when && { when }),
        ...(day && { day }),
        ...(numbered && numbered[c] && { numbered: numbered[c] }),
        place,
        ...(isNegative(row[c]) && { minus: true }),
        across,
        down: columnCells[c],
        ...(bounds.length > 0 && { rows: bounds }),
        negated: isNo,
        denies: isNo,
        holds:
          amount !== null ||
          /^(?:yes|✓|✔|covered|included|unlimited)\b/i.test(cell.trim()),
        text,
      }));
      across.push(...cells);
      columnCells[c].push(...cells);
      out.push(...cells);
    }
    if (names.every(Boolean)) {
      const sure = unique([...inherited, ...group, ...labels, ...extra]);
      out.push({
        amount: null,
        sure,
        maybe: sure,
        own: unique(labels),
        negated: NEGATION.test(row.join(' ')),
        denies: DENIAL.test(row.join(' ')),
        holds: false,
        text: row.join(' | '),
      });
    }
  }
  return out;
}

/**
 * A table whose cells a loader put on a line each: "Coverage", "Standard",
 * "Premium", "Theft", "500 euros", "900 euros", … Its rows, or null.
 */
function flattenedTable(lines) {
  if (lines.length < 6 || lines.length > 400) return null;
  const holds = lines.map(
    (l) => amountsIn(plain(l)).length > 0 || (l !== '' && CELL_NO.test(l)),
  );
  const first = holds.indexOf(true);
  if (first < 2) return null;
  // The first amount is in the second row: `width` headers, then a name
  for (let width = 2; width < first; width++) {
    if (lines.length % width !== 0) continue;
    const isTable = holds.every((h, i) =>
      i < width || i % width === 0 ? !h : i % width >= first - width ? h : !h,
    );
    if (isTable && lines.length / width >= 3) {
      const rows = [];
      for (let i = 0; i < lines.length; i += width)
        rows.push(lines.slice(i, i + width));
      return rows;
    }
  }
  return null;
}

/** The parts of a sentence that each have a subject and a verb. */
function clausesOf(sentence) {
  const parts = sentence.split(
    /(,\s*(?:and|but|while|whereas)\b|;|\b(?:and|but|while|whereas)\b)/i,
  );
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const part = parts[i];
    if (standsAlone(part) || out.length === 0) out.push(part);
    else out[out.length - 1] += `${parts[i - 1] || ''}${part}`;
  }
  return out;
}

// "the year ended June 30, 2004"
const DATE =
  /\b(?:jan|feb|mar|apr|may|june?|july?|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,\s*\d{4})?\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|june?|july?|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:19|20)\d\d\s*[-–/]\s*(?:(?:19|20)\d\d|\d\d)\b/gi;
/** A paragraph of one sentence without amounts, which can name a table. */
function leadOf(block) {
  const text = block.join(' ').trim();
  // "Table 12. Outlays by agency" is one sentence
  const named = text.replace(/[*_]{2,}/g, '').replace(CAPTION, '');
  return wordCount(text) <= 45 &&
    !LIST_MARK.test(block[0]) &&
    splitSentences(named).length === 1 &&
    (scaleOf(text) !== null ||
      amountsIn(plain(named.replace(DATE, ' '))).length === 0)
    ? text
    : '';
}

// "Outlays are in millions of dollars" names a table as "in millions" does
const ARE_IN = /\b(?:is|are)\s+(?:(?:given|shown|stated)\s+)?in\b/gi;
// What a scale line consists of, besides the scale and a bracket
const OF_A_SCALE = new Set(
  (
    'all the are is of in and by as amount amounts figure figures value values number numbers ' +
    'data budget expressed stated shown given reported thousand thousands million millions ' +
    'billion billions dollar dollars euro euros pound pounds u.s us usd eur gbp s u ' +
    'current constant nominal real unless otherwise noted'
  ).split(' '),
);
/** The title that ends a paragraph: "It has two parts.\nAid by agency". */
function titleOf(block) {
  const last = splitSentences(block.join('\n')).at(-1) || '';
  return leadOf(block) || leadOf(last.split('\n'));
}

/**
 * Whether a cell of the first row names a column although it has a number:
 * "1999 Old", "Total million bushels", "Exports (1,000 metric tons)".
 */
function isColumnName(cell) {
  const words = cell.replace(/^\s*(?:19|20)\d\d\b/, '');
  if (words !== cell) return /^\W*\p{L}{2}/u.test(words) && !/\d/.test(words);
  return (
    /\p{L}{3}/u.test(cell) &&
    headerScale(cell) !== null &&
    !/\d/.test(cell.replace(/\b1[, ]?000\b|(?<!\d)[,.]?000(?:s\b)?/g, '')) &&
    !/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|a|half)\s+(?:thousand|million|billion)\b/i.test(
      cell,
    )
  );
}

/**
 * "Amounts in millions of dollars (unaudited)", between title and table. Not
 * "Amounts in millions of dollars: foreign aid", which says what they are of.
 */
function isScaleLine(line) {
  const text = plain(line)
    .replace(/^#+\s*/, '')
    .trim();
  if (wordCount(text) > 14 || LIST_MARK.test(line) || scaleOf(text) === null) {
    return false;
  }
  const words = text
    .replace(/(\S\s*)\([^()]*\)\s*$/, '$1')
    .toLowerCase()
    .match(/\p{L}+/gu);
  return words !== null && words.every((word) => OF_A_SCALE.has(word));
}

// A sentence that is only a name: "Crew shifts."
const isTitle = (sentence) =>
  wordCount(sentence) <= 5 &&
  !VERB.test(sentence) &&
  !NEGATION.test(sentence) &&
  // "That leaves the Glass Museum."
  !presentedBy(plain(sentence)) &&
  !/:\s+\S/.test(sentence) &&
  amountsIn(plain(sentence)).length === 0;

/**
 * Whether a sentence names another thing of the heading's kind: "The Premium
 * policy…" under "Standard policy".
 */
function namesAnother(sentence, heading) {
  const words = wordsOf(heading);
  const kind = words[words.length - 1];
  if (words.length < 2 || !kind) return false;
  const own = tokenize(sentence);
  return own.some((t, i) => {
    if (i === 0 || root(t) !== kind) return false;
    const before = own[i - 1];
    return (
      !STOPWORDS.has(before) &&
      !words.includes(root(before)) &&
      numberOf(before) === null &&
      !['same', 'other', 'every', 'each', 'all'].includes(before)
    );
  });
}

// "Changing a Business ticket is free": no amount of money
const FREE =
  /\b(?:is|are|for|travels?|stays?|enters?|parks?|rides?|visits?)\s+(?:also\s+)?free\b(?!\s+(?:to|of(?!\s+charge)|from))|\bfree\s+of\s+charge\b|\bat\s+no\s+(?:extra\s+)?(?:cost|charge)\b/i;
const AGAIN =
  /^\s*(?:for|in|under|with|on|at|during|to|from|within|outside|after|before)\s[^,.;:]{2,60}?,?\s(?:it|they)\s+\p{Ll}+/iu;
const INTRODUCTION =
  /^\s*(?:this|these|the|here|below|the\s+following)\s+(?:\p{L}+\s+)?(?:page|document|section|rules?|limits?|table|chapter|leaflet|terms|conditions|amounts|guide|handbook|is|are)\b/iu;

// How a sentence starts that presents the next thing: "Next is the Holm
// ferry.", "After that comes…", "That leaves…", "We start with…"
const PRESENTS =
  /^\s*(?:and\s+|but\s+)?(?:next|then|first|firstly|second|secondly|third|last|lastly|finally|now|also|after|before|besides|beyond|alongside|following|there|here|that|this|we|i|let|look|consider|take|up\s+next|on\s+(?:the|our)\s+list|another|the\s+(?:first|second|third|fourth|next|last|other|final)(?:\s+one)?\s+(?:is|are|comes))\b/iu;
// "Turning to the Building permit, the fee is…"
const TURNS_TO =
  /^\s*(?:(?:turning|moving|coming|going|switching)\s+(?:back\s+|on\s+|over\s+|now\s+)?to|as\s+for|as\s+regards|on\s+to|now\s+(?:to|for))\s+(?:the\s+|our\s+)?([^,.;:]{2,60}),\s/iu;

// "…, but these documents only cover the Mill branch."
const ONLY_ABOUT =
  /(?:^|[,;:]\s+(?:but\s+)?|\bbut\s+)(?:the|these|those|your|our)\s+(?:\p{L}+\s+)?(?:documents?|docs|sources?|texts?|excerpts?|passages?|context|materials?|pages?|handbook|guide|leaflet|manual|website)\s+(?:provided\s+)?(?:(?:only|mainly|mostly|just)\s+)?(?:covers?|describes?|discuss(?:es)?|address(?:es)?|(?:focus(?:es)?|deals?|is|are)\s+(?:only\s+)?(?:on|with|about))\s+(?:the\s+|our\s+)?([^,.;:]{2,60})[.:]?\s*$/iu;

/** The thing that a sentence presents for the next ones, or null. */
function presentedBy(text) {
  const turn =
    TURNS_TO.exec(text) ||
    (amountsIn(text).length === 0 ? ONLY_ABOUT.exec(text) : null);
  let named = turn && turn[1];
  if (
    !named &&
    PRESENTS.test(text) &&
    wordCount(text) <= 14 &&
    !NEGATION.test(text) &&
    !COVERS.test(text) &&
    amountsIn(text).length === 0
  ) {
    const last =
      /\s(?:the|our|a|an)\s+((?:(?!\s(?:the|our|an?)\s)[^,.;:])+)[.!:]?\s*$/i.exec(
        text,
      ) || /\s(\p{Lu}[^\s,.;:]*(?:\s+[^\s,.;:]+){0,4})[.!:]?\s*$/u.exec(text);
    // "After that the museum closes.": a sentence about it
    named = last && !saysSomething(last[1]) ? last[1] : null;
  }
  if (!named) return null;
  const words = wordsOf(named);
  return words.length > 0
    ? { words: unique(words), text: named, introduces: true }
    : null;
}

/**
 * Whether a sentence names a thing only at its end: "Couples prefer the Toy
 * Museum." Not "The Toy Museum is run by the City Council."
 */
function namesAtEnd(text) {
  const name =
    /(?:^|\s)(?:the|our|a|an)\s+(?:\p{Lu}|\d)[^\s,.;:]*(?:\s+[^\s,.;:]+){0,4}[.!?]*\s*$|\s\p{Lu}[^\s,.;:]*(?:\s+[^\s,.;:]+){0,4}[.!?]*\s*$/u.exec(
      text,
    );
  return (
    name !== null &&
    name.index > 0 &&
    !saysSomething(name[0]) &&
    !/\s\p{Lu}\p{Ll}/u.test(text.slice(0, name.index))
  );
}

const ONLY_NO = /^\s*no\s*[.!]?\s*$/i;

// "Q: What is the deposit?", "3. How long does it take?"
const ASKED = /^\s*(?:Q(?:uestion)?\s*\d*\s*[:.)]|\d{1,3}[.)])\s*/i;
const ANSWERED = /^\s*(?:A|Ans|Answer)\s*\d*\s*[:.)]\s*/i;
const ASKS =
  /^(?:(?:and|so|if|when|for|in|on|with|as)\b[^?]*?,?\s+)?(?:what|which|who|whom|whose|when|where|why|how|is|are|was|were|do|does|did|can|could|may|must|will|would|should|has|have|am)\b/i;

/** The question a line asks, without its marks, or null. */
function questionOf(line) {
  const text = line
    .replace(HEADING_MARK, '')
    .replace(/[*_]{2,}/g, '')
    .trim();
  if (!text.endsWith('?') || wordCount(text) > 30) return null;
  const mark = ASKED.exec(text);
  const question = mark ? text.slice(mark[0].length) : text;
  if (/[.!?]\s/.test(question) || !(mark || ASKS.test(question))) return null;
  // "How long does…" and "how much is…" name no length or amount
  return question.replace(/\bhow\s+(?:much|many|long|often)\b/gi, 'how');
}

const MONEY_UNITS = new Set(['euro', 'dollar', 'pound', 'chf']);
const NUMBERED = /^(\p{L}{2,}no)([a-z]|\d+|[ivx]+)$/u;
/** The other names of a word's kind: "tierno2" for "tierno1". */
const kindOf = (word) => {
  const match = NUMBERED.exec(word);
  return match ? match[1] : null;
};
/** Whether two lists name two things of one numbered kind. */
function clashes(words, others) {
  return words.some((w) => {
    const kind = kindOf(w);
    return (
      kind !== null &&
      !others.includes(w) &&
      others.some((o) => kindOf(o) === kind)
    );
  });
}

/** The statements of one sentence of running text. */
function sentenceStatements(sentence, headings, state) {
  // "The Basic policy covers theft and fire, but not legal costs."
  const except = BUT_NOT.exec(sentence);
  if (except && !NEGATION.test(sentence.slice(0, except.index))) {
    const [, tail] = except;
    const kept = `${sentence.slice(0, except.index)}.`;
    const read = sentenceStatements(kept, headings, state);
    const subject = phrases(plain(kept));
    const words = [
      ...headings
        .filter((h) => !namesAnother(kept, h))
        .flatMap((h) => wordsOf(plain(h))),
      // "Hotels are paid up to 70 euros, but not taxis" is about taxis alone
      ...(subject.verb ? subject.before : []).flatMap((p) => {
        if (!IS_DONE.test(kept)) return p.words;
        return p.prep ? wordsOf(p.text.split(',')[0]) : [];
      }),
    ];
    const ruledOut = tail
      .split(/\s*,\s*(?:(?:and|or|nor)\s+)?|\s+(?:and|or|nor)\s+/i)
      .map((item) => wordsOf(plain(item)))
      .filter((item) => item.length > 0);
    return [
      ...read.map((s) => ({ ...s, text: sentence })),
      ...ruledOut.map((item) => {
        const sure = unique([...words, ...item]);
        return {
          amount: null,
          sure,
          maybe: sure,
          own: sure,
          negated: true,
          denies: COVERS.test(kept),
          holds: false,
          text: sentence,
        };
      }),
    ];
  }
  const entry = sentence.replace(LIST_MARK, '');
  const none = NO_ENTRY.exec(entry);
  const written = plain(none ? `${none[1]}: none` : entry);
  // "- Week: 120 euros"
  const period = PERIOD_LABEL.exec(written);
  const text = period
    ? `${periodWord(period)}: ${written.slice(period[0].length)}`
    : written;
  const first = phrases(text);
  const kept = headings.filter((h) => !namesAnother(text, h));
  const heading = kept.flatMap((h) => wordsOf(plain(h)));
  const pointsBack = PRONOUN.test(text);
  // A sentence without an amount can say what the next ones are about: "The
  // Standard policy is for students. Theft is covered up to 500 euros."
  const presented = presentedBy(text);
  const topic =
    presented ||
    (state.topic && !namesAnother(text, state.topic.text) ? state.topic : null);
  const likely = topic && (pointsBack || topic.introduces) ? topic.words : [];
  const amounts = amountStatements(text);
  const all = wordsOf(text);
  const out = [];
  // "The notice period is three months. During probation it is two weeks."
  const inherited = [
    ...heading,
    ...likely,
    ...(/\S\s+it\s+(?:is|lasts?|costs?)\b/i.test(text) ? state.object : []),
    // "To Austria it takes four days", "In the south they fell"
    ...(AGAIN.test(text) ? state.subject : []),
  ];
  if (amounts.length > 0 && !pointsBack && first.verb) {
    state.object = wordList(
      first.after.length > 0 ? first.after : first.before,
    );
    const nouns = first.before.filter((p) => !p.prep);
    // "In the north sales rose": sales
    if (nouns.length > 0) state.subject = wordList(nouns);
    else if (!AGAIN.test(text)) {
      state.subject = first.before.slice(-1).flatMap((p) => p.words.slice(-1));
    }
  }
  // The headings' words, without a heading that the sentence itself repeats
  const unsaid = (sure) =>
    [...kept.map((h) => wordsOf(plain(h))), likely]
      .filter((words) => !words.every((w) => sure.includes(w)))
      .flat();
  // "They get 120 euros for books. They get 80 euros for clothing.": the
  // second says nothing about books
  const verb = pointsBack ? (verbOf(text) || [null])[0] : null;
  const repeats = verb !== null && state.pronounVerb === verb;
  const possible =
    pointsBack && !topic
      ? repeats
        ? []
        : state.previous
      : (topic && topic.maybe) || [];
  // "Connections: 400", "stars: 3.5", "(guest visits: 8 per month)"
  const named =
    /(?:^|\()\s*([^:.()]{1,60}):\s*[\d.,]+(?:\s+(?:per|an?|each)\s+\p{L}+)?[\s).]*$/u.exec(
      text,
    );
  if (named && amounts.length === 1 && amounts[0].amount.unit === null) {
    amounts[0].amount.of = lastCounted(named[1]);
  }
  for (const { amount, sure, maybe } of amounts) {
    // "How much is the deposit?" "50 euros."
    const bare = sure.length === 0 && all.length === 0 && amounts.length === 1;
    // "It's 45 euros: that is the monthly fee for Silver."
    if (sure.length === 0 && amounts.length === 1) sure.push(...all);
    // Not "tier 1" above, for an amount of "tier 2"
    const from = clashes(sure, inherited)
      ? kept
          .map((h) => wordsOf(plain(h)))
          .filter((words) => !clashes(sure, words))
          .flat()
      : inherited;
    // "Members pay 15 euros. Students pay 8."
    if (
      amount.unit === null &&
      !amount.of &&
      amounts.length === 1 &&
      state.money &&
      /\b(?:pays?|costs?)\s+(?:only\s+|just\s+)?[\d.,]+\s*[.!]?\s*$/i.test(text)
    ) {
      amount.unit = state.money;
    }
    if (MONEY_UNITS.has(amount.unit)) state.money = amount.unit;
    const surely =
      (sure.length > 0 || bare) && inherited.length > 0
        ? withRepeats([...sure, ...from], [...all, ...unsaid(sure)])
        : withRepeats(sure, all);
    out.push({
      amount,
      sure: surely,
      maybe:
        maybe.length + possible.length > 0 || surely.length === 0
          ? unique([...surely, ...maybe, ...inherited, ...possible])
          : surely,
      own: inherited.length > 0 && !bare ? unique(sure) : surely,
      negated: NEGATION.test(text),
      denies: false,
      holds: true,
      ...(period && { period: true }),
      text: sentence,
    });
  }
  for (const clause of clausesOf(text)) {
    const own = unique(wordsOf(clause));
    const free = FREE.test(clause) && amountsIn(clause).length === 0;
    const words = inherited.length > 0 ? unique([...own, ...inherited]) : own;
    out.push({
      amount: free ? { value: '0', unit: 'free', counted: false } : null,
      sure: words,
      maybe: words,
      own,
      negated: NEGATION.test(clause),
      denies: DENIAL.test(clause) || (state.asked && ONLY_NO.test(text)),
      holds: COVERS.test(clause) || (state.asked && /^\s*yes\b/i.test(clause)),
      text: sentence,
    });
  }
  // "This page describes the Standard policy." "These rules apply to interns."
  if (presented) {
    state.topic = presented;
  } else if (
    amounts.length === 0 &&
    first.verb &&
    first.after.length > 0 &&
    INTRODUCTION.test(text)
  ) {
    state.topic = {
      words: wordList(first.after),
      text: first.after.map((p) => p.text).join(' '),
      introduces: true,
    };
  } else if (amounts.length === 0 && namesAtEnd(text)) {
    // "Couples prefer the Toy Museum.": what follows can be about either
    state.topic = { words: [], maybe: all, text: '', introduces: true };
    state.object = [];
    state.subject = [];
  } else if (!pointsBack) {
    const words = wordList(first.before);
    if (first.verb && words.length > 0) {
      // Not "Hospital stays are covered in full."
      const introduces =
        amounts.length === 0 &&
        !NEGATION.test(text) &&
        !COVERS.test(text) &&
        /^(?:is|are)\b/i.test(VERB.exec(text)[0]);
      if (introduces || !(topic && topic.introduces)) {
        state.topic = {
          words,
          text: first.before.map((p) => p.text).join(' '),
          introduces,
        };
      }
    }
  }
  state.previous = all;
  state.pronounVerb = verb;
  return out;
}

/**
 * The statements of a text, in order.
 *
 * @param {string} text
 * @param {string[]} [titles] - What the whole text is about (a document's
 *   title)
 * @returns {Array<{amount: {value: string, unit: string|null, counted: boolean}|null, sure: string[], maybe: string[], own: string[], cell?: boolean, negated: boolean, denies: boolean, holds: boolean, text: string}>}
 *   `amount`: null for a statement as such, with or without amounts in it.
 *   `own`: the words of `sure` that no heading gave it.
 *   `denies`: it says that something isn't covered, given or allowed.
 *   `holds`: it says that something is
 */
function readStatements(text, titles = []) {
  const lines = captionsFirst(
    readable(String(text || ''))
      // "Q: What is the deposit? A: 50 euros."
      .replace(/\?([*_]*)[ \t]+(?=[*_]*(?:A|Answer)[*_]*:)/g, '?$1\n')
      .split(/\r?\n/),
  );
  const out = [];
  let stack = titles.map((t) => ({ level: 0, text: t }));
  let paragraph = [];
  let state = {
    topic: null,
    previous: [],
    object: [],
    subject: [],
    pronounVerb: null,
  };
  const headings = () => stack.map((h) => h.text);
  const open = (heading) => {
    lead = '';
    stack = [...stack.filter((h) => h.level < heading.level), heading];
    state = {
      topic: null,
      previous: [],
      object: [],
      subject: [],
      pronounVerb: null,
    };
  };
  // The sentence right above a table, when it is one: "The table below shows
  // what the Premium policy pays in one year."
  let lead = '';
  const flush = () => {
    if (paragraph.length === 0) return;
    const block = paragraph;
    paragraph = [];
    // The title's last line can give the scale, below the title or text
    const end = block.at(-1);
    const own =
      block.length > 1 && scaleOf(end) !== null && leadOf([end])
        ? `${titleOf(block.slice(0, -1))}\n${end}`
        : leadOf(block);
    // "(unaudited)" on a line of its own, below the title or the scale
    const adds = scaleOf(own) !== null || /^[([].{1,60}[)\]]$/.test(own);
    lead = lead && adds ? `${lead}\n${own}` : own;
    // "Theft: 500 euros" on one line, "**Fire:** 700 euros" on the next
    const keyed = block.filter((l) => KEYED.test(l)).length;
    const units = [];
    for (const line of block) {
      if (units.length === 0 || (keyed > 1 && KEYED.test(line)))
        units.push(line);
      else units[units.length - 1] += `\n${line}`;
    }
    let title = null;
    for (const unit of units) {
      splitSentences(unit).forEach((sentence, i, all) => {
        // "How long is the warranty? Two years."
        const asked = all.length > 1 ? questionOf(sentence) : null;
        if (asked) {
          title = asked;
          state.asked = true;
          return;
        }
        if (
          i === 0 &&
          all.length > 1 &&
          isTitle(sentence) &&
          // "Roaming: none" above "Data: 25 euros"
          !NO_ENTRY.test(sentence)
        ) {
          title = sentence.replace(/[.!?:]+$/, '');
          return;
        }
        out.push(
          ...sentenceStatements(
            sentence,
            title ? [...headings(), title] : headings(),
            state,
          ),
        );
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.trim() === '') {
      flush();
      continue;
    }
    const question =
      paragraph.length === 0 || ASKED.test(line.replace(/^[\s*_]+/, ''))
        ? questionOf(line)
        : null;
    if (question) {
      flush();
      const marked = HEADING_MARK.exec(line);
      open({
        level: marked ? marked[0].trim().length : 10,
        text: question,
      });
      state.asked = true;
      continue;
    }
    if (state.asked && paragraph.length === 0) {
      const bare = line.replace(/[*_]{2,}/g, '');
      if (ANSWERED.test(bare)) line = bare.replace(ANSWERED, '');
    }
    if (paragraph.length === 0) {
      // A table: two or more lines with as many cells
      const cells = cellsOf(line);
      if (cells) {
        const rows = [cells];
        let end = i + 1;
        for (; end < lines.length; end++) {
          if (SEPARATOR.test(lines[end])) continue;
          const next = cellsOf(lines[end]);
          if (!next || (!line.includes('|') && next.length !== cells.length))
            break;
          rows.push(next);
        }
        if (rows.length > 1) {
          out.push(...tableStatements(rows, headings(), lead));
          lead = '';
          i = end - 1;
          continue;
        }
      }
      const flat = flatTableAt(lines, i);
      if (flat) {
        out.push(...tableStatements(flat.rows, headings(), lead));
        lead = '';
        i = flat.end - 1;
        continue;
      }
    }
    if (paragraph.length === 0 && isScaleLine(line)) {
      lead = lead ? `${lead}\n${line}` : line;
      continue;
    }
    // "Exports in millions of dollars (net)", below the title
    if (
      paragraph.length === 0 &&
      lead &&
      !HEADING_MARK.test(line) &&
      wordCount(line) <= 14 &&
      (lines[i + 1] || '').trim() === '' &&
      scaleOf(line) !== null &&
      leadOf([line])
    ) {
      lead = `${lead}\n${line}`;
      continue;
    }
    const heading = headingOf(
      line,
      paragraph.length ? 'text' : lines[i - 1],
      lines[i + 1],
    );
    if (heading) {
      flush();
      open(heading);
      if (/^\s*(?:=+|-+)\s*$/.test(lines[i + 1] || '') && heading.level <= 2)
        i++;
      continue;
    }
    if (LIST_MARK.test(line)) flush();
    paragraph.push(line);
    if (LIST_MARK.test(line) && !/^\s+\S/.test(lines[i + 1] || '')) flush();
  }
  flush();
  return out;
}

/**
 * The lines with each caption above its table. Where tables and captions
 * take turns, starting with a table and ending with a caption, each caption
 * belongs to the table above it.
 */
function captionsFirst(lines) {
  // "*Prices in the annex*", next to a table
  const emphasised = (line) =>
    /^\s*([*_]{1,3})(?![*_\s])[^*_|:]+(?<!\s)\1\s*$/.test(line) &&
    wordCount(line) <= 14 &&
    !/[.!?][*_]+\s*$/.test(line);
  const isCaption = (line) =>
    CAPTION.test(line.replace(/[*_]{2,}/g, '')) || emphasised(line);
  if (!lines.some(isCaption)) return lines;
  const out = [];
  // The current run: its tables and captions, with the blank lines after each
  let run = [];
  const flush = () => {
    // "The mill:", its table, "*Measured in dry weather*": a note
    const above = out.findLast((line) => line.trim() !== '') || '';
    if (
      !run[0]?.caption &&
      /[^|]:[*_]*\s*$/.test(above) &&
      !run.some((part) => CAPTION.test(part.lines[0].replace(/[*_]{2,}/g, '')))
    ) {
      out.push(...run.flatMap((part) => part.lines));
      run = [];
      return;
    }
    const below = !run[0]?.caption && run[run.length - 1]?.caption;
    for (const part of run.length > 1 ? run : []) {
      if (!part.caption || !emphasised(part.lines[0])) continue;
      const named = part.lines[0].replace(/[*_]/g, '').trim();
      if (!CAPTION.test(named)) part.lines[0] = `Table 0: ${named}`;
    }
    for (let i = 0; i < run.length; i += below ? 2 : 1) {
      if (below) out.push('', ...run[i + 1].lines, '', ...run[i].lines, '');
      else out.push(...run[i].lines);
    }
    run = [];
  };
  // Two tables or two captions next to each other end a run
  const add = (caption, line) => {
    if (run.length > 0 && run[run.length - 1].caption === caption) flush();
    run.push({ caption, lines: [line] });
  };
  for (const line of lines) {
    const last = run[run.length - 1];
    if (line.trim() === '' && last) {
      last.lines.push(line);
      last.closed = true;
    } else if (isCaption(line)) {
      add(true, line);
    } else if (cellsOf(line) || SEPARATOR.test(line)) {
      if (last && !last.caption && !last.closed) last.lines.push(line);
      else add(false, line);
    } else {
      flush();
      out.push(line);
    }
  }
  flush();
  return out;
}

/** A flattened table that starts at a line: its rows, and where it ends. */
function flatTableAt(lines, start) {
  if (start > 0 && lines[start - 1].trim() !== '') {
    // Only at the start of a run of short lines
    if (wordCount(lines[start - 1]) <= 6) return null;
  }
  const run = [];
  const at = [];
  for (let i = start; i < lines.length && run.length <= 400; i++) {
    const cell = lines[i].trim();
    if (cell === '') continue;
    if (wordCount(cell) > 6 || /[.!?:]$/.test(cell) || HEADING_MARK.test(cell))
      break;
    run.push(cell);
    at.push(i + 1);
  }
  for (let size = run.length; size >= Math.max(6, run.length - 3); size--) {
    const rows = flattenedTable(run.slice(0, size));
    if (rows) return { rows, end: at[size - 1] };
  }
  return null;
}

module.exports = {
  readStatements,
  amountsIn,
  comparable,
  isConcentration,
  plain,
  wordsOf,
  clashes,
  GENERIC,
  NEGATION,
  DENIAL,
  withPeriods,
  withRows,
};

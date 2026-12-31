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
const { UNIT_WORDS, numberOf, root, stem } = require('./claim-words');

const NUMBER_WORD =
  '(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)';
const UNIT =
  '(?:days?|nights?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|seconds?|secs?|euros?|eur|dollars?|usd|pounds?|gbp|francs?|chf|yen|jpy|rupees?|inr|yuan|cny|kron(?:er|or|a|e)|sek|nok|dkk|zloty|pln|cad|aud|nzd|cents?|pence|percent|points?|' +
  'mgperkg|mlperkg|gperl|mgperl|kmh|db|decibels?|mph|km|kilomet(?:er|re)s?|cm|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|m|met(?:er|re)s?|miles?|yards?|feet|foot|ft|inch(?:es)?|' +
  'kg|kilograms?|kilos?|mg|milligrams?|mcg|micrograms?|grams?|g|tonnes?|tons?|lbs?|ounces?|oz|' +
  'ml|millilit(?:er|re)s?|cl|dl|lit(?:er|re)s?|l|gallons?|[kmgtp]b|[kmgt]bps|kwh|kw|watts?|w|volts?|v|amps?|hz|[kmg]hz|bar|psi|kcal|calories|degrees?|fahrenheit|clock|dated)';
const IS_UNIT = new RegExp(`^${UNIT}$`, 'i');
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
};
const MONEY = '(?:eur|usd|gbp|chf|euros?|dollars?|pounds?)';

// A number that names a group, not an amount: "years 7 and 8", "zone 2"
const LABEL_NUMBER =
  /\b(years?|severity|priority|steps?|chapters?|articles?|units?|rooms?|lines?|routes?|gates?|terminals?|models?|sizes?|buildings?|grades?|class(?:es)?|levels?|tiers?|zones?|phases?|plans?|groups?|bands?|categor(?:y|ies)|types?|options?|stages?)\s+(\d{1,2})((?:\s*(?:,|and|or|to|-|–|&)\s*\d{1,2})*)(?![\d.,]*\d|\s*(?:%|€|percent\b|euros?\b|eur\b|days?\b|weeks?\b|months?\b|hours?\b|minutes?\b))/gi;
// "Zone A", "Class B and C": a letter that names a group
const LABEL_LETTER =
  /\b((?:[Zz]one|[Cc]lass(?:es)?|[Gg]rade|[Ll]evel|[Tt]ier|[Pp]hase|[Pp]lan|[Gg]roup|[Bb]and|[Cc]ategor(?:y|ies)|[Tt]ype|[Oo]ption|[Ss]tage|[Bb]uilding|[Bb]lock|[Ww]ing|[Ww]ard|[Tt]erminal|[Gg]ate|[Rr]oute|[Ll]ine|[Mm]odel|[Ss]ize|[Ss]eries|[Ss]chedule|[Vv]itamin|[Hh]epatitis|[Pp]ackage|[Pp]olicy|[Tt]ariff|[Pp]roduct|[Tt]eam|[Ss]ite|[Aa]rea|[Rr]egion)s?)\s+([A-HJ-Z])((?:\s*(?:,|and|or|&)\s*[A-HJ-Z](?![\p{L}\p{N}'’]))*)(?![\p{L}\p{N}'’])/gu;
// "Severity 2 has…", "Tower 3 is…": a named thing, by what follows it
const NAMED_NUMBER =
  /\b(?!(?:Over|Under|About|Around|Only|Within|After|Before|Until|From|With|Than|Least|Most|These|Those|Some)\b)(\p{Lu}\p{Ll}{3,})\s+(\d{1,3})(?=\s+(?:is|are|was|were|has|have|had|can|must|gets?|costs?|covers?|includes?|pays?|allows?|takes?|lasts?|weighs?|runs?|opens?|closes?|holds?|needs?|requires?)\b|\s*(?:[.,;:)!?]|$))/gu;
// "the Aero 15 reaches…"
const THE_NAMED = new RegExp(
  `\\b((?:[Tt]he|[Aa]n?|[Oo]ur|[Yy]our|[Tt]his|[Ee]ach)\\s+)(?!First\\b|Last\\b|Next\\b)(\\p{Lu}\\p{Ll}{2,})\\s+(\\d{1,3})(?![\\p{L}\\p{N}%€$£]|[.,]\\d|\\s*[%€$£°]|[\\s-]+${UNIT}\\b)`,
  'gu',
);
// "HX-200", "A4": a code, not an amount
const CODE =
  /(?<![\p{L}\p{N}-])(?!(?:EUR|USD|GBP|CHF)\b)(?!(?:EUR|USD|GBP|CHF)\d)(\p{Lu}[\p{Lu}\p{N}]{0,7})-?(\d{1,6}\p{Lu}{0,3})(?![\p{L}\p{N}]|[.,:]\d)/gu;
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

// "Employees over 55 receive…"
const AGE =
  /\b(over|under|aged|above|below)\s+(\d{1,2})(?=\s+(?:receives?|gets?|pays?|are|is|have|has|can|may|must|needs?)\b|\s*[,;]|\s*\.?\s*$)/gi;

// "Staff aged 55 or under"
const AGE_AFTER =
  /\b(?:aged\s+)?(\d{1,2})\s+(?:or|and)\s+(under|over|younger|older|above|below|less|more)\b/gi;
const SIDE = { younger: 'under', below: 'under', less: 'under' };
// "day trips", "night shifts": a kind of trip, not a length of time
const TIME_KIND =
  /\b(\S+\s+)?(\S+\s+)?(day|night|week|weekend)\s+(\p{L}{4,})/giu;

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
const NAMED_LIKE_WORDS =
  /(?<=\S\s?)\b(Plus|Max)\b(?!\s*(?:\d|[$€£:])|\.\s*\d)|\b(plus|max)\b(?=\s(?:policy|plan|tariff|package|members?|customers?)\b)|^\s?(Plus|Max)\b(?=\s*(?::|$)|\s(?:policy|plan|tariff|package|members?|customers?|limit|pays?|covers?|includes?|reimburses?|offers?|costs?|comes|is|has|gets?)\b)/g;

/** A text with its amounts and group numbers written one way. */
function plain(text) {
  return (
    normalizeText(String(text))
      .replace(/\s+/g, ' ')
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
      .replace(NAMED_LIKE_WORDS, (_, a, b, c) => `${a || b || c}name`)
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
        /(?<![\d:.,/-])(\d{1,2})(?:[:.](\d{2}))?\s?([ap])\.?\s?m\b\.?/gi,
        clock,
      )
      .replace(/(?<![\d:.,/-])(\d{1,2}):(\d{2})(?!:?\d)/g, (whole, h, m) =>
        clock(whole, h, m),
      )
      .replace(/\b(?:19|20)\d\d-(\d{2})-(\d{2})\b/g, (whole, month, day) =>
        dated(whole, MONTHS[month - 1] || '', day),
      )
      .replace(DAY_MONTH, (whole, day, month) => dated(whole, month, day))
      .replace(MONTH_DAY, dated)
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
      .replace(CODE, (_, letters, digits) => `${letters}no${digits}`)
      .replace(THE_NAMED, (_, the, name, n) => `${the}${name}no${n}`)
      .replace(NAMED_NUMBER, (_, name, n) => `${name}no${n}`)
      // "25 euros/night", "5 mg/kg", "50 km/h"
      .replace(/\b(mg|ml)\s?\/\s?kg\b/gi, '$1perkg')
      .replace(/\b(m?g)\s?\/\s?l\b/gi, '$1perl')
      .replace(/\bkm\s?\/\s?h\b/gi, 'kmh')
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
  /(?:\b(?:is|are|was|were|at|to|reached|scored?|has|have|had)|(?<!out\s)\bof|[:=|])\s*$/i;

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
    'insured exclude free charge compensate refund reach go stand come be been being'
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
    'kb mb gb tb kbps mbps gbps chf mgperkg mlperkg gperl mgperl db clock dated degrees fahrenheit'
  ).split(' '),
);

// One copy of each word, however many statements hold it
const unique = (words) => [...new Set(words)];

/** What a text is about: its content words, without numbers and units. */
function wordsOf(text) {
  return (
    tokenize(text)
      .filter(
        (t) =>
          !STOPWORDS.has(t) &&
          !UNIT_WORDS.has(t) &&
          !NEGATIONS.has(t) &&
          !SHORT_UNITS.has(t) &&
          t !== 'one' &&
          numberOf(t) === null,
      )
      // "Charging time" is not a charge
      .map((t) => (t === 'charging' ? t : root(t)))
  );
}

const VERB =
  /\b(?:is|are|was|were|be|has|have|had|can|may|must|will|shall|should|do|does|covers?|includes?|insures?|pays?|reimburses?|refunds?|limits?|caps?|costs?|receives?|gets?|allows?|offers?|provides?|grants?|gives?|takes?|lasts?|needs?|requires?|borrows?|earns?|charges?|sets?|carries|carry|comes?|works?|books?(?=\s+up\b)|keeps?|applies|apply|runs?|starts?|ends?|expires?|adds?|contains?|uses?|spends?|claims?(?=\s+up\b)|entitles?|compensates?|goes|go|puts?|states?|says?|lists?|describes?)\b(?:\s+(?:be|been|not|also|only|always|now|\p{L}+ed|paid|given|set|worth|due|available|entitled))*/iu;
const NEGATION =
  /\b(?:not|no|never|none|without|cannot|excluded|excludes?|exclusions?)\b|n['’]t\b/i;
// What says that something isn't covered, included, given or allowed
const DENIAL =
  /(?:\bnot|\bnever|\bcannot|n['’]t)\s+(?:\p{L}+ly\s+|be\s+|get\s+|eligible\s+|entitled\s+)*(?:cover|include|available|reimburse|refund|pay|paid|insure|allow|offer|provide|get|receive|have|part\s+of|eligible|entitled|given|grant|compensate)|\bexclude[sd]?\b|\b(?:is|are)\s+no\s+\p{L}|\b(?:has|have|gets?|receives?|offers?|includes?|provides?|covers?)\s+no\s+\p{L}|:\s*(?:none|no|not\s+\p{L}+|n\/a|-|–|—)\s*\.?\s*$/iu;
const COVERS =
  /\b(?:cover|include|insure|reimburse|available|allow|offer|get|receive|entitle|pa(?:y|id))/i;
const PREPOSITION =
  /\b(for|in|under|with|on|at|during|against|by|from|within|outside|after|before)\b/i;
const PREPOSITIONS = new RegExp(`(?=${PREPOSITION.source})`, 'gi');
const PRONOUN =
  /^\s*(?:it|its|they|their|this|that|these|those|here|there|both|such|the\s+same)\b/i;

// "an upper limit of", "the overage charge is": a noun, though it could be a
// verb ("the policy limits theft to…")
const NOUN_OR_VERB =
  /^(?:limits?|caps?|costs?|charges?|claims?|sets?|states?|works?|needs?|runs?|books?|starts?|ends?|takes?|refunds?|offers?)$/i;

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
      ((/\b(?:an?|its|no|any)\s+(?:[\p{L}-]+\s+){0,3}$/iu.test(before) &&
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
  /((?<!\d),|,(?!\d{3}\b)|[;:–—]|\s-\s|\b(?:and|or|but|plus|while|whereas)\b)/i;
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
      amounts: found,
    });
    front = '';
  }
  return { list: out, rest: front };
}

const LOWER =
  /\b(?:at\s+least|more\s+than|over|above|longer\s+than|minimum(?:\s+of)?)\s*$/i;
const UPPER = /\b(?:less\s+than|under|below|fewer\s+than|shorter\s+than)\s*$/i;

/**
 * An amount as a word that tells statements apart: "14 days" in "Cancel at
 * least 14 days before arrival and you get 100 percent back".
 */
function labelsOf(text, amount) {
  const lead = text.slice(Math.max(0, amount.start - 20), amount.start);
  const label = `#${amount.value}`;
  if (LOWER.test(lead)) return [label, `${label}+`];
  if (UPPER.test(lead)) return [label, `${label}-`];
  return [label];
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
        return ` ${list} , `;
      }
      inner.push({ inside, before: text.slice(0, at) });
      return ' , ';
    })
    .replace(/[()\s]+/g, ' ');
  const bracketed = inner.flatMap(({ inside, before }) => {
    const maybe = wordsOf(before);
    return amountStatements(inside).map((f) => ({
      ...f,
      maybe: [...f.maybe, ...maybe],
    }));
  });
  return [...outerStatements(flat), ...bracketed];
}

/** amountStatements for a text without brackets. */
function outerStatements(flat) {
  const all = new Set(wordsOf(flat));
  const { list, rest } = pieces(flat);
  if (list.length === 0) return [];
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

  list.forEach((piece, index) => {
    let front = piece.front.replace(
      /^(?:\s*(?:[,;:–—-]|\b(?:and|or|but|plus|while|whereas)\b))+\s*/i,
      '',
    );
    let maybe = [];
    // An opener: "Under the Standard policy, …", "Standard policy: …"
    const opener = /^\s*([^,:;]{1,80}?)\s*(,|:|\s[-–—]\s)(.*)$/s.exec(front);
    if (
      opener &&
      (opener[2] !== ',' || PREPOSITION.exec(opener[1])?.index === 0) &&
      !VERB.test(opener[1])
    ) {
      const lead = phrases(opener[1]).before;
      if (index > 0 && opener[2] === ',') {
        topic = topic.filter((t) => !lead.some((o) => o.prep === t.prep));
        topic.push(...lead);
      } else topic = lead;
      front = opener[3];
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

    if (index === 0 || (here.verb && here.before.length > 0)) {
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

    const sure = [
      ...wordList(topic),
      ...wordList(subject),
      ...verb,
      ...wordList(object),
      ...wordList(backList),
      ...opened,
      ...(piece.one ? ['#1'] : []),
    ];
    if (piece.opens) opened = [...sure, ...piece.labels.flat()];
    // With nothing of its own ("costs 500 euros and 900 euros"), an amount
    // can be about anything the sentence names
    const own =
      index === 0 ||
      Boolean(here.verb) ||
      named.length > 0 ||
      backList.length > 0;
    // What follows the first amount may hold for the next, unless that has
    // its own ("in Germany … in Switzerland")
    for (const before of backs) {
      maybe.push(
        ...wordList(
          before.filter((p) => !backList.some((b) => b.prep === p.prep)),
        ),
      );
    }
    maybe.push(...tail);
    backs.push(backList);
    const several = piece.amounts.length > 1;
    const middle = wordsOf(piece.middle);
    piece.amounts.forEach((amount, i) => {
      const alone = !piece.amounts.some(
        (a, j) => j !== i && comparable(a, amount),
      );
      found.push({
        amount,
        sure: !own
          ? []
          : several && !alone
            ? sure.filter((w) => !wordList(backList).includes(w))
            : [
                ...sure,
                ...middle,
                // The other amounts beside it: "two dogs", for "25 euros"
                ...piece.labels.filter((_, j) => j !== i).flat(),
              ],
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
    (a.unit === null && (!a.of || a.of === b.unit || b.unit === null)) ||
    (b.unit === null && (!b.of || b.of === a.unit))
  );
}

const CELL_NO =
  /^(?:[-–—✗✘×x]|no|none|n\/?a|nil|not\s+(?:covered|included|insured)|excluded|)\.?$/i;
const HEADING_MARK = /^\s*#{1,6}\s+/;
const LIST_MARK = /^\s*(?:[-*•‣◦▪]|\d{1,3}[.)]|\d{1,2}(?:\.\d{1,2})+\.?)\s+/;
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
    const outer = /^\s*\|/.test(line) && /\|\s*$/.test(line);
    cells = (outer ? line.trim().slice(1, -1) : line).split('|');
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

/** Whether a line names what follows it: a heading, "Standard policy:". */
function headingOf(line, before, after) {
  const marked = HEADING_MARK.exec(line);
  if (marked) {
    return {
      level: marked[0].trim().length,
      text: line.replace(HEADING_MARK, ''),
    };
  }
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
      amountsIn(plain(text)).length === 0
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
  if (/:$/.test(text)) return { level: 8, text: text.slice(0, -1) };
  const standsAlone = before === undefined || before.trim() === '';
  if (
    standsAlone &&
    after !== undefined &&
    wordCount(text) <= 6 &&
    !/[.!?,;|]$/.test(text) &&
    !text.includes('|') &&
    !/\t| {2,}/.test(text) &&
    !VERB.test(text)
  ) {
    return { level: 7, text };
  }
  return null;
}

/** The unit a table's header or title gives its bare numbers. */
function unitOf(text) {
  const match =
    /[$€£%]|\b(?:eur|usd|gbp|euros?|dollars?|pounds?|percent|days?|weeks?|months?|years?|hours?|minutes?|nights?|km|kg)\b/i.exec(
      text,
    );
  if (!match) return null;
  if (match[0] === '%') return 'percent';
  const name = stem((CURRENCY[match[0]] || match[0]).toLowerCase());
  return UNIT_NAMES[name] || name;
}

/** What the bare numbers of a column count: "book" for "Books". */
function lastCounted(title) {
  const words = tokenize(title).filter((t) => !STOPWORDS.has(t));
  const last = words[words.length - 1];
  return last && last.length > 3 && last.endsWith('s') ? stem(last) : null;
}

/**
 * The statements of a table: each cell that isn't a name, with its row's
 * names and its column's header.
 */
function tableStatements(rows, headings) {
  let header = rows[0];
  let body = rows.slice(1);
  const holds = (cell) =>
    amountsIn(cellText(cell)).length > 0 && !/^\s*(?:19|20)\d\d\s*$/.test(cell);
  if (header.some(holds)) {
    header = [];
    body = rows;
  }
  const columns = Math.max(...rows.map((r) => r.length));
  // A column of names has no amount in it, and isn't yes or no
  const names = [];
  for (let c = 0; c < columns; c++) {
    names[c] =
      c === 0 ||
      !body.some(
        (r) =>
          holds(r[c] || '') ||
          (r[c] && (CELL_NO.test(r[c]) || /^(?:yes|✓|✔)$/i.test(r[c]))),
      );
  }
  const inherited = headings.flatMap((h) => wordsOf(plain(h)));
  const tableUnit =
    unitOf(header[0] || '') ||
    headings.map(unitOf).filter(Boolean).pop() ||
    null;
  const out = [];
  let group = [];
  let above = [];
  for (const row of body) {
    const filled = row.filter((c) => c !== '');
    if (filled.length === 1 && row[0] && columns > 2 && !holds(row[0])) {
      group = wordsOf(row[0]);
      continue;
    }
    const labels = [];
    const extra = [];
    for (let c = 0; c < columns; c++) {
      if (!names[c]) continue;
      const cell = row[c] || (row.length > 1 ? above[c] : '') || '';
      above[c] = cell;
      labels.push(...wordsOf(plain(cell)), ...numberLabels(plain(cell)));
      extra.push(...wordsOf(plain(header[c] || '')));
    }
    for (let c = 0; c < columns; c++) {
      if (names[c] || row[c] === undefined) continue;
      const cell = cellText(row[c]);
      const title = plain(header[c] || '');
      const about = [
        ...inherited,
        ...group,
        ...labels,
        ...extra,
        ...wordsOf(title),
        ...numberLabels(title),
      ];
      const unit = unitOf(header[c] || '') || unitOf(row[0] || '') || tableUnit;
      const text = [...row.filter((_, i) => names[i]), header[c], row[c]]
        .filter(Boolean)
        .join(' | ');
      const amounts = amountsIn(cell, { bareUnit: unit });
      // "Books: 5" in a "Books" column is five books
      const counted = unit ? null : lastCounted(title);
      if (counted) {
        for (const a of amounts) if (a.unit === null) a.of = counted;
      }
      const sure = unique([...about, ...wordsOf(cell)]);
      out.push(
        ...(amounts.length > 0 ? amounts : [null]).map((amount) => ({
          amount,
          sure,
          maybe: sure,
          own: unique(labels),
          cell: true,
          negated: CELL_NO.test(cell.trim()),
          denies: CELL_NO.test(cell.trim()),
          holds:
            amount !== null ||
            /^(?:yes|✓|✔|covered|included|unlimited)\b/i.test(cell.trim()),
          text,
        })),
      );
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

// A sentence that is only a name: "Crew shifts."
const isTitle = (sentence) =>
  wordCount(sentence) <= 5 &&
  !VERB.test(sentence) &&
  !NEGATION.test(sentence) &&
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
const INTRODUCTION =
  /^\s*(?:this|these|the|here|below|the\s+following)\s+(?:\p{L}+\s+)?(?:page|document|section|rules?|limits?|table|chapter|leaflet|terms|conditions|amounts|guide|handbook|is|are)\b/iu;

/** The statements of one sentence of running text. */
function sentenceStatements(sentence, headings, state) {
  const text = plain(sentence.replace(LIST_MARK, ''));
  const first = phrases(text);
  const kept = headings.filter((h) => !namesAnother(text, h));
  const heading = kept.flatMap((h) => wordsOf(plain(h)));
  const pointsBack = PRONOUN.test(text);
  // A sentence without an amount can say what the next ones are about: "The
  // Standard policy is for students. Theft is covered up to 500 euros."
  const topic =
    state.topic && !namesAnother(text, state.topic.text) ? state.topic : null;
  const likely = topic && (pointsBack || topic.introduces) ? topic.words : [];
  const amounts = amountStatements(text);
  const all = wordsOf(text);
  const out = [];
  // "The notice period is three months. During probation it is two weeks."
  const inherited = [
    ...heading,
    ...likely,
    ...(/\S\s+it\s+(?:is|lasts?|costs?)\b/i.test(text) ? state.object : []),
  ];
  if (amounts.length > 0 && !pointsBack && first.verb) {
    state.object = wordList(
      first.after.length > 0 ? first.after : first.before,
    );
  }
  const possible = pointsBack && !topic ? state.previous : [];
  for (const { amount, sure, maybe } of amounts) {
    const surely =
      sure.length > 0 && inherited.length > 0
        ? unique([...sure, ...inherited])
        : unique(sure);
    out.push({
      amount,
      sure: surely,
      maybe:
        maybe.length + possible.length > 0 || surely.length === 0
          ? unique([...surely, ...maybe, ...inherited, ...possible])
          : surely,
      own: inherited.length > 0 ? unique(sure) : surely,
      negated: NEGATION.test(text),
      denies: false,
      holds: true,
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
      denies: DENIAL.test(clause),
      holds: COVERS.test(clause),
      text: sentence,
    });
  }
  // "This page describes the Standard policy." "These rules apply to interns."
  if (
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
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  let stack = titles.map((t) => ({ level: 0, text: t }));
  let paragraph = [];
  let state = { topic: null, previous: [], object: [] };
  const headings = () => stack.map((h) => h.text);
  const open = (heading) => {
    stack = [...stack.filter((h) => h.level < heading.level), heading];
    state = { topic: null, previous: [], object: [] };
  };
  const flush = () => {
    if (paragraph.length === 0) return;
    const block = paragraph;
    paragraph = [];
    const keyed = block.filter((l) => /^[^:.!?]{1,60}:\s+\S/.test(l)).length;
    const units = keyed === block.length ? block : [block.join('\n')];
    let title = null;
    for (const unit of units) {
      splitSentences(unit).forEach((sentence, i, all) => {
        if (i === 0 && all.length > 1 && isTitle(sentence)) {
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
    const line = lines[i];
    if (line.trim() === '') {
      flush();
      continue;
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
          out.push(...tableStatements(rows, headings()));
          i = end - 1;
          continue;
        }
      }
      const flat = flatTableAt(lines, i);
      if (flat) {
        out.push(...tableStatements(flat.rows, headings()));
        i = flat.end - 1;
        continue;
      }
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
  plain,
  wordsOf,
  GENERIC,
  NEGATION,
  DENIAL,
};

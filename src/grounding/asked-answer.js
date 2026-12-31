'use strict';

/**
 * Whether a sentence of the sources answers an indirect question: "who leads
 * the lung unit" against "Dr Lindqvist leads the lung unit." The sentence
 * must hold every word of the question, its verb included, and the kind of
 * answer it asks for: somebody for "who", a place for "where". Anything less
 * leaves the question open, because "what a guided tour costs" isn't
 * answered by when the tours start.
 */

const {
  splitSentences,
  tokenize,
  extractNumbers,
  STOPWORDS,
} = require('../evaluate/scoring');
const { root, sourceText } = require('./claim-words');
const { readable } = require('./layouts');

const IRREGULAR = new Map(
  (
    'took:take taken:take met:meet held:hold paid:pay ran:run built:build ' +
    'sold:sell left:leave began:begin begun:begin led:lead made:make gave:give ' +
    'given:give got:get went:go gone:go kept:keep sent:send won:win wrote:write ' +
    'written:write taught:teach chose:choose chosen:choose spoke:speak ' +
    'spoken:speak drove:drive driven:drive bought:buy brought:bring ' +
    'grew:grow grown:grow rose:rise risen:rise fell:fall fallen:fall ' +
    'lent:lend spent:spend lost:lose taking:take became:become came:come ' +
    'raise:rise raises:rise raised:rise carried:carry studied:study wore:wear worn:wear ate:eat eaten:eat slept:sleep swam:swim'
  )
    .split(' ')
    .map((pair) => pair.split(':')),
);
// "storage", for "can store"
const NOUN_OF = new Map(
  'storage:store registration:register cancellation:cancel payment:pay delivery:deliver refusal:refuse closure:close'
    .split(' ')
    .map((pair) => pair.split(':').map(root)),
);
/** "approval" and "approves", "reimbursement" and "reimbursed". */
const loose = (word) => {
  const same = NOUN_OF.get(word) || word;
  return same.length > 6
    ? same.replace(/(?:ement|ment|ation|ion|al|er|e)$/, '')
    : same;
};
const form = (token) => loose(root(IRREGULAR.get(token) || token));

const FILLER = new Set(
  'there another any anything someone people person anyone us me you exactly exact ever also own one per each every all other others'.split(
    ' ',
  ),
);
const wordsOf = (text) => [
  ...new Set(
    tokenize(text)
      .filter((t) => !STOPWORDS.has(t) && !FILLER.has(t))
      .map(form),
  ),
];

const NUMBER = /\d|\b(?:one|once|twice)\b/i;
const hasNumber = (text) =>
  NUMBER.test(text) || extractNumbers(text).values.length > 0;
const MONEY =
  /[$€£]\s?\d|\b(?:euros?|eur|dollars?|usd|pounds?|gbp|cents?|pence|francs?|chf|crowns?|kronor|kroner|free)\b/i;
const COSTS =
  /\b(?:costs?|prices?|priced|pay|pays|paid|charges?|charged|fees?|rent|sells?|sold|extra)\b/i;
const TIME_UNIT =
  /\b(?:seconds?|minutes?|hours?|days?|nights?|weeks?|months?|quarters?|years?|weekends?)\b/i;
const LENGTH =
  /\b(?:m|cm|mm|km|metres?|meters?|centimet(?:re|er)s?|millimet(?:re|er)s?|kilomet(?:re|er)s?|miles?|feet|foot|inch(?:es)?|yards?)\b/i;
const AREA =
  /\b(?:m2|sqm|km2|ha|hectares?|acres?|square|litres?|liters?|gb|mb|tb|cubic)\b|m²|m³/i;
const WEIGHT =
  /\b(?:kg|g|kilos?|kilograms?|grams?|tonnes?|tons?|lbs?|pounds?)\b/i;
const HOW = {
  long: LENGTH,
  high: LENGTH,
  tall: LENGTH,
  deep: LENGTH,
  wide: LENGTH,
  thick: LENGTH,
  far: LENGTH,
  heavy: WEIGHT,
  old: /\byears?\b|\bmonths?\b|\baged?\b/i,
  big: new RegExp(`${LENGTH.source}|${AREA.source}`, 'i'),
  large: new RegExp(`${LENGTH.source}|${AREA.source}`, 'i'),
  hot: /°|\bdegrees\b/i,
  cold: /°|\bdegrees\b/i,
  warm: /°|\bdegrees\b/i,
  loud: /\bdb\b|\bdecibels?\b/i,
  fast: /\bkm\/h\b|\bmph\b|\bper\s+(?:hour|second|minute)\b/i,
};
// "how high the limit is" asks for an amount of any kind
const LIMIT_ASKED =
  /\bhow\s+(?:high|large|big|low|small)\b.*\b(?:limits?|caps?|maximum|minimum|costs?|prices?|fees?|charges?|rents?|allowances?|budgets?|dues|deposits?|payouts?|payments?|excess|premiums?|fines?|rates?|discounts?|credits?|(?:sick\s+)?pay|pensions?|interest|refunds?|bonus(?:es)?|grants?|salar(?:y|ies)|wages?|entitlements?|quotas?|cover(?:age)?)\b/i;
const SIZES =
  /\b(?:long|high|tall|deep|wide|thick|heavy|old|large|big|in\s+(?:length|height|width|depth|size|diameter))\b/i;
/**
 * Whether a text gives a size of the kind that "how high" asks for: "is 312
 * metres long" says how long, "is 312 metres" can say either, and "walks 18
 * kilometres" no size at all.
 */
function givesSize(kind, text) {
  // "a team of twelve", "the budget of 80,000 euros"
  if (/^(?:large|big|high)$/.test(kind)) {
    const [, group] =
      /\b(?:team|group|class|board|committee|crew|staff|panel|budget|fund|grant|prize|loan|fine|fee|deposit|rent)\s+of\s+(\S+\s+\S+|\S+)/i.exec(
        text,
      ) || [];
    if (group && hasNumber(group)) return true;
  }
  if (!hasNumber(text)) return false;
  if (HOW[kind] === LENGTH) {
    text = text.replace(/\b(?:cubic|square)\s+\p{L}+/giu, ' ');
  }
  if (!HOW[kind].test(text)) return false;
  if (kind === 'far' || kind === 'fast' || kind === 'loud') return true;
  const said = SIZES.exec(text);
  const alike =
    { high: 'tall', tall: 'high', big: 'large', large: 'big' }[kind] || kind;
  if (new RegExp(`\\b(?:${kind}|${alike})\\b`, 'i').test(text)) return true;
  if (said) return false;
  return /(?:\b(?:is|are|was|were|measures?|weighs?|covers?|holds?|of)\s+(?:(?:about|around|nearly|almost|only|just|up\s+to|over|roughly)\s+)?|:\s*)\d/i.test(
    text,
  );
}
const DAY =
  '(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekdays?|weekends?|january|february|march|april|june|july|august|september|october|november|december';
const WHEN = new RegExp(
  `\\b(?:${DAY})\\b|\\b(?:in|before|after|until|since|by|from)\\s+may\\b|\\b\\d{1,2}\\s+may\\b|\\bmay\\s+\\d{1,2}\\b|\\bat\\s+the\\s+(?:end|start|beginning)\\s+of\\b|\\b\\d{1,2}[:.]\\d{2}\\b|\\b\\d{1,2}(?:st|nd|rd|th)\\b|\\b(?:1[5-9]|20)\\d{2}\\b|\\b\\d{1,2}\\s?(?:am|pm)\\b|\\b(?:midnight|noon|dawn|dusk)\\b|\\b(?:in|on|at|during|before|after|by|each|every|last|next)\\s+(?:the\\s+)?(?:\\w+\\s+)?(?:mornings?|afternoons?|evenings?|nights?|spring|summer|autumn|winter|arrival|departure|request|first\\s+\\w+|last\\s+\\w+|day|week|month|year)\\b|\\b(?:with)?in\\s+(?:\\w+\\s+){1,2}(?:minutes?|hours?|days?|weeks?|months?|years?)\\b|\\b(?:minutes?|hours?|days?|weeks?|months?|years?)\\s+(?:after|before|later)\\b`,
  'i',
);
const YEAR_ONLY = /\b(?:1[5-9]|20)\d{2}\b/;
// "three weeks after the course" is not how long it lasts
const FROM_THEN =
  /\b(?:days?|weeks?|months?|years?|hours?|minutes?)\s+(?:after|before|from)\b/i;
const OFTEN =
  /\b(?:every|each|daily|weekly|fortnightly|monthly|quarterly|yearly|annually|hourly|once|twice|times)\b|\b(?:per|an?)\s+(?:day|week|month|year|hour)\b/i;
const WHY =
  /\b(?:because|since|due\s+to|owing\s+to|as\s+a\s+result|so\s+that|in\s+order\s+to|thanks\s+to|(?:helped|caused|delayed|hit|slowed)\s+by|(?:closed|shut|cancelled|postponed|stopped)\s+(?:for|by|after|because))\b|,\s*so\b/i;
const PLACE =
  /\b(?:in|at|on|from|near|outside|inside|behind|beside|to|under|opposite|into)\s+(?:(?:the|a|an|its|their|our)\s+)?([\p{L}\d-]+(?:\s+[\p{L}\d-]+)?)/giu;
const NOT_PLACE = new RegExp(
  `^(?:${DAY}|may|time|advance|request|arrival|foot|total|all|case|order|writing|food|addition|average|least|most|once|first(?!\\s+floor)|second(?!\\s+floor)|day|week|month|year|morning|afternoon|evening|night|spring|summer|autumn|winter|\\d[\\w-]*)\\b`,
  'i',
);
const BE = '(?:is|are|was|were|means?|:)';
const VERBS =
  /\b(?:is|are|was|were|be|has|have|had|can|may|must|will|should|do|does|did|\p{L}{2,}ed)\b/iu;
// The words a sentence opens with, when no verb is known in it
const OPENING = 3;

const NAMES = /(?<=\S\s)\p{Lu}\p{L}+|^\p{Lu}\p{L}+(?=\s+\p{Lu}\p{L})/gu;

// What points back to the sentence before
const BACK = /^\W*(?:it|its|they|their|he|she|his|her|this|these)\b/i;
const readOnce = new WeakMap();
/**
 * The clauses of a source, each with the words it holds: its own, and the
 * subject that a clause without one ("and cost 48 million euros") or with a
 * pronoun ("It meets every month") takes from before it.
 */
function clausesIn(source) {
  const text = sourceText(source);
  const cached =
    source && typeof source === 'object' ? readOnce.get(source) : null;
  if (cached && cached.text === text) return cached.clauses;
  const clauses = [];
  let subject = [];
  let first = null;
  let previous = [];
  let unclear = false;
  const lines = readable(text)
    .split(/\n\s*\n|\n(?=\s*(?:[-*•#|]|\d+[.)]))/)
    .filter((line) => line.trim() && !line.includes('|'));
  let heading = [];
  for (const line of lines) {
    const title = /^\s*#{1,6}\s+(.*)/.exec(line);
    if (title) {
      heading = wordsOf(title[1]);
      subject = [];
    }
    for (const sentence of splitSentences(
      title ? line.replace(/^.*\n?/, '') : line,
    )) {
      if (/\?\s*$/.test(sentence)) continue;
      const parts = sentence.split(
        /;\s*|,\s*(?:and|but|while|whereas|though|although)\s+(?=\S+\s+\S+)/i,
      );
      for (const part of parts) {
        const own = wordsOf(part);
        // "Volunteers are welcome; ask Priya at the front desk."
        const after =
          part !== parts[0] &&
          /^\W*(?:ask|call|contact|email|e-mail|see|use|bring|write|talk|speak|go|book|visit|send|return|keep|store|wash)\s/i.test(
            part,
          );
        const bare =
          part !== parts[0] && /^\W*(?:\p{Ll}+(?:s|ed)|cost|cut)\s/u.test(part);
        const borrows = bare || BACK.test(part);
        // "Anna Weber chairs it.", "Store them below 25 °C."
        const object = /\s(?:it|them)\b/i.test(part);
        const before = [
          ...(borrows || object || after ? subject : []),
          ...(BACK.test(part) && /^\W*its?\b/i.test(part) ? first || [] : []),
          // "Adults take two capsules a day. Swallow them whole."
          ...(object || (borrows && unclear) ? previous : []),
        ];
        clauses.push({
          text: part,
          sentence,
          own: new Set(own),
          words: new Set([...own, ...before, ...heading]),
        });
        if (!borrows) {
          const from = part.search(/\s/) + 1;
          const verb = VERBS.exec(part.slice(from));
          unclear = !verb;
          previous = own;
          subject = verb
            ? wordsOf(part.slice(0, from + verb.index))
            : own.slice(0, OPENING);
          first = first || subject;
        }
      }
    }
  }
  if (source && typeof source === 'object') {
    readOnce.set(source, { text, clauses });
  }
  return clauses;
}

/** Whether a clause gives a number for the thing asked about: "a fee of 45". */
function amountOf(c, need) {
  if (!hasNumber(c.text)) return false;
  if (need.length > 1) return true;
  const said =
    /([\p{L}-]+)(?:\s+(?:of|is|are|was|were)|:)\s+(?:(?:up\s+to|about|around|only|just|at\s+most|at\s+least)\s+)?([$€£]?[\p{L}\d.,]+)/giu;
  return [...c.text.matchAll(said)].some(
    ([, noun, number]) =>
      form(noun.toLowerCase()) === need[0] && hasNumber(number),
  );
}

/** What "the price of the sauna" asks, as a question. */
const AS_QUESTION = [
  [
    /^(?:the\s+)?(?:price|cost|costs|fee|fees|charge)\s+(?:of|for)\s+(.*)$/i,
    'what $1 costs',
  ],
  [/^(?:the\s+)?length\s+of\s+(.*)$/i, 'how long $1 is'],
  [/^(?:the\s+)?duration\s+of\s+(.*)$/i, 'how long $1 lasts'],
  [/^(?:the\s+)?height\s+of\s+(.*)$/i, 'how high $1 is'],
  [/^(?:the\s+)?age\s+of\s+(.*)$/i, 'how old $1 is'],
  [/^(?:the\s+)?weight\s+of\s+(.*)$/i, 'how heavy $1 is'],
  [/^(?:the\s+)?(?:size|area)\s+of\s+(.*)$/i, 'how big $1 is'],
  [/^(?:the\s+)?number\s+of\s+(.*)$/i, 'how many $1'],
];

/** Whether a word of the question is there in the past only: "opened". */
const onlyPast = (asked, text) =>
  tokenize(asked).some(
    (t) =>
      /[^s]s$/.test(t) &&
      new RegExp(`\\b${t.slice(0, -1)}e?d\\b`, 'i').test(text) &&
      !new RegExp(`\\b${t}\\b`, 'i').test(text),
  );

/** A place in the clause that the question doesn't name. */
function placeIn(text, need) {
  for (const [, place] of text.matchAll(PLACE)) {
    if (NOT_PLACE.test(place)) continue;
    const words = wordsOf(place);
    if (words.length > 0 && !words.some((w) => need.includes(w))) return true;
  }
  return false;
}

/** Somebody who does it: before the verb, or after "by". */
function someoneIn(text, need, verb) {
  const isOther = (part) => wordsOf(part).some((w) => !need.includes(w));
  if (verb) {
    const tokens = [...text.matchAll(/[\p{L}\p{N}'’-]+/gu)];
    const at = tokens.find(
      ([t]) => form(t.toLowerCase().replace(/['’]s$/, '')) === verb,
    );
    if (!at) return false;
    const by = /\bby\s+(?!the\s+(?:hour|day|week|month|piece)\b)(.*)$/i.exec(
      text.slice(at.index),
    );
    if (by) return isOther(by[1]);
    // "…is cleaned", by nobody named
    if (
      /\b(?:is|are|was|were|be|been)\s+(?:\w+ly\s+)?$/i.test(
        text.slice(0, at.index),
      )
    ) {
      return false;
    }
    return (
      isOther(text.slice(0, at.index)) || /^\W*any(?:one|body)\b/i.test(text)
    );
  }
  return (text.match(NAMES) || []).some(
    (name) => !need.includes(form(name.toLowerCase())),
  );
}

/** "eight people", "seats eight": not "takes children aged 8 to 14". */
function counts(text, noun) {
  if (!hasNumber(text)) return false;
  const tokens = tokenize(text);
  const at = tokens.map((t) => form(t)).indexOf(noun);
  if (at < 0) return true;
  return (
    tokens.slice(Math.max(0, at - 3), at).some((t) => hasNumber(t)) ||
    /^(?:is|are|was|were)?$/.test(tokens[at + 1] || '') ||
    hasNumber(tokens[at + 1])
  );
}

/** The question's words, and the test of a clause that answers it; or null. */
function readQuestion(topic) {
  let text = topic
    .replace(/[.!?\s]+$/, '')
    .replace(/^(?:(?:us|me|you|anything\s+about|exactly|clear)\s+)+(?=\S)/i, '')
    .replace(
      /^(?:enough|sufficient|any)\s+(?:\w+\s+){0,2}?to\s+(?:say|tell|determine|know|answer)\s+/i,
      '',
    );
  for (const [pattern, asked] of AS_QUESTION) {
    if (pattern.test(text)) {
      text = text.replace(pattern, asked);
      break;
    }
  }
  const lead =
    /^(?:(?:in|on|at|from|for|to|by|until|since|within|after|before|up\s+to)\s+)?(who|whom|when|where|why|whether|if|what|which|how)\b\s*(.*)$/i.exec(
      text,
    );
  if (!lead) return null;
  const word = lead[1].toLowerCase();
  let rest = lead[2];
  const isBe = /\s(?:is|are|was|were)$/i.test(rest);
  const cut = (pattern) => {
    const found = pattern.exec(rest);
    if (found) rest = rest.slice(found[0].length);
    return found;
  };
  const all = (test, { min = 1, drop = [] } = {}) => {
    const asked = wordsOf(rest);
    const kept = asked.filter((w) => !drop.includes(w));
    // "how much the fee is" has no other word
    const need = kept.length > 0 ? kept : asked;
    return need.length >= min ? { need, test } : null;
  };

  if (word === 'who' || word === 'whom') {
    // "who the Basic policy is for"
    if (/\s(?:is|are|was|were)\s+(?:meant\s+)?for$/i.test(rest)) {
      return all((c) => /\b(?:for|at|to)\s+(?!\d)\p{L}/iu.test(c.text));
    }
    const [first] = wordsOf(rest);
    return all((c, need) => someoneIn(c.text, need, isBe ? null : first), {
      min: isBe ? 1 : 1,
    });
  }
  if (word === 'where') return all((c, need) => placeIn(c.text, need));
  if (word === 'why') return all((c) => WHY.test(c.sentence));
  if (word === 'whether' || word === 'if') return all(() => true, { min: 2 });
  if (word === 'when' || cut(/^(?:time|date|day|year|month|weekday)s?\b\s*/i)) {
    // "from 22:00 to 07:00", for when they start
    const turns =
      /\b(?:starts?|begins?|opens?|ends?|closes?|finish(?:es)?|stops?)$/i;
    if (turns.test(rest)) {
      const verb = form(turns.exec(rest)[0].toLowerCase());
      const span = all(
        (c) =>
          WHEN.test(c.text) &&
          !onlyPast(rest, c.text) &&
          (c.words.has(verb) ||
            /\b(?:from|between)\b.*\b(?:to|until|till|and)\b/i.test(c.text)),
        { drop: [verb] },
      );
      return span && rest.trim().includes(' ')
        ? span
        : all((c) => WHEN.test(c.text));
    }
    const past = /\b(?:did|was|were)\b|ed\b/i.test(rest);
    return all(
      (c) =>
        WHEN.test(c.text) &&
        (past ||
          !(YEAR_ONLY.test(c.text) || onlyPast(rest, c.text)) ||
          !onlyPast(rest, c.text)),
    );
  }
  if (word === 'how') {
    if (cut(/^often\b\s*/i)) return all((c) => OFTEN.test(c.text));
    if (cut(/^(?:long|soon|quickly)\b\s*/i)) {
      return all(
        (c) =>
          !(/\blasts?$/i.test(rest) && FROM_THEN.test(c.text)) &&
          (givesTime(c.text) || (isBe && givesSize('long', c.text))),
        { drop: ['last', 'take'].map(form) },
      );
    }
    const adjective = cut(/^(\p{L}+)\b\s*/iu);
    if (!adjective) return null;
    const kind = adjective[1].toLowerCase();
    if (kind === 'to') {
      const [first] = wordsOf(rest);
      return all((c, need) => {
        const [opens] = tokenize(c.text);
        return (
          (opens && !opens.endsWith('ing') && form(opens) === first) ||
          (/\b(?:must|should|can|may|is|are)\s+be\b|\b(?:is|are)\b/i.test(
            c.text,
          ) &&
            /\b(?:by|with|via|using|through|online|on\s+request)\b/i.test(
              c.text,
            ) &&
            need.length > 1)
        );
      });
    }
    if (kind === 'many') {
      return all((c, need) => counts(c.text, need[0]), { drop: [form('get')] });
    }
    if (kind === 'much') return costOr(rest, all);
    if (LIMIT_ASKED.test(text)) return all(amountOf);
    if (kind in HOW) {
      return all((c) => givesSize(kind, c.text));
    }
    // "how certificates are sent": "by post"
    if (/\b(?:is|are|was|were|be|been)\s+\p{L}+$/iu.test(rest)) {
      rest = lead[2];
      return all(
        (c, need) =>
          [
            ...c.text.matchAll(
              /\b(?:by|with|via|using|through|online|in)\s+(?:the\s+|an?\s+)?(\p{L}+)/giu,
            ),
          ].some(
            ([whole, means]) =>
              !need.includes(form(means.toLowerCase())) &&
              (!/^in\b/i.test(whole) ||
                /\bin\s+(?:writing|person|cash|advance)\b/i.test(whole)),
          ),
        { min: 2 },
      );
    }
    return null;
  }
  // "which policy includes glass", for "included in Comfort only"
  if (word === 'which') {
    cut(/^(?:polic(?:y|ies)|plans?|tariffs?|packages?)\s+(?=\p{L}+\s+\p{L})/iu);
  }
  // "which firm cleans the stairwell", for "cleaned by a firm"
  const kindOfThing = /^([\p{L}-]+)\s/u.exec(rest);
  // "what to do if you miss a dose"
  const then = cut(/^to\s+do\s+(?:if|when|in\s+case\s+of)\s+/i);
  if (then) return all((c) => /^\W*(?:if|when|in\s+case)\b/i.test(c.sentence));
  if (COSTS.test(rest)) return costOr(rest, all);
  if (/^to\b/i.test(rest)) return null;
  if (isBe) {
    const named = rest.replace(/^(?:the|an?)\s+|\s+\S+$/gi, '');
    if (!named) return null;
    const escaped = named.replace(/[^\p{L}\p{N}\s-]/gu, '.');
    const either = new RegExp(
      `\\b${escaped}\\s*${BE}|\\b${BE}\\s+(?:the\\s+)?${escaped}\\b`,
      'i',
    );
    return all(
      (c, need) =>
        either.test(c.text) ||
        // "Output at Brix fell to 3,900 tonnes"
        (need.length > 1 &&
          /\b(?:fell|rose|grew|dropped|came|amounts?|amounted|climbed|increased|decreased)\s+(?:\p{L}+\s+)?to\s+[$€£]?\d/iu.test(
            c.text,
          )),
    );
  }
  // "what the reading group is reading"
  const tokens = tokenize(rest)
    .filter((t) => !STOPWORDS.has(t))
    .map(form);
  if (new Set(tokens).size < tokens.length) return null;
  const some =
    kindOfThing &&
    new RegExp(`\\ban?\\s+(?:\\w+\\s+)?${kindOfThing[1]}\\b`, 'i');
  return all(
    (c, need) =>
      !(some && some.test(c.text)) && [...c.own].some((w) => !need.includes(w)),
    { min: 2 },
  );
}

/**
 * "A canoe costs 9 euros", and "14 for a pedal boat" after "9 euros for a
 * canoe". Not "the policy pays up to 500 euros", for what it costs.
 */
function givesPrice({ text, sentence }, asked) {
  if (!MONEY.test(text) && !(hasNumber(text) && MONEY.test(sentence))) {
    return false;
  }
  const said = (part) =>
    /\bcosts?\b/i.test(asked)
      ? part.replace(
          /\b(?:pays?|paid)\s+(?:out\s+)?(?:up\s+to|at\s+most)\b/gi,
          ' ',
        )
      : part;
  return (
    COSTS.test(said(text)) ||
    // Not "Entry is free on Sundays"
    /\bfree\b(?!\s+(?:on|for|if|until|when|from|to)\b)/i.test(text) ||
    (/\d[^;,]*\s+for\s/i.test(text) && COSTS.test(said(sentence))) ||
    /[:;,]\s*[$€£]?\d+(?:[.,]\d+)?\s*(?:\p{L}+\s+)?for\s+an?\s/iu.test(text)
  );
}

/** Whether a text says for how long: not "by the hour", "9 euros an hour". */
function givesTime(text) {
  const said =
    /(?<![\p{L}\d])(?:([\p{L}\d.,-]+)\s+)?([\p{L}\d.,-]+)\s+(?:seconds?|minutes?|hours?|days?|nights?|weeks?|months?|quarters?|years?|weekends?)\b/giu;
  const counts = (word) =>
    word !== undefined &&
    (hasNumber(word) || /^(?:half|first|several|few|couple)$/i.test(word));
  return (
    [...text.matchAll(said)].some(
      ([, first, second]) =>
        counts(second) ||
        (counts(first) && !/^(?:an?|per|the|each|every)$/i.test(second)),
    ) ||
    /\b(?:takes?|took|for|lasts?|lasted|within|in|after)\s+(?:about\s+)?(?:half\s+)?an?\s+(?:minute|hour|day|night|week|month|year)\b/i.test(
      text,
    )
  );
}

/** "how much a locker costs", "what coaches pay", "how much feed they eat" */
function costOr(rest, all) {
  if (!COSTS.test(rest)) return all((c) => hasNumber(c.text), { min: 2 });
  // "how much the fee is"
  if (/^(?:the\s+)?[\p{L}-]+\s+(?:is|are|was)$/iu.test(rest)) {
    return all(amountOf);
  }
  const read = all((c) => givesPrice(c, rest), {
    drop: ['cost', 'price', 'pay', 'paid', 'charge', 'fee'].map(form),
  });
  // "It took three years to build and cost 48 million euros."
  return read && { ...read, says: true };
}

/**
 * The clause of the sources that answers an indirect question, or null.
 * @param {string} topic - "who leads the lung unit", "the price of a locker"
 * @param {Array<string|Object>} sources
 * @returns {string|null}
 */
function answeredBy(topic, sources) {
  const question = readQuestion(topic);
  if (!question) return null;
  const { need, test, says } = question;
  for (const source of sources) {
    for (const clause of clausesIn(source)) {
      if (
        need.every((w) => clause.words.has(w)) &&
        (says ||
          need.some((w) => clause.own.has(w)) ||
          BACK.test(clause.text)) &&
        test(clause, need)
      ) {
        return clause.sentence;
      }
    }
  }
  return null;
}

/**
 * Whether a text gives the size that "how high" or "how old" asks for. True
 * for a question on something else.
 */
function givesAskedSize(topic, text) {
  const how = /\bhow\s+(\p{L}+)/iu.exec(topic);
  const kind = how && how[1].toLowerCase();
  return (
    !kind ||
    kind === 'long' ||
    !(kind in HOW) ||
    (LIMIT_ASKED.test(topic) ? hasNumber(text) : givesSize(kind, text))
  );
}

module.exports = {
  answeredBy,
  onlyPast,
  FROM_THEN,
  givesAskedSize,
  clausesIn,
  wordsOf,
  form,
  loose,
};

'use strict';

/**
 * Sentences that say the sources lack something, by their parts rather than
 * by fixed phrases: who lacks it (the sources, "I", nobody), and how that is
 * said ("never mentions", "is silent on", "could find no", "falls outside").
 * A sentence that only contains "not" ("Guests are not allowed") names
 * neither the sources nor a search, so it doesn't match.
 */

const NOUN =
  '(?:contexts?|documents?|documentation|docs|sources?|passages?|texts?|information|materials?|handbook|leaflet|brochure|website|manual|polic(?:y|ies)|guides?|guidelines?|rules|rulebook|regulations?|schedule|catalogue|catalog|sections?|records?|data|knowledge\\s+base|excerpts?|extracts?|snippets?|files?|articles?|pages?|search\\s+results|results|faqs?|tables?|lists?|overview|contract|agreement|terms|conditions|reports?|notes?|book|booklet|(?:data)?sheets?|timetable|brochures|menu|letter|memo|lease|post|blog|newsletter|notice|itinerary|info|emails?|minutes|transcript|invoice|recipe|label|leaflets|study|paper|statute|law|ordinance|bylaws|charter|specs?|specifications?|profile|listing|advert|description|summary|chapter|appendix|paragraphs?|programme|program|agenda|calendar|register|instructions|entry)';
// "the fee schedule", "your documents", "the documents I have"
const SOURCE = `(?:(?:(?:the|these|those|this|that|your|our|any\\s+of\\s+the|either|both|neither|all|provided|given|available|supplied|retrieved)\\s+)+(?:[\\w-]+\\s+){0,3}?)?${NOUN}(?:\\s+(?:here|provided|given|supplied|available|above|(?:that\\s+)?(?:i\\s+(?:have|was\\s+given|can\\s+see|received)|you\\s+(?:gave|shared|provided|sent)(?:\\s+me)?)))?`;
const NOT_DO =
  "(?:(?:does|do|did)(?:n['’]t|\\s+not)|can['’]t|won['’]t|(?:could|would)n['’]t|(?:can|could|would|will)\\s*not)";
const BE_NOT = `(?:(?:is|are|was|were)(?:n['’]t|\\s+not|\\s+never)|['’](?:s|re)\\s+not)`;
const HEDGE =
  '(?:(?:(?:seem|appear)s?\\s+to|actually|really|even|ever|directly|explicitly|specifically|clearly|currently|\\w+ly|also|yet|have|be|been)\\s+){0,3}';
const TELL =
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give(?!\\s+(?:you|them|staff|customers|employees)\\b)|tell|indicate|answer|have|hold|refer|touch|deal|go\\s+into|get\\s+into|bring\\s+up|raise|set\\s+out|spell\\s+out|make\\s+(?:it\\s+)?(?:clear|any)|clarify|define|elaborate|speak(?=\\s+(?:about|of|to)\\b)|show|offer|name|note|reveal|talk)';
const TELLS =
  '(?:says?|states?|mentions?|specif(?:y|ies)|contains?|covers?|includes?|provides?|address(?:es)?|describes?|explains?|discuss(?:es)?|lists?|gives?|tells?|indicates?|answers?|has|have|had|holds?|refers?|touch(?:es)?|deals?|clarif(?:y|ies)|defines?|shows?|offers?|names?|notes?|makes?|speaks?(?=\\s+(?:about|of|to)\\b)|talks?|brings?\\s+up|raises?|(?:goes|gets)\\s+into)';
const TOLD =
  '(?:mentioned|covered|specified|stated|included|addressed|described|found|available|provided|discussed|listed|answered|explained|given|defined|clarified|documented|indicated|dealt\\s+with|referred\\s+to|touched\\s+on|set\\s+out|spelled\\s+out|noted|named|shown|part)';
const INFO =
  '(?:(?:more|further|specific|explicit|direct|clear|relevant|additional|particular|other|enough|sufficient)\\s+)*(?:information|details?|mention|references?|guidance|indication|data|word|answer|sections?|provisions?|rules?|statement|explanation|figures?)\\b' +
  // Not "no information desk", "no details left to settle"
  `(?=\\s*(?:[.,;:!?)–—]|$)|\\s+(?:about|on|regarding|concerning|as\\s+to|for|to|of|that|whether|if|how|what|when|where|who|why|which|here|there|anywhere|at\\s+all|available|provided|given|found|relat\\w+|(?:is|are|was|were|can|could|exists?|appears?)|and|or|but|(?:in|from|within|among|under|by)\\s+(?:${SOURCE}|this|these|it|them|here|any|what))\\b)`;
// "says nothing about pets", not "says nothing can be refunded"
const NOTHING_ON =
  'nothing(?=\\s*(?:[.,;:!?)–—]|$)|\\s+(?:about|on|regarding|concerning|of|to|as\\s+to|here|there|at\\s+all|else|more|specific|further|relevant|explicit|either|in|from|that\\s+(?:would|answers?|says?|tells?|mentions?|covers?|addresses|relates?|suggests?|helps?|indicates?))\\b)';
const NO_ONE = '(?!\\s+(?:no\\b|nobody|none|nothing))';
const CANNOT =
  "(?:can['’]t|couldn['’]t|(?:can|could)\\s*not|(?:am|was|['’]m)\\s+(?:unable|not\\s+able)\\s+to|wasn['’]t\\s+able\\s+to|(?:did|do)(?:n['’]t|\\s+not)|failed\\s+to|have(?:n['’]t|\\s+not)(?:\\s+been\\s+able\\s+to)?)";
const SEEK =
  '(?:find|found|see|seen|locate|located|determine|tell|say|answer|confirm|work\\s+out|establish|know|verify)';

const pattern = (body) => new RegExp(body, 'i');

// Compiling all of these takes about 100 ms, so each comes with the words it
// can't do without: a pattern is compiled once a sentence has them.
const NOT = /n['’]t|not/i;
const NOT_OR_NEVER = /n['’]t|not|never/i;
const I_WE = /\b(?:i|we)\b/i;
const NOUNS = pattern(`\\b${NOUN}\\b`);
const gap = (body, ...needs) => {
  const whole = pattern(body);
  return (text) => needs.every((need) => need.test(text)) && whole.test(text);
};

const GAPS = [
  // The sources don't say
  gap(`\\b${SOURCE}\\s+${NOT_DO}\\s+${HEDGE}${TELL}\\b`, NOT, NOUNS),
  gap(
    `\\b${SOURCE}\\s+(?:never|nowhere)\\s+(?:\\w+ly\\s+)?${TELLS}\\b`,
    /never|nowhere/i,
    NOUNS,
  ),
  gap(
    `\\b${SOURCE}\\s+(?:simply\\s+|completely\\s+|also\\s+)?(?:lacks?${NO_ONE}|omits?${NO_ONE}|leaves?\\s+(?:out${NO_ONE}|open|unanswered)|leaves?\\s+(?!(?:no|nobody|nothing)\\b)(?:[\\w'’-]+\\s+){1,6}?(?:out|unmentioned|unanswered|unaddressed)(?=\\s*(?:[.,;:!?]|$))|(?:skips?|overlooks?)${NO_ONE}|fails?\\s+to\\s+${TELL}|neglects?\\s+to\\s+${TELL})\\b`,
    /lack|omit|lea[vf]|skip|overlook|fail|neglect/i,
    NOUNS,
  ),
  gap(
    `\\b${SOURCE}\\s+(?:is|are|remains?|stays?)\\s+(?:\\w+ly\\s+)?(?:silent|quiet(?=\\s+(?:about|on)\\b)|unclear|vague)\\b`,
    /silent|quiet|unclear|vague/i,
    NOUNS,
  ),
  gap(
    `\\b${SOURCE}\\s+(?:\\w+ly\\s+)?${TELLS}\\s+(?:${NOTHING_ON}|no\\s+${INFO}|(?:little|insufficient)\\s+${INFO})`,
    /nothing|\bno\b|little|insufficient/i,
    NOUNS,
  ),
  // Nothing, none, neither, nowhere
  gap(
    `^\\W*nowhere\\s+(?:do|does|did)\\s+${SOURCE}\\s+${HEDGE}${TELL}\\b`,
    /nowhere/i,
    NOUNS,
  ),
  gap(
    `\\b(?:do|does|did)(?:n['’]t|\\s+not)\\s+(?:appear|feature|figure|come\\s+up)\\s+(?:anywhere\\s+)?in\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
    NOT,
    NOUNS,
  ),
  gap(
    `^\\W*(?:nothing|none|nowhere|neither)\\s+(?:of|in)\\s+${SOURCE}\\s+(?:${TELLS}|(?:is|are|do|does)\\b)`,
    /nothing|none|nowhere|neither/i,
    NOUNS,
  ),
  gap(
    `^\\W*(?:neither|none|no)\\s+(?:of\\s+)?(?:the\\s+|these\\s+)?(?:\\w+\\s+)?${NOUN}\\s+${TELLS}\\b`,
    /neither|none|\bno\b/i,
    NOUNS,
  ),
  gap(
    `^\\W*nothing\\s+(?:is|was)\\s+${TOLD.replace('part', 'said')}\\b(?=\\s*(?:[.,;:!?]|$)|\\s+(?:about|on|regarding|concerning|here|there|anywhere|of|as\\s+to|(?:in|by|from)\\s+(?:any\\s+of\\s+)?${SOURCE})\\b)`,
    /nothing/i,
  ),
  // There is no information; no mention is made
  gap(
    `\\bthere\\s*(?:is|are|was|were|['’]s)\\s+(?:currently\\s+|simply\\s+)?(?:nothing\\s+(?:here\\s+)?(?:in|about|on|regarding|concerning)\\b|(?:no|not\\s+any|not\\s+enough|insufficient)\\s+${INFO})`,
    /\bthere/i,
    /nothing|\bno\b|\bnot\b|insufficient/i,
  ),
  gap(
    `\\bthere\\s+(?:(?:is|are|was|were)(?:n['’]t|\\s+not)|(?:does|do)(?:n['’]t|\\s+not)\\s+(?:seem|appear)\\s+to\\s+be)\\s+(?:any(?:thing)?|enough|sufficient)\\s*(?:${INFO}|(?:in|about|on|regarding)\\b)`,
    /\bthere\s/i,
    NOT,
  ),
  gap(
    `^\\W*(?:(?:unfortunately|sorry|however),?\\s+)?no\\s+${INFO}.*\\b(?:exists?|appears?|(?:is|are|was|were|could\\s+be|can\\s+be)\\s+(?:\\w+ly\\s+)?(?:made|present|here|${TOLD}))\\b`,
    /^\W*(?:(?:unfortunately|sorry|however),?\s+)?no\s/i,
  ),
  // "No limit for theft is given in the documents."
  gap(
    `^\\W*(?:(?:unfortunately|sorry|however),?\\s+)?no\\s+[^,.;:]{1,80}?\\s+(?:is|are|was|were)\\s+(?:\\w+ly\\s+)?(?:mentioned|specified|stated|given|listed|provided|found|described|discussed|addressed|documented|indicated)\\s+(?:anywhere\\s+)?in\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
    /^\W*(?:(?:unfortunately|sorry|however),?\s+)?no\s/i,
    NOUNS,
  ),
  // I couldn't find, I have no information, you won't find
  gap(
    `\\b(?:i|we)\\s*${CANNOT}\\s+${HEDGE}${SEEK}\\b`,
    I_WE,
    /n['’]t|not|unable|failed/i,
  ),
  gap(
    `\\b(?:i|we)\\s+(?:\\w+ly\\s+)?(?:have|had|found|find|see|saw|can\\s+(?:find|see))\\s+(?:${NOTHING_ON}|no\\s+${INFO})`,
    I_WE,
    /nothing|\bno\b/i,
  ),
  gap(
    `\\b(?:i|we)\\s+(?:do|did)(?:n['’]t|\\s+not)\\s+(?:\\w+ly\\s+)?have\\s+(?:any\\s+|enough\\s+|sufficient\\s+|the\\s+)?${INFO}`,
    I_WE,
    NOT,
  ),
  gap(
    `\\bi(?:['’]m|\\s+am)\\s+not\\s+(?:seeing|finding)\\s+any(?:thing)?\\b`,
    /\bi(?:['’]m|\s+am)\s+not\b/i,
  ),
  gap(
    `\\bnot\\s+something\\s+(?:i|we)\\s+can\\s+${SEEK}\\b`,
    /not\s+something/i,
  ),
  gap(
    `\\banswer(?:\\s+to\\s+(?:this|that|your\\s+question))?\\s+${BE_NOT}\\s+(?:to\\s+be\\s+found\\s+)?in\\s+${SOURCE}\\b`,
    /\banswer/i,
    NOT,
    NOUNS,
  ),
  gap(
    `^\\W*none\\s+of\\s+(?:this|that|it)\\s+is\\s+(?:\\w+ly\\s+)?${TOLD}\\b[^.;:]{0,20}\\bin\\s+${SOURCE}\\b`,
    /^\W*none\s/i,
    NOUNS,
  ),
  gap(
    `\\byou\\s+(?:won['’]t|will\\s+not|can['’]t|cannot)\\s+find\\b.*\\b${NOUN}\\b`,
    /\byou\s.*\bfind\b/i,
    NOUNS,
  ),
  // Absent from, outside the scope of, not something the sources cover
  gap(
    `\\b(?:is|are|was|were|seems?|appears?)\\s+(?:to\\s+be\\s+)?(?:\\w+ly\\s+)?(?:absent|missing|omitted|left\\s+out)\\s+(?:from|in|of)\\s+${SOURCE}\\b`,
    /absent|missing|omitted|left/i,
    NOUNS,
  ),
  gap(
    `\\b(?:falls?|is|are|lies?|goes)\\s+(?:outside|beyond|out\\s+of)\\s+(?:of\\s+)?(?:the\\s+scope\\s+of\\s+|what\\s+)?${SOURCE}\\b`,
    /outside|beyond|\bout\s/i,
    NOUNS,
  ),
  gap(
    `\\b${BE_NOT}\\s+(?:something|a\\s+(?:topic|subject|thing))\\s+(?:that\\s+)?${SOURCE}\\s+${TELLS}\\b`,
    /something|topic|subject|thing/i,
    NOT_OR_NEVER,
    NOUNS,
  ),
  // Not "theft isn't covered by the Basic policy", which is a rule
  gap(
    `\\b${BE_NOT}\\s+${HEDGE}${TOLD}\\b(?![^.;:]*\\b(?:by|under)\\s[^.;:]*\\b(?:policy|plan|contract|tariff|package|agreement)\\b)[^.;:]{0,30}?\\b(?:in|by|of|from)\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
    NOT_OR_NEVER,
    NOUNS,
  ),
  // It's unclear whether, it isn't stated how, it's impossible to tell
  gap(
    `\\b(?:it|this|that)\\s*(?:is|was|['’]s|remains?)\\s+(?:\\w+ly\\s+)?(?:unclear|unknown|unstated|unspecified|uncertain|impossible\\s+to\\s+${SEEK})\\b`,
    /\b(?:un|impossible)/i,
  ),
  gap(
    `^\\W*[^:.;]{1,60}:\\s+not\\s+(?:\\w+ly\\s+)?${TOLD}\\b[^.;:]{0,20}\\b(?:in|by)\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
    /:\s+not\s/i,
    NOUNS,
  ),
  gap(
    `\\b(?:it|this|that)\\s*${BE_NOT}\\s+(?:\\w+ly\\s+)?(?:clear|known|possible\\s+to\\s+${SEEK}|(?:mentioned|specified|stated|addressed|described|explained|said|discussed|clarified|documented|indicated)(?!\\s+(?:on|at|to|in|by)\\s+(?!(?:any\\s+of\\s+)?${SOURCE}\\b))|${TOLD}\\s+(?:here|how|what|whether|if|who|when|where|why|which))\\b`,
    /\b(?:it|this|that)/i,
    NOT_OR_NEVER,
  ),
  gap(
    `^\\W*(?:information|details?|guidance|rules?)\\s+(?:about|on|regarding|concerning|for)\\b.{1,80}?\\s(?:${BE_NOT}|(?:is|are)\\s+un)\\s*(?:\\w+ly\\s+)?(?:${TOLD}|available)\\b`,
    /^\W*(?:information|details?|guidance|rules?)\s/i,
  ),
];

// What can be a thing in the world as well as one of the sources: "The menu
// leaves out pork", "The policy doesn't cover flooding"
const THING =
  '(?:polic(?:y|ies)|menu|list|table|card|contract|agreement|report|recipe|label|lease|notice|newsletter|letter|invoice|schedule|programme|program|study|law|charter|profile|book|register|calendar|plan)s?';
const MAYBE_CLAIMS = [
  `\\b${THING}\\s+(?:${NOT_DO}\\s+(?:cover|include|provide|offer|give|show|have|contain|list|deal)|(?:leaves?|omits?|lacks?|skips?|excludes?))\\b`,
  `^\\W*(?:it|this|that)\\s*(?:is|was|['’]s|remains?|${BE_NOT})\\s+(?:\\w+ly\\s+)?(?:un)?(?:clear|known|stated|certain|specified|possible)\\b`,
  '^\\W*(?:no\\s+mention\\s+is\\s+made|nothing\\s+is)\\b',
].map(pattern);
const NAMES_SOURCE = pattern(
  `\\b(?:in|from|by|within|on)\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
);

/**
 * Whether a sentence that says something is missing can as well be a claim
 * about the world: "It is not known when the hotel will reopen."
 * @param {string} sentence
 * @returns {boolean}
 */
function maybeClaim(sentence) {
  const text = String(sentence || '').replace(/\s+/g, ' ');
  return (
    MAYBE_CLAIMS.some((claim) => claim.test(text)) && !NAMES_SOURCE.test(text)
  );
}

/**
 * Whether a sentence says that the sources lack something.
 * @param {string} sentence
 * @returns {boolean}
 */
function saysGap(sentence) {
  const text = String(sentence || '').replace(/\s+/g, ' ');
  // Long run-ons are claims with an aside, and slow to match
  return text.length <= 600 && GAPS.some((says) => says(text));
}

// Words of the frame, not of what is missing
const FRAME = new Set(
  (
    'contain cover include provide address describe explain discuss list give ' +
    'indicate refer touch deal clarify clear unclear define show offer name note ' +
    'mention state specify say tell answer hold lack omit leave open out fail ' +
    'silent never nowhere nothing none neither mentioned covered specified stated ' +
    'included addressed described found available provided discussed listed ' +
    'answered explained given defined absent missing omitted outside beyond scope ' +
    'fall seem appear able unable enough sufficient impossible possible determine ' +
    'confirm reference guidance indication make made look looked something else ' +
    'afraid sorry unfortunately cannot could locate see unknown remain exist data ' +
    'bring raise get go into up section provision entry current context document documentation doc source ' +
    'passage text material excerpt extract snippet page result information detail'
  ).split(' '),
);

module.exports = {
  saysGap,
  maybeClaim,
  FRAME,
  SOURCE,
  NOUN,
  NOT_DO,
  BE_NOT,
  TELLS,
  TOLD,
  SEEK,
};

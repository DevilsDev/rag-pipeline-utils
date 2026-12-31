'use strict';

/**
 * Sentences that say the sources lack something, by their parts rather than
 * by fixed phrases: who lacks it (the sources, "I", nobody), and how that is
 * said ("never mentions", "is silent on", "could find no", "falls outside").
 * A sentence that only contains "not" ("Guests are not allowed") names
 * neither the sources nor a search, so it doesn't match.
 */

const NOUN =
  '(?:contexts?|documents?|documentation|docs|sources?|passages?|texts?|information|materials?|handbook|leaflet|brochure|website|manual|polic(?:y|ies)|guides?|guidelines?|rules|rulebook|regulations?|schedule|catalogue|catalog|sections?|records?|data|knowledge\\s+base|excerpts?|extracts?|snippets?|files?|articles?|pages?|search\\s+results|results|faqs?|tables?|lists?|overview|contract|agreement|terms|conditions|reports?|notes?|book|booklet|(?:data)?sheets?|timetable|brochures|menu|letter|memo|emails?|minutes|transcript|invoice|recipe|label|leaflets|study|paper|statute|law|ordinance|bylaws|charter|specs?|specifications?|profile|listing|advert|description|summary|chapter|appendix|paragraphs?|programme|program|agenda|calendar|register|instructions|entry)';
// "the fee schedule", "your documents", "the documents I have"
const SOURCE = `(?:(?:(?:the|these|those|this|that|your|our|any\\s+of\\s+the|either|both|neither|all|provided|given|available|supplied|retrieved)\\s+)+(?:[\\w-]+\\s+){0,3}?)?${NOUN}(?:\\s+(?:here|provided|given|supplied|available|above|(?:that\\s+)?(?:i\\s+(?:have|was\\s+given|can\\s+see|received)|you\\s+(?:gave|shared|provided|sent)(?:\\s+me)?)))?`;
const NOT_DO =
  "(?:(?:does|do|did)(?:n['’]t|\\s+not)|can['’]t|won['’]t|(?:could|would)n['’]t|(?:can|could|would|will)\\s*not)";
const BE_NOT = `(?:(?:is|are|was|were)(?:n['’]t|\\s+not|\\s+never)|['’](?:s|re)\\s+not)`;
const HEDGE =
  '(?:(?:(?:seem|appear)s?\\s+to|actually|really|even|ever|directly|explicitly|specifically|clearly|currently|\\w+ly|also|yet|have|be|been)\\s+){0,3}';
const TELL =
  '(?:say|state|mention|specify|contain|cover|include|provide|address|describe|explain|discuss|list|give(?!\\s+(?:you|them|staff|customers|employees)\\b)|tell|indicate|answer|have|hold|refer|touch|deal|go\\s+into|set\\s+out|spell\\s+out|make\\s+(?:it\\s+)?(?:clear|any)|clarify|define|elaborate|speak|show|offer|name|note|reveal|talk)';
const TELLS =
  '(?:says?|states?|mentions?|specif(?:y|ies)|contains?|covers?|includes?|provides?|address(?:es)?|describes?|explains?|discuss(?:es)?|lists?|gives?|tells?|indicates?|answers?|has|have|had|holds?|refers?|touch(?:es)?|deals?|clarif(?:y|ies)|defines?|shows?|offers?|names?|notes?|makes?|speaks?|talks?)';
const TOLD =
  '(?:mentioned|covered|specified|stated|included|addressed|described|found|available|provided|discussed|listed|answered|explained|given|defined|clarified|documented|indicated|dealt\\s+with|referred\\s+to|touched\\s+on|set\\s+out|spelled\\s+out|noted|named|shown|part)';
const INFO =
  '(?:(?:more|further|specific|explicit|direct|clear|relevant|additional|particular|other|enough|sufficient)\\s+)*(?:information|details?|mention|references?|guidance|indication|data|word|answer|sections?|provisions?|rules?|statement|explanation|figures?)\\b';
const CANNOT =
  "(?:can['’]t|couldn['’]t|(?:can|could)\\s*not|(?:am|was|['’]m)\\s+(?:unable|not\\s+able)\\s+to|wasn['’]t\\s+able\\s+to|(?:did|do)(?:n['’]t|\\s+not)|failed\\s+to|have(?:n['’]t|\\s+not)(?:\\s+been\\s+able\\s+to)?)";
const SEEK =
  '(?:find|found|see|seen|locate|located|determine|tell|say|answer|confirm|work\\s+out|establish|know|verify)';

const pattern = (body) => new RegExp(body, 'i');

const GAPS = [
  // The sources don't say
  `\\b${SOURCE}\\s+${NOT_DO}\\s+${HEDGE}${TELL}\\b`,
  `\\b${SOURCE}\\s+(?:never|nowhere)\\s+(?:\\w+ly\\s+)?${TELLS}\\b`,
  `\\b${SOURCE}\\s+(?:simply\\s+|completely\\s+|also\\s+)?(?:lacks?|omits?|leaves?\\s+(?:out|open|unanswered)|skips?|fails?\\s+to\\s+${TELL}|neglects?\\s+to\\s+${TELL})\\b`,
  `\\b${SOURCE}\\s+(?:is|are|remains?|stays?)\\s+(?:\\w+ly\\s+)?(?:silent|unclear|vague)\\b`,
  `\\b${SOURCE}\\s+(?:\\w+ly\\s+)?${TELLS}\\s+(?:nothing\\b|no\\s+${INFO}|(?:little|insufficient)\\s+${INFO})`,
  // Nothing, none, neither, nowhere
  `^\\W*(?:nothing|none|nowhere|neither)\\s+(?:of|in)\\s+${SOURCE}\\s+(?:${TELLS}|(?:is|are|do|does)\\b)`,
  `^\\W*(?:neither|none|no)\\s+(?:of\\s+)?(?:the\\s+|these\\s+)?(?:\\w+\\s+)?${NOUN}\\s+${TELLS}\\b`,
  `^\\W*nothing\\s+(?:is|was)\\s+${TOLD.replace('part', 'said')}\\b`,
  // There is no information; no mention is made
  `\\bthere\\s*(?:is|are|was|were|['’]s)\\s+(?:currently\\s+|simply\\s+)?(?:nothing\\s+(?:here\\s+)?(?:in|about|on|regarding|concerning)\\b|(?:no|not\\s+any|not\\s+enough|insufficient)\\s+${INFO})`,
  `\\bthere\\s+(?:(?:is|are|was|were)(?:n['’]t|\\s+not)|(?:does|do)(?:n['’]t|\\s+not)\\s+(?:seem|appear)\\s+to\\s+be)\\s+(?:any(?:thing)?|enough|sufficient)\\s*(?:${INFO}|(?:in|about|on|regarding)\\b)`,
  `^\\W*(?:(?:unfortunately|sorry|however),?\\s+)?no\\s+${INFO}.*\\b(?:exists?|appears?|(?:is|are|was|were|could\\s+be|can\\s+be)\\s+(?:\\w+ly\\s+)?(?:made|present|here|${TOLD}))\\b`,
  // I couldn't find, I have no information, you won't find
  `\\b(?:i|we)\\s*${CANNOT}\\s+${HEDGE}${SEEK}\\b`,
  `\\b(?:i|we)\\s+(?:\\w+ly\\s+)?(?:have|had|found|find|see|saw|can\\s+(?:find|see))\\s+(?:nothing\\b|no\\s+${INFO})`,
  `\\b(?:i|we)\\s+(?:do|did)(?:n['’]t|\\s+not)\\s+(?:\\w+ly\\s+)?have\\s+(?:any\\s+|enough\\s+|sufficient\\s+|the\\s+)?${INFO}`,
  `\\bi(?:['’]m|\\s+am)\\s+not\\s+(?:seeing|finding)\\s+any(?:thing)?\\b`,
  `\\bnot\\s+something\\s+(?:i|we)\\s+can\\s+${SEEK}\\b`,
  `\\banswer(?:\\s+to\\s+(?:this|that|your\\s+question))?\\s+${BE_NOT}\\s+(?:to\\s+be\\s+found\\s+)?in\\s+${SOURCE}\\b`,
  `^\\W*none\\s+of\\s+(?:this|that|it)\\s+is\\s+(?:\\w+ly\\s+)?${TOLD}\\b[^.;:]{0,20}\\bin\\s+${SOURCE}\\b`,
  `\\byou\\s+(?:won['’]t|will\\s+not|can['’]t|cannot)\\s+find\\b.*\\b${NOUN}\\b`,
  // Absent from, outside the scope of, not something the sources cover
  `\\b(?:is|are|was|were|seems?|appears?)\\s+(?:to\\s+be\\s+)?(?:\\w+ly\\s+)?(?:absent|missing|omitted|left\\s+out)\\s+(?:from|in|of)\\s+${SOURCE}\\b`,
  `\\b(?:falls?|is|are|lies?|goes)\\s+(?:outside|beyond|out\\s+of)\\s+(?:of\\s+)?(?:the\\s+scope\\s+of\\s+|what\\s+)?${SOURCE}\\b`,
  `\\b${BE_NOT}\\s+(?:something|a\\s+(?:topic|subject|thing))\\s+(?:that\\s+)?${SOURCE}\\s+${TELLS}\\b`,
  // Not "theft isn't covered by the Basic policy", which is a rule
  `\\b${BE_NOT}\\s+${HEDGE}${TOLD}\\b(?![^.;:]*\\b(?:by|under)\\s[^.;:]*\\b(?:policy|plan|contract|tariff|package|agreement)\\b)[^.;:]{0,30}?\\b(?:in|by|of|from)\\s+(?:any\\s+of\\s+)?${SOURCE}\\b`,
  // It's unclear whether, it isn't stated how, it's impossible to tell
  `\\b(?:it|this|that)\\s*(?:is|was|['’]s|remains?)\\s+(?:\\w+ly\\s+)?(?:unclear|unknown|unstated|unspecified|uncertain|impossible\\s+to\\s+${SEEK})\\b`,
  `\\b(?:it|this|that)\\s*${BE_NOT}\\s+(?:\\w+ly\\s+)?(?:clear|known|possible\\s+to\\s+${SEEK}|(?:mentioned|specified|stated|addressed|described|explained|said|discussed|clarified|documented|indicated)|${TOLD}\\s+(?:here|how|what|whether|if|who|when|where|why|which))\\b`,
  `^\\W*(?:information|details?|guidance|rules?)\\s+(?:about|on|regarding|concerning|for)\\b.{1,80}?\\s(?:${BE_NOT}|(?:is|are)\\s+un)\\s*(?:\\w+ly\\s+)?(?:${TOLD}|available)\\b`,
].map(pattern);

/**
 * Whether a sentence says that the sources lack something.
 * @param {string} sentence
 * @returns {boolean}
 */
function saysGap(sentence) {
  const text = String(sentence || '').replace(/\s+/g, ' ');
  // Long run-ons are claims with an aside, and slow to match
  return text.length <= 600 && GAPS.some((gap) => gap.test(text));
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
    'section provision entry current context document documentation doc source ' +
    'passage text material excerpt extract snippet page result information detail'
  ).split(' '),
);

module.exports = {
  saysGap,
  FRAME,
  SOURCE,
  NOUN,
  NOT_DO,
  BE_NOT,
  TELLS,
  TOLD,
  SEEK,
};

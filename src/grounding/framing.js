"use strict";

/**
 * Framing and advice: sentences in an answer that make no claim about the
 * sources. A lead-in ("A few related points:"), a bare verdict that the
 * next sentences explain ("Yes, with some conditions.") and a referral
 * ("I'd suggest checking with your manager or HR.") say nothing a source
 * could support, so with `allowFraming` they are not counted as
 * hallucinations. Kept narrow on purpose: a sentence with a number, or a
 * verdict that carries a claim ("No, guests are not allowed."), never
 * matches.
 */

// Who an answer refers the reader to
const CONTACT =
  "(?:(?:your|the|a|an|their|our)\\s+)?(?:(?:line\\s+)?manager|supervisor|team\\s+lead|lead|boss|hr|human\\s+resources|it|it\\s+support|support|help\\s*desk|service\\s+desk|admin|administrator|people\\s+team|payroll|legal|facilities|office\\s+manager|landlord|doctor|lawyer|accountant|someone|finance|benefits|(?:hr|it|legal|payroll|people|facilities|finance|benefits|security|compliance|operations)\\s+(?:team|department|dept|office)|(?:the\\s+)?relevant\\s+(?:team|department|office))";

// A trailing clause that only says the sources lack it: "that isn't
// included here", "not covered in these documents"
const NOT_HERE = `(?:\\s*,?\\s*(?:(?:that|which)\\s+)?(?:(?:is|are)\\s*n['’]t|(?:is|are)\\s+not|not)\\s+(?:included|covered|provided|listed|available|mentioned)\\s+(?:here|in\\s+(?:these|the|those)\\s+(?:documents?|sources?|files?|context|excerpts?)))?`;

// A second piece of advice that points elsewhere: ", or looking for a
// separate office policy that covers pets"
const ALSO = `(?:\\s*,?\\s*or\\s+(?:look(?:ing)?\\s+for|check(?:ing)?|search(?:ing)?\\s+for|consult(?:ing)?|ask(?:ing)?\\s+for|find(?:ing)?)\\s+(?:a|an|the|any|your|another|other)\\s+[^.,;:!?]{0,60}?\\b(?:polic(?:y|ies)|documents?|handbooks?|guides?|guidelines|intranet|pages?|sources?|resources?)(?:\\s+(?:that|which)\\s+(?:covers?|mentions?|addresses?|explains?)\\s+[^.,;:!?]{1,40}?)?${NOT_HERE})?`;

// What may follow the contact: nothing that could be a rule of its own
const TAIL = `(?:\\s*(?:,\\s*)?(?:or|and)\\s+${CONTACT})?(?:\\s+(?:for|about|on)\\s+(?:the|more|any|further)?\\s*(?:answer|details?|information|guidance|specifics|this|that|it|these|those)(?:\\s+(?:cases?|questions?|points?))?)?(?:\\s+(?:first|directly|instead))?${NOT_HERE}${ALSO}\\s*[.!]?\\s*$`;

// An optional short opening clause: "For those cases, ", "Otherwise, "
const OPENING = "^\\s*(?:[^,.;:!?]{1,40},\\s*)?";

const FRAMING_PATTERNS = [
  // A bare verdict, alone or with a hedge: "Yes.", "Yes, with some conditions."
  /^\s*(?:yes|no|yep|nope|mostly|generally|partly|partially|it\s+depends|sure(?:\s+thing)?|certainly|absolutely|of\s+course|(?:good|great)\s+question|in\s+short|in\s+most\s+cases)(?:\s*[,—–-]\s*(?:but\s+)?(?:only\s+)?(?:with|under|depending\s+on|within|subject\s+to)\s+(?:some|certain|a\s+few|a\s+couple\s+of)?\s*(?:conditions?|exceptions?|limits?|caveats?|restrictions?|rules?|cases?|circumstances?)|\s*[,—–-]\s*(?:but\s+)?it\s+depends)?\s*[.!]?\s*$/i,
  // Advice to ask someone: "I'd suggest checking with your manager or HR."
  new RegExp(
    `${OPENING}(?:i['’]?d|i\\s+would|we['’]?d|we\\s+would|i|we)\\s+(?:suggest|recommend|advise)\\s+(?:that\\s+you\\s+)?(?:check(?:ing)?|confirm(?:ing)?|ask(?:ing)?|contact(?:ing)?|consult(?:ing)?|speak(?:ing)?|talk(?:ing)?|reach(?:ing)?\\s+out|follow(?:ing)?\\s+up)\\b(?:\\s+(?:with|to))?\\s+${CONTACT}${TAIL}`,
    "i",
  ),
  // "For those cases, you would need to check with IT." "Please ask HR."
  // "Check with HR." "For an answer, check with your manager or HR."
  new RegExp(
    `${OPENING}(?:(?:you(?:['’]d|\\s+would|['’]ll|\\s+will|\\s+may|\\s+might)?\\s+(?:need|want|have)\\s+to|you\\s+(?:should|could|can|may|might)|it['’]s\\s+best\\s+to|best\\s+to|please)\\s+)?(?:double[-\\s])?(?:check|confirm|ask|contact|consult|speak|talk|reach\\s+out|follow\\s+up)\\b(?:\\s+(?:with|to))?\\s+${CONTACT}${TAIL}`,
    "i",
  ),
];

/** Lead-ins end with a colon and are short: "Here's what the handbook says:" */
function isLeadIn(text) {
  return /:\s*$/.test(text) && text.split(/\s+/).filter(Boolean).length <= 8;
}

/**
 * Whether one sentence frames or refers rather than makes a claim.
 * @param {string} sentence
 * @returns {boolean}
 */
function isFraming(sentence) {
  const text = String(sentence || "").trim();
  if (!text || /\d/.test(text)) return false;
  return isLeadIn(text) || FRAMING_PATTERNS.some((p) => p.test(text));
}

module.exports = { isFraming };

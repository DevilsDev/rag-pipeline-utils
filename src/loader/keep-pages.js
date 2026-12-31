'use strict';

/**
 * `keepPages`: the PDF pages someone looked at and approved, by source. A
 * page number alone finds a page only until the next revision, so an entry
 * can also give the page's text. Then the approval holds only while the page
 * still says that, and a changed page needs a new check. Suggested by Kent
 * Bodrov.
 */

const path = require('path');

/** Text as compared and shown: whitespace collapsed, accents composed. */
function normalText(text) {
  return String(text).normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** A source as readDocuments reports it: "./docs\\a.pdf" is "docs/a.pdf" */
function sourceKey(file) {
  return path.posix.normalize(file.replace(/\\/g, '/'));
}

/**
 * One entry of a keepPages list: a page number, or `{ page, reason, text }`.
 * Undefined when it is neither.
 */
function keptPageOf(entry) {
  const isObject = entry !== null && typeof entry === 'object';
  const { page, reason, text } = isObject ? entry : { page: entry };
  if (!Number.isInteger(page) || page < 1) return undefined;
  for (const value of [reason, text]) {
    if (value === undefined) continue;
    if (typeof value !== 'string' || !value.trim()) return undefined;
  }
  return {
    page,
    reason: reason?.trim(),
    text: text === undefined ? undefined : normalText(text),
  };
}

/**
 * The approved pages from options, checked: source to a Map of page number
 * to the `{ reason, text }` given for it, each of them optional.
 */
function keepPagesOf(options) {
  const value = options.keepPages;
  const keep = new Map();
  if (value === undefined || value === null) return keep;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(
      'keepPages must be an object of files and their page numbers, such as { "docs/handbook.pdf": [2] }',
    );
  }
  for (const [file, pages] of Object.entries(value)) {
    const entries = Array.isArray(pages) ? pages.map(keptPageOf) : [undefined];
    if (entries.includes(undefined)) {
      throw new TypeError(
        `keepPages["${file}"] must be a list of page numbers, counted from 1, or of { "page": 2, "reason": "...", "text": "..." } (got ${JSON.stringify(pages)})`,
      );
    }
    const key = sourceKey(file);
    const kept = keep.get(key) || new Map();
    for (const { page, reason, text } of entries) {
      const earlier = kept.get(page) || {};
      kept.set(page, {
        reason: reason ?? earlier.reason,
        text: text ?? earlier.text,
      });
    }
    keep.set(key, kept);
  }
  return keep;
}

/**
 * The entries whose page no longer has the text that was approved, by page:
 * the text then (`was`) and now (`now`, left out when the file has no such
 * page), and the pages that have the approved text now (`foundOn`).
 *
 * @param {Map<number, {reason?: string, text?: string}>} keep
 * @param {string[]} pageTexts - The text of every page, in order
 * @returns {Array<{page: number, was: string, now?: string, foundOn?: number[], reason?: string}>}
 */
function changedPages(keep, pageTexts) {
  const tied = [...keep].filter(([, { text }]) => text !== undefined);
  if (tied.length === 0 || pageTexts.length === 0) return [];
  const texts = pageTexts.map(normalText);
  return tied
    .filter(([page, { text }]) => texts[page - 1] !== text)
    .sort(([a], [b]) => a - b)
    .map(([page, { text, reason }]) => {
      const foundOn = texts.flatMap((t, i) => (t === text ? [i + 1] : []));
      return {
        page,
        was: text,
        ...(page <= texts.length && { now: texts[page - 1] }),
        ...(foundOn.length > 0 && { foundOn }),
        ...(reason && { reason }),
      };
    });
}

// Characters that JSON.stringify leaves as they are but a terminal hides or
// acts on: controls, zero-width characters and text-direction marks
const UNSEEN =
  // eslint-disable-next-line no-control-regex
  /[\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Text from a PDF as a JSON string that is safe to print, and to paste. */
function quoted(text) {
  return JSON.stringify(text).replace(
    UNSEEN,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

const SHOWN = 300;

/** Quoted text, cut when it is long: a changed page can be a full page. */
function excerpt(text) {
  if (!text) return 'no text';
  if (text.length <= SHOWN) return quoted(text);
  return `${quoted(`${text.slice(0, SHOWN).trimEnd()}…`)} (${text.length.toLocaleString('en-US')} characters)`;
}

/** The old and new text of one changed page, a line for each. */
function changedLines({ page, was, now, foundOn, reason }) {
  return [
    `p.${page} approved: ${excerpt(was)}${reason ? ` (${quoted(reason)})` : ''}`,
    `p.${page} now:      ${now === undefined ? 'the file has no such page' : excerpt(now)}`,
    ...(foundOn
      ? [
          `The approved text is on page${foundOn.length === 1 ? '' : 's'} ${foundOn.join(', ')} now.`,
        ]
      : []),
  ];
}

/** The entry that ties an approval to the page's text, to paste in keepPages */
function tiedEntry({ page, reason, text }) {
  const fields = [`"page": ${page}`];
  if (reason) fields.push(`"reason": ${quoted(reason)}`);
  fields.push(`"text": ${quoted(text)}`);
  return `{ ${fields.join(', ')} }`;
}

module.exports = {
  keepPagesOf,
  changedPages,
  changedLines,
  tiedEntry,
  normalText,
};

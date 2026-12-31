'use strict';

/**
 * Rewrites text that a loader or a tool result left as JSON or HTML into
 * headings, tables and "label: value" lines, which statements.js reads.
 */

const MAX_DEPTH = 12;

/** "joining_fee" and "joiningFee" as "joining fee", "RX-7" as it is. */
const label = (key) =>
  String(key)
    .replace(/(?<!\d)_+(?!\d)|(?<=\p{Ll})-+(?=\p{Ll})/gu, ' ')
    .replace(/(\p{Ll})(\p{Lu})/gu, (_, a, b) => `${a} ${b.toLowerCase()}`);

/**
 * The name that a key gives its object, as an answer writes it:
 * "terra_sport" as "Terra Sport", "vk-20-b" as "VK-20-B".
 */
function nameOf(key) {
  if (!/^[a-z\d]+(?:[_-][a-z\d]+)*$/.test(key)) return label(key);
  const parts = key.split(/[_-]/);
  return /^[a-z]{1,3}[_-]\d+(?:[_-][a-z]{1,2})?$/.test(key)
    ? parts.join('-').toUpperCase()
    : parts.map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
}

const isPlain = (value) => value === null || typeof value !== 'object';
// A value that names its object: "Gold", not "30 euros" or "yes"
const isName = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 60 &&
  !/^\s*(?:[$€£¥₹]\s*)?\d/.test(value) &&
  !/^(?:yes|no|none|true|false|n\/a)$/i.test(value.trim()) &&
  !/[.!?]\s*$/.test(value);
const NAME_KEY =
  /(?:^|[_\s-])(?:name|title|label|id|sku|code|plan|type|item|product|model)$/i;

/** The lines of a JSON value, each object under a heading that names it. */
function jsonLines(value, path, out, depth) {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    if (value.every(isPlain)) {
      if (value.length > 0) out.push(value.join(', '), '');
      return;
    }
    for (const item of value) jsonLines(item, path, out, depth + 1);
    return;
  }
  if (isPlain(value)) {
    out.push(String(value), '');
    return;
  }
  const entries = Object.entries(value);
  const names = entries.filter(([, v]) => isPlain(v) && isName(v));
  const name =
    names.find(([key]) => NAME_KEY.test(key)) ||
    (names.length === 1 && entries.length > 1 ? names[0] : null);
  const here = name ? [...path, name[1]] : path;
  if (here.length > 0) {
    const heading = here.map(
      (h, i) => `${'#'.repeat(Math.min(i + 1, 6))} ${h}`,
    );
    out.push(...heading.slice(0, 6).flatMap((h) => [h, '']));
  }
  const own = entries.filter(([, v]) => isPlain(v));
  for (const entry of own) {
    if (entry === name || entry[1] === null || entry[1] === '') continue;
    out.push(`- ${label(entry[0])}: ${entry[1]}`);
  }
  if (own.length > 0) out.push('');
  for (const [key, v] of entries) {
    if (isPlain(v)) continue;
    if (Array.isArray(v) && v.every(isPlain)) {
      out.push(`- ${label(key)}: ${v.join(', ')}`, '');
    } else jsonLines(v, [...here, nameOf(key)], out, depth + 1);
  }
}

/** The lines of a text that is JSON, or null. */
function fromJson(text) {
  const trimmed = text.trim();
  if (!/^[[{][\s\S]*[\]}]$/.test(trimmed) || !/[{:]/.test(trimmed)) return null;
  let value;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const out = [];
  jsonLines(value, [], out, 0);
  return out.join('\n');
}

const ENTITIES = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  euro: '€',
  pound: '£',
  ndash: '–',
  mdash: '—',
  apos: "'",
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  middot: '·',
  bull: '•',
  deg: '°',
  yen: '¥',
  cent: '¢',
  times: '×',
  szlig: 'ß',
  oslash: 'ø',
  aelig: 'æ',
};
// "&eacute;": a letter and its accent
const ACCENTS = {
  grave: '\u0300',
  acute: '\u0301',
  circ: '\u0302',
  tilde: '\u0303',
  uml: '\u0308',
  ring: '\u030a',
  cedil: '\u0327',
};
const ENTITY =
  /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z])(grave|acute|circ|tilde|uml|ring|cedil)|([a-z]{2,6}));/gi;

/** The character an HTML entity stands for; an unknown one as it is. */
function decoded(whole, decimal, hex, letter, accent, name) {
  if (letter) return (letter + ACCENTS[accent.toLowerCase()]).normalize('NFC');
  if (name) return ENTITIES[name.toLowerCase()] ?? whole;
  const code = decimal ? Number(decimal) : parseInt(hex, 16);
  return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
}

/** A text with HTML tables, headings and lists, as Markdown. */
function fromHtml(text) {
  return text
    .replace(/<t[dh]\b[^<>]*>/gi, ' | ')
    .replace(/<\/tr\s*>/gi, ' |\n')
    .replace(/<\/?table\b[^<>]*>/gi, '\n\n')
    .replace(/<caption\b[^<>]*>/gi, '\n\n## ')
    .replace(/<h([1-6])\b[^<>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<dt\b[^<>]*>/gi, '\n\n')
    .replace(/<dd\b[^<>]*>/gi, ': ')
    .replace(/<li\b[^<>]*>/gi, '\n- ')
    .replace(/<\/(?:h[1-6]|caption|p|div|ul|ol|dl|dd|section)\s*>/gi, '\n\n')
    .replace(/<br\b[^<>]*>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, ' ')
    .replace(ENTITY, decoded)
    .replace(/^[ \t]+(?=\||#|- )/gm, '');
}

const HTML = /<(?:table|tr|h[1-6]|li|dt|p|div)\b[^<>]*>/i;

// "**First departure** 05:40", "First departure: 05:40"
const LABELLED = /^(?:\*\*[^*]+\*\*:?\s*\S|[^:|]{1,60}:\s+\S)/;
const BOLD_LABEL = /\*\*[^*]+(?::\*\*|\*\*:)/g;
const NAMED = /^(\*\*[^*]+\*\*):?$/;

/** "**Holm ferry** · **First departure** 05:40 · …": a name and its list. */
function fromOneLine(line) {
  let parts = line.trim().split(/\s+[·•|]\s+/);
  // "**Holm ferry** **First departure:** 05:40 **Last departure:** 22:10"
  if (parts.length === 1 && (line.match(BOLD_LABEL) || []).length > 1) {
    parts = parts[0].split(/\s+(?=\*\*[^*]+\*\*)/);
  }
  if (parts.length < 3 || /^[|·•]/.test(parts[0])) return line;
  const labelled = NAMED.test(parts[0]) ? parts.slice(1) : parts;
  if (!labelled.every((part) => LABELLED.test(part))) return line;
  const items = labelled.map(
    (part) => `- ${part.replace(/^\*\*([^*]+?):?\*\*:?\s*/, '$1: ')}`,
  );
  return ['', ...(labelled === parts ? [] : [parts[0], '']), ...items, ''].join(
    '\n',
  );
}

const PERIOD =
  /^(?:(?:per|a|an|one|each|half\s+an?|\d+)\s+)?(?:hour|day|night|week|month|quarter|year)s?$|^(?:dai|hour|week|month|quarter|year)ly$/i;
/**
 * "Student. Per day: 6 euros, Monthly: 25 euros, Yearly: 240 euros.": a name
 * and its prices by time, as a name and its list.
 */
function fromPrices(line) {
  if (line.length > 400) return line;
  const lead = /^\s*([^.:,;|]{1,60})[.:]\s+(?=\S)/.exec(line);
  if (!lead) return line;
  const items = line
    .slice(lead[0].length)
    .replace(/[.\s]+$/, '')
    .split(/[,;]\s+/);
  const timed = items.filter((item) => PERIOD.test(item.split(':')[0].trim()));
  if (
    timed.length < 2 ||
    !items.every((item) => /^[^:.|]{1,30}:\s*[^:|]*\d[^:|]*$/.test(item))
  ) {
    return line;
  }
  return [
    '',
    `**${lead[1].trim()}**`,
    '',
    ...items.map((i) => `- ${i}`),
    '',
  ].join('\n');
}

/** A text in a layout that statements.js reads. */
function readable(text) {
  const json = fromJson(text);
  if (json !== null) return json;
  let plain = HTML.test(text) ? fromHtml(text) : text;
  if (/\b(?:day|week|month|year|hour)s?(?:ly)?:|\bdaily:/i.test(plain)) {
    plain = plain.split('\n').map(fromPrices).join('\n');
  }
  return /\s[·•|]\s|\*\*[ \t]+\*\*|\S[ \t]+\*\*[^*\n]+:\*\*/.test(plain)
    ? plain.split('\n').map(fromOneLine).join('\n')
    : plain;
}

module.exports = { readable };

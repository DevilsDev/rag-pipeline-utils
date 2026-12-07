'use strict';

/**
 * Tool results as sources: what an agent's tool calls returned, in the shapes
 * the common frameworks and model APIs use, turned into passages that
 * checkAnswer can check an answer against.
 *
 * A tool that returns passages (a retrieval tool, such as Mastra's vector
 * query tool) gives one source per passage. Any other result (an order
 * record, a weather reading, an API response) becomes one source whose text
 * states the result's fields as `key: value` clauses, so the word, number,
 * negation and condition checks read it like prose. Results that report an
 * error are left out: an error message is not evidence for an answer. The
 * tool's input is left out too: the model wrote it, so it supports nothing.
 */

/** Keys under which a tool result may hold a list of passages. */
const PASSAGE_KEYS = [
  'relevantContext',
  'results',
  'sources',
  'documents',
  'context',
  'contexts',
];

/** Result output types of the AI SDK's language model prompt (v2 to v4). */
const OUTPUT_TYPES = new Set([
  'text',
  'json',
  'content',
  'error-text',
  'error-json',
  'execution-denied',
]);

const isObject = (value) =>
  value != null && typeof value === 'object' && !Array.isArray(value);

/**
 * A passage in a shape checkAnswer reads: a non-empty string, or an object
 * with text in `content`, `pageContent`, `text` or a LlamaIndex `node`.
 * @private
 */
function isPassage(value) {
  if (typeof value === 'string') return value.trim() !== '';
  if (!isObject(value)) return false;
  if (typeof value.pageContent === 'string') return true;
  if (typeof value.content === 'string') return true;
  if (typeof value.text === 'string') return true;
  return isObject(value.node) && isPassage(value.node);
}

/** An array that is all passages (and not empty). @private */
const isPassageList = (value) =>
  Array.isArray(value) && value.length > 0 && value.every(isPassage);

/** Keys a lone passage object may have besides its text. */
const PASSAGE_OBJECT_KEYS = new Set([
  'id',
  'id_',
  'content',
  'pageContent',
  'text',
  'metadata',
  'score',
  'node',
  'title',
  'source',
]);

/**
 * A lone passage (`{ id, content }`, a Document): only passage keys, so a
 * record that happens to have a `text` field keeps its other fields.
 * @private
 */
const isSinglePassage = (value) =>
  isObject(value) &&
  isPassage(value) &&
  Object.keys(value).every((key) => PASSAGE_OBJECT_KEYS.has(key));

/** "estimatedDelivery", "estimated_delivery" -> "estimated delivery". @private */
function humanizeKey(key) {
  return String(key)
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * A false flag reads as a negation ("inStock: false" -> "not in stock"), so
 * the negation check doesn't let it support "The lamp is in stock."
 * @private
 */
function negatedKey(key) {
  return `not ${key.replace(/^(is|are|was|has|have|can) /, '')}`;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * An ISO date written out ("2026-12-10" -> "December 10, 2026", with the
 * time as "15:30 UTC"), so the number check can tell the day from the
 * month: in "2026-12-10" the 12 would support "December 12". Any other
 * text is returned as it is.
 * @private
 */
function readableDate(text) {
  const match = ISO_DATE.exec(text);
  if (!match) return text;
  const [, year, month, day, hours, minutes, zone] = match;
  const name = MONTHS[Number(month) - 1];
  if (!name || Number(day) < 1 || Number(day) > 31) return text;
  const date = `${name} ${Number(day)}, ${year}`;
  if (hours === undefined) return date;
  const offset = zone === undefined ? '' : zone === 'Z' ? ' UTC' : ` UTC${zone}`;
  return `${date} ${hours}:${minutes}${offset}`;
}

/**
 * Render a structured value into `blocks`: the current block (an array of
 * `path: value` clauses) gets one clause per leaf, and each object in an
 * array starts a block of its own. Array items carry no index numbers (an
 * index would put numbers in the source that the result never stated), and
 * null and undefined leaves are left out: a missing value states nothing.
 * @private
 */
function renderInto(value, path, block, blocks, seen) {
  if (value == null) return;
  if (value instanceof Date) {
    if (!Number.isNaN(value.getTime())) {
      const date = readableDate(value.toISOString());
      block.push(path ? `${path}: ${date}` : date);
    }
    return;
  }
  if (typeof value === 'boolean') {
    const key = path || 'value';
    block.push(value ? `${key}: yes` : negatedKey(key));
    return;
  }
  if (typeof value !== 'object') {
    const text = readableDate(String(value).trim());
    if (text) block.push(path ? `${path}: ${text}` : text);
    return;
  }
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    const leaves = value.filter((v) => v != null && typeof v !== 'object');
    if (leaves.length === value.length) {
      const text = leaves.map((v) => String(v).trim()).filter(Boolean);
      if (text.length) {
        block.push(path ? `${path}: ${text.join(', ')}` : text.join(', '));
      }
    } else {
      for (const item of value) {
        const own = [];
        blocks.push(own);
        renderInto(item, path, own, blocks, seen);
      }
    }
  } else {
    for (const [key, child] of Object.entries(value)) {
      const name = humanizeKey(key);
      renderInto(child, path ? `${path} ${name}` : name, block, blocks, seen);
    }
  }
  seen.delete(value);
}

/**
 * The text of a structured tool result. An object's fields are one
 * sentence, a clause per field (`order id: A-1042; status: shipped.`):
 * nested keys are joined with spaces (`shipping address city: Lyon`),
 * camelCase and snake_case keys are split into words, ISO dates are
 * written out (`2026-12-10` -> `December 10, 2026`, so the 12 of the month
 * doesn't support "December 12"), and a false flag is written as a negation (`not in stock`), so that the negation check
 * doesn't let it support "The lamp is in stock." Each object in an array is
 * a sentence of its own, in a paragraph of its own. A string is returned as
 * it is.
 *
 * @param {*} value - Any JSON-like value
 * @returns {string}
 */
function renderToolResult(value) {
  if (typeof value === 'string') return value;
  const first = [];
  const blocks = [first];
  renderInto(value, '', first, blocks, new Set());
  return blocks
    .filter((block) => block.length > 0)
    .map((block) => `${block.join('; ').replace(/[.;,:\s]+$/, '')}.`)
    .join('\n\n');
}

/** A JSON string parsed, or undefined when it isn't JSON. @private */
function parseJson(text) {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/**
 * The passages of one tool's output: its passages when it returned a list
 * of them (directly, or under relevantContext, results, sources, documents
 * or context), otherwise the rendered output as one passage.
 * @private
 */
function outputPassages(value) {
  if (value == null) return [];
  if (typeof value === 'string') {
    const parsed = parseJson(value);
    return parsed === undefined ? [value] : outputPassages(parsed);
  }
  if (isPassageList(value)) return value;
  if (isSinglePassage(value)) return [value];
  if (isObject(value)) {
    for (const key of PASSAGE_KEYS) {
      if (isPassageList(value[key])) return value[key];
    }
  }
  const text = renderToolResult(value);
  return text.trim() ? [text] : [];
}

/** Text blocks of MCP or Anthropic content (`[{ type: 'text', text }]`). @private */
function textBlocks(content) {
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

/**
 * The output of an AI SDK prompt part (`{ type, value }`), or undefined for
 * an error or a denied call.
 * @private
 */
function aiSdkOutput(output) {
  switch (output.type) {
    case 'text':
    case 'json':
      return { value: output.value };
    case 'content':
      return {
        value: Array.isArray(output.value) ? textBlocks(output.value) : '',
      };
    default:
      return undefined; // error-text, error-json, execution-denied
  }
}

/** States of a tool invocation that has no result yet, or failed (Mastra, AI SDK UI parts). */
const NO_RESULT_STATES = new Set([
  'call',
  'partial-call',
  'input-streaming',
  'input-available',
  'output-error',
  'output-denied',
  'approval-requested',
  'approval-responded',
]);

/** Keys that mark an object as a tool call record rather than a plain result. */
const RECORD_KEYS = [
  'toolName',
  'tool_name',
  'toolCallId',
  'tool_call_id',
  'tool_use_id',
  'call_id',
  'result',
  'output',
  'structuredContent',
  'isError',
  'is_error',
];

const RECORD_TYPES = new Set([
  'tool-result',
  'tool_result',
  'function_call_output',
  'tool-error',
]);

/** A tool call record, as opposed to a tool's plain return value. @private */
function isRecord(item) {
  if (RECORD_TYPES.has(item.type)) return true;
  if (RECORD_KEYS.some((key) => key in item)) return true;
  // MCP CallToolResult: { content: [{ type: 'text', text }, ...] }
  return (
    Array.isArray(item.content) &&
    item.content.length > 0 &&
    item.content.every((b) => isObject(b) && typeof b.type === 'string')
  );
}

/**
 * One tool result as `{ name, callId, value }`, or null when it reported an
 * error, was denied, or has no result yet.
 * @private
 */
function readResult(item) {
  if (item == null) return null;
  if (!isObject(item) || !isRecord(item)) return { value: item };

  // Errors in each framework's spelling
  if (
    item.isError === true ||
    item.is_error === true ||
    item.status === 'error' ||
    item.type === 'tool-error' ||
    NO_RESULT_STATES.has(item.state)
  ) {
    return null;
  }

  const tool = isObject(item.tool) ? item.tool : {};
  const name = [
    item.toolName,
    item.tool_name,
    item.name,
    isObject(tool.metadata) ? tool.metadata.name : undefined,
    tool.name,
  ].find((v) => typeof v === 'string' && v !== '');
  const callId = [
    item.toolCallId,
    item.tool_call_id,
    item.tool_use_id,
    item.call_id,
    item.id,
  ].find((v) => typeof v === 'string' || typeof v === 'number');
  const base = {
    ...(name && { name }),
    ...(callId !== undefined && { callId: String(callId) }),
  };

  // AI SDK prompt part ({ type: 'tool-result', output: { type, value } })
  // and AI SDK results (toolResults, steps[].toolResults: `output`)
  if ('output' in item) {
    const { output } = item;
    if (
      item.type === 'tool-result' &&
      isObject(output) &&
      OUTPUT_TYPES.has(output.type)
    ) {
      const read = aiSdkOutput(output);
      return read ? { ...base, ...read } : null;
    }
    return { ...base, value: output };
  }
  // AI SDK 4, Mastra, vitest-evals
  if ('result' in item) return { ...base, value: item.result };
  // MCP CallToolResult, Anthropic tool_result with blocks: text blocks,
  // else structuredContent
  if (Array.isArray(item.content) || 'structuredContent' in item) {
    const text = Array.isArray(item.content) ? textBlocks(item.content) : '';
    if (text.trim()) return { ...base, value: text };
    if (item.structuredContent != null) {
      return { ...base, value: item.structuredContent };
    }
    return null;
  }
  // OpenAI tool message, Anthropic tool_result, LangChain ToolMessage,
  // LlamaIndex ToolOutput
  if ('content' in item) return { ...base, value: item.content };
  return null;
}

/** Tool-result parts in a message's content array. @private */
const isResultPart = (part) =>
  isObject(part) &&
  (part.type === 'tool-result' ||
    part.type === 'tool_result' ||
    part.type === 'function_call_output');

/**
 * Tool results in a list that may hold whole messages: a message with role
 * "tool" (AI SDK, OpenAI, LangChain) and tool-result parts of any message
 * (Anthropic sends them in user messages; the AI SDK puts provider-executed
 * results in assistant messages). Other messages are skipped, so a whole
 * conversation can be passed.
 * @private
 */
function* resultItems(list) {
  for (const item of list) {
    if (!isObject(item)) {
      yield item;
      continue;
    }
    // LangChain messages carry their role in getType() / _getType()
    const getType =
      typeof item.getType === 'function'
        ? item.getType
        : typeof item._getType === 'function'
          ? item._getType
          : null;
    const role =
      typeof item.role === 'string'
        ? item.role
        : getType
          ? String(getType.call(item))
          : null;
    if (role === null) {
      yield item;
      continue;
    }
    const { content } = item;
    if (Array.isArray(content) && content.some(isResultPart)) {
      for (const part of content) if (isResultPart(part)) yield part;
    } else if (role === 'tool') {
      yield {
        toolCallId: item.tool_call_id ?? item.toolCallId,
        name: item.name,
        content,
        isError: item.status === 'error',
      };
    }
  }
}

/**
 * Normalize tool results to sources, `{ id, content, metadata }`, with the
 * tool's name and call id in `metadata.toolName` and `metadata.toolCallId`.
 *
 * Accepts, mixed freely:
 * - AI SDK `toolResults` (`{ toolCallId, toolName, output }`, or `result`
 *   on AI SDK 4), and the tool-result parts of its prompt messages
 *   (`output: { type: 'json' | 'text' | 'content', value }`)
 * - messages: `{ role: 'tool', ... }` (AI SDK, OpenAI's `{ tool_call_id,
 *   content }`, LangChain `ToolMessage`), Anthropic `tool_result` blocks
 *   inside user messages; other messages are skipped, so a whole
 *   conversation can be passed
 * - Mastra tool invocations and vitest-evals tool calls (`{ toolName |
 *   name, result }`), MCP `CallToolResult`s (`{ content: [{ type: 'text',
 *   text }] }`), LlamaIndex `ToolOutput`s, OpenAI Responses
 *   `function_call_output` items
 * - a plain value: a string, a list of passages, or any object
 *
 * A JSON string is parsed first. A result that is a list of passages
 * (strings, `{ id, content }`, LangChain Documents, LlamaIndex nodes), or
 * holds one under relevantContext, results, sources, documents or context,
 * gives one source per passage. Any other result gives one source whose
 * content states its fields (see renderToolResult). Results that report an
 * error (`isError`, `is_error`, `status: 'error'`, the AI SDK's error and
 * denied outputs) are skipped.
 *
 * Ids: the tool call id (`call_1`), else `<toolName>-<n>`, else `tool-<n>`,
 * with n the result's position among all results, from 1; passages of a retrieval tool keep their
 * own id when they have one, else get `<that id>:<n>`.
 *
 * @param {Array<*>} toolResults
 * @returns {Array<{id: string, content: string, metadata: Object}>}
 */
function normalizeToolResults(toolResults) {
  if (!Array.isArray(toolResults)) {
    throw new TypeError('toolResults must be an array');
  }
  // Required here, not at the top, as check-answer requires this module.
  const { normalizeSources, ownSourceId } = require('./check-answer');
  const sources = [];
  let n = 0;
  for (const item of resultItems(toolResults)) {
    n += 1;
    const read = readResult(item);
    if (!read) continue;
    const id = read.callId || `${read.name || 'tool'}-${n}`;
    const passages = outputPassages(read.value);
    const tool = {
      ...(read.name && { toolName: read.name }),
      ...(read.callId && { toolCallId: read.callId }),
    };
    passages.forEach((passage, i) => {
      const [normalized] = normalizeSources([passage]);
      if (!normalized) return;
      const own = ownSourceId(passage);
      sources.push({
        id:
          passages.length === 1 && typeof passage === 'string'
            ? id
            : own !== undefined
              ? own
              : `${id}:${i + 1}`,
        content: normalized.content,
        metadata: { ...normalized.metadata, ...tool },
      });
    });
  }
  return sources;
}

module.exports = { normalizeToolResults, renderToolResult };

'use strict';

/**
 * Grounding middleware for the Vercel AI SDK: `wrapLanguageModel({ model,
 * middleware: groundingMiddleware({ retriever }) })` turns any AI SDK model
 * into one that answers from your documents and checks its answer against
 * them.
 *
 * Before each call it retrieves passages for the last user message (with
 * this library's pipeline: embedder, retriever, reranker, token budget and
 * the retrieval guard), and adds them to that message as untrusted reference
 * data. After the call it runs checkAnswer on the answer and attaches the
 * report as `providerMetadata.ragPipeline`; the passages are also returned
 * as source parts, so `result.sources` lists them.
 *
 * With `toolResults: true` the answer is also checked against what the
 * agent's tools returned (the tool messages in the prompt), and the
 * retriever becomes optional: without one, nothing is retrieved and the
 * answer is checked against the tool results alone.
 *
 * Like createAiSdkAdapter, it does not import the AI SDK: a middleware is a
 * plain object, so AI SDK 5, 6 and 7 can all use it, from ESM or CommonJS.
 */

const { createRagPipeline } = require('../core/create-pipeline');
const { checkAnswer } = require('../grounding/check-answer');
const { normalizeToolResults } = require('../grounding/tool-results');
const {
  repairAnswer,
  createStreamGuard,
} = require('../grounding/repair-answer');
const { PreRetrievalGuard } = require('../guardrails/pre-retrieval-guard');
const { RetrievalGuard } = require('../guardrails/retrieval-guard');
const { PostGenerationGuard } = require('../guardrails/post-generation-guard');
const { detectedText } = require('../guardrails/detectors');
const {
  RAG_SYSTEM_PROMPT,
  formatContext,
} = require('../connectors/rag-prompt');

/** Key of this middleware in providerOptions (input) and providerMetadata (output). */
const METADATA_KEY = 'ragPipeline';

/**
 * @typedef {Object} GroundingMiddlewareOptions
 * @property {Object} [retriever] - Any retriever plugin (`retrieve()`); needed unless `pipeline` or `toolResults` is given
 * @property {Object} [embedder] - Embeds the query for vector retrievers
 * @property {Object} [reranker] - Optional reranker plugin
 * @property {Object} [pipeline] - A createRagPipeline() result to retrieve with, instead of retriever/embedder/reranker; its llm is not called
 * @property {number} [topK=3] - Passages per call
 * @property {number} [maxContextTokens] - Token budget for the passages (see packContext)
 * @property {Function} [countTokens] - Token counter for maxContextTokens
 * @property {string} [systemPrompt] - Replaces the default RAG system prompt
 * @property {boolean} [check=true] - Run checkAnswer on the answer
 * @property {boolean} [allowAbstention=false] - true: a sentence that says
 *   the passages don't hold the answer ("The documents don't say...") makes
 *   no claim, so it is not reported as unsupported; see checkAnswer
 * @property {boolean} [allowFraming=false] - true: a lead-in, a bare
 *   verdict or a referral ("A few related points:", "Yes, with some
 *   conditions.", "Please check with HR.") makes no claim, so it is not
 *   reported as unsupported; see checkAnswer
 * @property {boolean} [toolResults=false] - Also check the answer against
 *   what the agent's tools returned: every tool result in the call's
 *   prompt (the tool messages `generateText` and `streamText` add between
 *   steps, and provider-executed results), read as by checkAnswer's
 *   `toolResults`. With it, `retriever` and `pipeline` are optional: without
 *   them nothing is retrieved or added to the prompt, and the answer is
 *   checked against the tool results alone. The report lists them in
 *   `toolResults` and counts the step's own tool calls in `toolCalls`.
 *   With `repair`, `generateText` leaves the text of a step that calls
 *   tools as it is; `streamText` can't know a tool call is coming while
 *   the text streams, so it repairs that text too
 * @property {Object} [judge] - An LLM with `generate()` (this library's LLM contract, e.g. `createAiSdkAdapter({ ai, languageModel }).llm`) that rules on the sentences the lexical check failed for lack of word overlap; see checkAnswer. Give it the base model, not the wrapped one, or each judge call is grounded again
 * @property {boolean} [sources=true] - Return the passages as source parts
 * @property {boolean|'drop'|'rewrite'|Object} [repair=false] - Deliver only
 *   what the passages support. true or 'drop': unsupported sentences are
 *   removed (generateText: from the answer, see repairAnswer; streamText:
 *   each sentence is held back until it passes, see createStreamGuard).
 *   'rewrite' or `{ mode: 'rewrite', llm }`: they are restated from the
 *   passages by `llm` (the `judge` when no llm is given), and dropped when
 *   the rewrite still fails. An object takes RepairOptions (`mode`, `llm`,
 *   `check`, `fallback`). The report's `grounded`, `groundedness` and
 *   `unsupported` still describe the model's own answer; `repair` says
 *   what was changed. Needs `check`
 * @property {Object|boolean} [preRetrieval] - PreRetrievalGuard options (true for defaults): injection detection on the query
 * @property {Object|boolean} [retrieval] - RetrievalGuard options (true for defaults): ACL, minimum score, injection in documents
 * @property {Object|boolean} [postGeneration] - PostGenerationGuard options (true for defaults): PII redaction. Streams are buffered when it is on
 * @property {boolean} [strict=false] - Throw when a guard flags the query or the answer, instead of continuing
 * @property {Function} [getQuery] - `(params) => string`: the retrieval query; defaults to the text of the last user message
 * @property {Function} [onResult] - Called with each grounding report
 * @property {string} [specificationVersion='v3'] - Middleware version for TypeScript: 'v2' for AI SDK 5, 'v3' for 6, 'v4' for 7 (the AI SDK ignores it at runtime)
 */

/**
 * @typedef {Object} GroundingReport
 * @property {string} query - The query passages were retrieved for
 * @property {Array<{id: string, score?: number}>} sources - The passages given to the model
 * @property {Array<{id: string, toolName?: string}>} [toolResults] - With the
 *   `toolResults` option: the tool results the answer was checked against
 * @property {number} [toolCalls] - With the `toolResults` option: tool calls
 *   the model made in this step. A step with tool calls is not the final
 *   answer (any text in it is usually a preamble, "Let me look that up"),
 *   so its check can be ignored
 * @property {boolean} [grounded] - Every sentence of the answer is supported by a passage
 * @property {number} [groundedness] - Share of supported sentences, 0..1
 * @property {string[]} [unsupported] - Sentences no passage supports
 * @property {Array<Object>} [citations] - Per-sentence citations
 * @property {Object} [judge] - With the `judge` option: the verdicts, the number of calls, the token usage when known, and `error` when the judge failed (its sentences then stay unsupported)
 * @property {{mode: string, removed: string[], rewritten: Array<{sentence: string, rewrite: string}>, usedFallback: boolean, grounded: boolean, groundedness: number, error?: string}} [repair]
 *   - With the `repair` option: the sentences dropped or rewritten, whether
 *   the fallback replaced the whole answer, and the check of the answer
 *   that was delivered
 * @property {Object} guardrails - What each enabled guard found
 */

class GroundingBlockedError extends Error {
  constructor(message, report) {
    super(message);
    this.name = 'GroundingBlockedError';
    this.code = 'GROUNDING_BLOCKED';
    this.report = report;
  }
}

const guardOptions = (value) => (value === true ? {} : value);

/** The call's AbortSignal, for the guards to pass to their detectors. */
const guardCall = (params) =>
  params && params.abortSignal ? { signal: params.abortSignal } : {};

/** Text of a message's text parts (user and assistant content are part arrays). */
function messageText(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (!Array.isArray(message.content)) return '';
  return message.content
    .filter((part) => part && part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

function lastUserIndex(prompt) {
  for (let i = prompt.length - 1; i >= 0; i--) {
    if (prompt[i] && prompt[i].role === 'user') return i;
  }
  return -1;
}

/** Plain JSON for providerMetadata (which must be JSON values). */
const toJson = (value) => JSON.parse(JSON.stringify(value));

function sourceId(doc, i) {
  return doc && doc.id != null ? String(doc.id) : `source-${i + 1}`;
}

function sourcePart(doc, i) {
  const meta = (doc && doc.metadata) || {};
  return {
    type: 'source',
    sourceType: 'document',
    id: sourceId(doc, i),
    mediaType: 'text/plain',
    title: String(meta.title || meta.source || sourceId(doc, i)),
    ...(meta.source && { filename: String(meta.source) }),
  };
}

/**
 * The `repair` option as RepairOptions, or null when it is off.
 * @private
 */
function normalizeRepair(repair, judge) {
  if (repair == null || repair === false) return null;
  let options;
  if (repair === true || repair === 'drop') options = { mode: 'drop' };
  else if (repair === 'rewrite') options = { mode: 'rewrite' };
  else if (typeof repair === 'object') options = { mode: 'drop', ...repair };
  else {
    throw new TypeError(
      `groundingMiddleware: repair must be true, 'drop', 'rewrite' or an options object`,
    );
  }
  if (options.mode === 'rewrite' && options.llm == null) {
    if (judge == null) {
      throw new TypeError(
        `groundingMiddleware: repair mode 'rewrite' needs repair.llm (or a judge)`,
      );
    }
    options.llm = judge;
  }
  return options;
}

/** The `repair` entry of the report. @private */
function repairReport(repaired, mode) {
  const error =
    repaired.error ||
    (Array.isArray(repaired.errors) && repaired.errors.length > 0
      ? repaired.errors.join('; ')
      : null);
  return {
    mode,
    removed: repaired.removed,
    rewritten: repaired.rewritten,
    usedFallback: Boolean(repaired.usedFallback),
    grounded: Boolean(repaired.after && repaired.after.grounded),
    groundedness: (repaired.after && repaired.after.groundedness) || 0,
    ...(error && { error }),
  };
}

/**
 * checkAnswer, except that a judge that throws (rate limit, network) must
 * not fail the answer: the lexical check stands and `judge.error` says why.
 * @private
 */
async function checkWithFallback(params) {
  if (params.judge == null) return checkAnswer(params);
  try {
    return await checkAnswer(params);
  } catch (error) {
    if (params.signal && params.signal.aborted) throw error;
    const checked = await checkAnswer({ ...params, judge: undefined });
    checked.judge = {
      verdicts: [],
      calls: 1,
      error: String((error && error.message) || error),
    };
    return checked;
  }
}

/**
 * Create AI SDK language model middleware that retrieves context for each
 * call and checks the answer against it.
 *
 * @example
 * import { generateText, wrapLanguageModel } from "ai";
 * import { openai } from "@ai-sdk/openai";
 * import { groundingMiddleware } from "@devilsdev/rag-pipeline-utils";
 *
 * const model = wrapLanguageModel({
 *   model: openai("gpt-4o-mini"),
 *   middleware: groundingMiddleware({ retriever, embedder }),
 * });
 * const { text, sources, providerMetadata } = await generateText({
 *   model,
 *   prompt: "How many vacation days do I get?",
 * });
 * providerMetadata.ragPipeline.grounded; // true when every sentence is supported
 *
 * @param {GroundingMiddlewareOptions} options
 * @returns {Object} An AI SDK LanguageModelMiddleware
 */
function groundingMiddleware(options = {}) {
  const {
    pipeline,
    retriever,
    embedder,
    reranker,
    topK = 3,
    maxContextTokens,
    countTokens,
    systemPrompt,
    check = true,
    allowAbstention = false,
    allowFraming = false,
    toolResults = false,
    judge,
    sources = true,
    repair = false,
    strict = false,
    getQuery,
    onResult,
    specificationVersion = 'v3',
  } = options;

  if (
    !pipeline &&
    (retriever != null || !toolResults) &&
    (!retriever || typeof retriever.retrieve !== 'function')
  ) {
    throw new TypeError(
      'groundingMiddleware: pass a retriever (an object with retrieve()), a pipeline, or toolResults: true',
    );
  }
  if (judge != null && typeof judge.generate !== 'function') {
    throw new TypeError(
      'groundingMiddleware: judge must be an LLM with a generate() method',
    );
  }
  const repairOptions = normalizeRepair(repair, judge);
  if (repairOptions && !check) {
    throw new TypeError('groundingMiddleware: repair needs check');
  }
  if (pipeline && typeof pipeline.run !== 'function') {
    throw new TypeError(
      'groundingMiddleware: pipeline must be a createRagPipeline() result',
    );
  }

  const retrievalPipeline =
    pipeline ||
    (retriever ? createRagPipeline({ embedder, retriever, reranker }) : null);
  const preGuard = options.preRetrieval
    ? new PreRetrievalGuard(guardOptions(options.preRetrieval))
    : null;
  const retrievalGuard = options.retrieval
    ? new RetrievalGuard(guardOptions(options.retrieval))
    : null;
  const postGuard = options.postGeneration
    ? new PostGenerationGuard({
        // checkAnswer reports groundedness; the guard only redacts and checks safety.
        enableGroundednessCheck: false,
        ...guardOptions(options.postGeneration),
      })
    : null;

  // transformParams hands its result to wrapGenerate / wrapStream as `params`,
  // so the retrieval state is keyed by that object.
  const calls = new WeakMap();

  async function retrieve(params) {
    const prompt = Array.isArray(params.prompt) ? params.prompt : [];
    const callOptions =
      (params.providerOptions && params.providerOptions[METADATA_KEY]) || {};
    const userIndex = lastUserIndex(prompt);
    let query =
      typeof callOptions.query === 'string'
        ? callOptions.query
        : getQuery
          ? getQuery(params)
          : messageText(prompt[userIndex]);
    if (!query || !String(query).trim() || userIndex === -1) return null;

    const guardrails = {};
    if (preGuard) {
      const pre = await preGuard.checkAsync(query, guardCall(params));
      guardrails.preRetrieval = { safe: pre.safe, issues: pre.issues };
      if (!pre.safe && strict) {
        throw new GroundingBlockedError(
          `groundingMiddleware: the query was blocked (${pre.issues.join('; ')})`,
          { query, sources: [], guardrails },
        );
      }
      query = pre.sanitizedQuery || query;
    }

    let filtered = null;
    const result = await retrievalPipeline.run({
      query,
      options: {
        topK: callOptions.topK ?? topK,
        ...(maxContextTokens != null && { maxContextTokens }),
        ...(countTokens && { countTokens }),
        ...(params.abortSignal && { signal: params.abortSignal }),
        ...(retrievalGuard && {
          filterResults: async (docs) => {
            filtered = await retrievalGuard.filterAsync(
              docs,
              callOptions.context || {},
              guardCall(params),
            );
            return filtered.results;
          },
        }),
      },
    });
    if (!result || result.success === false) {
      throw new Error(
        `groundingMiddleware: retrieval failed: ${(result && result.error) || 'no result'}`,
      );
    }
    if (filtered) {
      guardrails.retrieval = {
        removed: filtered.removed.map((doc) => ({ id: doc && doc.id })),
        reasons: (filtered.metadata && filtered.metadata.reasons) || {},
      };
    }
    return {
      query,
      docs: Array.isArray(result.results) ? result.results : [],
      guardrails,
      userIndex,
      ...(params.abortSignal && { signal: params.abortSignal }),
    };
  }

  /**
   * Retrieval state with the call's tool results; null when there is
   * nothing to check against or no question to answer.
   */
  async function prepare(params) {
    let state = retrievalPipeline ? await retrieve(params) : null;
    if (!toolResults) return state;
    const prompt = Array.isArray(params.prompt) ? params.prompt : [];
    const toolDocs = normalizeToolResults(prompt);
    if (!state) {
      const userIndex = lastUserIndex(prompt);
      const callOptions =
        (params.providerOptions && params.providerOptions[METADATA_KEY]) || {};
      const query =
        typeof callOptions.query === 'string'
          ? callOptions.query
          : getQuery
            ? getQuery(params)
            : messageText(prompt[userIndex]);
      if (userIndex === -1 && toolDocs.length === 0) return null;
      state = {
        query: query || '',
        docs: [],
        guardrails: {},
        userIndex,
        ...(params.abortSignal && { signal: params.abortSignal }),
      };
    }
    state.toolDocs = toolDocs;
    return state;
  }

  /** What the answer is checked against: the passages, then the tool results. */
  const checkSources = (state) =>
    state.toolDocs ? [...state.docs, ...state.toolDocs] : state.docs;

  function withContext(params, state) {
    const prompt = params.prompt.slice();
    if (state.docs.length > 0) {
      const user = prompt[state.userIndex];
      prompt[state.userIndex] = {
        ...user,
        content: [
          { type: 'text', text: formatContext(state.docs) },
          ...(Array.isArray(user.content)
            ? user.content
            : [{ type: 'text', text: String(user.content) }]),
        ],
      };
      prompt.unshift({
        role: 'system',
        content: systemPrompt || RAG_SYSTEM_PROMPT,
      });
    }
    let providerOptions = params.providerOptions;
    if (providerOptions && providerOptions[METADATA_KEY]) {
      providerOptions = { ...providerOptions };
      delete providerOptions[METADATA_KEY];
    }
    return { ...params, prompt, providerOptions };
  }

  /** The check repair runs: the caller's, or checkAnswer with the judge fallback. */
  const repairCheck = (params) =>
    repairOptions && repairOptions.check
      ? repairOptions.check(params)
      : checkWithFallback(params);

  /** A stream guard for one text part, when streams are repaired. */
  const streamGuard = (state) =>
    createStreamGuard({
      ...repairOptions,
      check: repairCheck,
      sources: checkSources(state),
      question: state.query,
      ...(judge != null && { judge }),
      ...(state.signal && { signal: state.signal }),
    });

  /**
   * Check (repair, and redact) an answer; returns the text to show and the
   * report. `streamed` is the stream guards' result when the stream was
   * repaired as it went.
   */
  async function finish(text, state, streamed, toolCalls = 0) {
    const report = {
      query: state.query,
      sources: state.docs.map((doc, i) => ({
        id: sourceId(doc, i),
        ...(typeof doc.score === 'number' && { score: doc.score }),
      })),
      ...(state.toolDocs && {
        toolResults: state.toolDocs.map((doc) => ({
          id: doc.id,
          ...(doc.metadata.toolName && { toolName: doc.metadata.toolName }),
        })),
        toolCalls,
      }),
      guardrails: state.guardrails,
    };
    if (check && text.trim()) {
      const input = {
        question: state.query,
        answer: text,
        sources: checkSources(state),
        ...(allowAbstention && { allowAbstention: true }),
        ...(allowFraming && { allowFraming: true }),
      };
      let checked;
      // A step that calls tools isn't the answer: its text (a preamble) is
      // checked and reported, but not repaired.
      const interim = Boolean(state.toolDocs) && toolCalls > 0;
      if (repairOptions && !streamed && !interim) {
        const repaired = await repairAnswer({
          ...repairOptions,
          ...input,
          ...(judge != null && { judge }),
          ...(state.signal && { signal: state.signal }),
          check: repairCheck,
        });
        // The report describes the model's own answer, as without repair
        // (abstaining sentences, which repair keeps, are not unsupported).
        checked = repaired.before;
        text = repaired.answer;
        report.repair = repairReport(repaired, repairOptions.mode);
      } else {
        checked = await checkWithFallback({
          ...input,
          ...(judge != null && { judge }),
        });
        if (streamed) {
          const after = await repairCheck({
            ...input,
            answer: streamed.delivered,
            allowAbstention: true,
            evaluate: false,
            ...(judge != null && { judge }),
          });
          report.repair = repairReport(
            { ...streamed, after },
            repairOptions.mode,
          );
        }
      }
      report.grounded = checked.grounded;
      report.groundedness = checked.groundedness;
      report.unsupported = checked.unsupported;
      report.citations = checked.citations;
      if (checked.judge) report.judge = checked.judge;
    }
    let output = text;
    if (postGuard) {
      const post = await postGuard.checkAsync(
        text,
        state.docs,
        state.signal ? { signal: state.signal } : {},
      );
      // What PII detectors found is redacted from the report too.
      const found = detectedText(post);
      report.guardrails.postGeneration = {
        safe: post.safe,
        issues: post.issues,
      };
      if (!post.safe && strict) {
        throw new GroundingBlockedError(
          `groundingMiddleware: the answer was blocked (${post.issues.join('; ')})`,
          toJson(report),
        );
      }
      output = post.sanitizedOutput;
      if (report.unsupported) {
        report.unsupported = report.unsupported.map((s) =>
          postGuard.redact(s, found),
        );
      }
      if (report.repair) {
        report.repair = {
          ...report.repair,
          removed: report.repair.removed.map((r) => postGuard.redact(r, found)),
          rewritten: report.repair.rewritten.map((r) => ({
            sentence: postGuard.redact(r.sentence, found),
            rewrite: postGuard.redact(r.rewrite, found),
          })),
        };
      }
      if (report.citations) {
        report.citations = report.citations.map((c) => ({
          ...c,
          sentence: postGuard.redact(c.sentence || '', found),
        }));
      }
      if (report.judge) {
        report.judge = {
          ...report.judge,
          verdicts: report.judge.verdicts.map((v) => ({
            ...v,
            sentence: postGuard.redact(v.sentence || '', found),
            ...(v.reason != null && {
              reason: postGuard.redact(v.reason, found),
            }),
          })),
          ...(report.judge.error != null && {
            error: postGuard.redact(report.judge.error, found),
          }),
        };
      }
    }
    const json = toJson(report);
    if (onResult) await onResult(json);
    return { output, report: json };
  }

  const metadata = (providerMetadata, report) => ({
    ...(providerMetadata || {}),
    [METADATA_KEY]: report,
  });

  return {
    specificationVersion,

    async transformParams({ params }) {
      const state = await prepare(params);
      if (!state) return params;
      const next = withContext(params, state);
      calls.set(next, state);
      return next;
    },

    async wrapGenerate({ doGenerate, params }) {
      const result = await doGenerate();
      const state = calls.get(params);
      if (!state) return result;

      const content = Array.isArray(result.content) ? result.content : [];
      const text = content
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('');
      const toolCalls = content.filter(
        (part) => part.type === 'tool-call',
      ).length;
      const { output, report } = await finish(
        text,
        state,
        undefined,
        toolCalls,
      );

      let replaced = false;
      const nextContent = [];
      for (const part of content) {
        if (part.type !== 'text') nextContent.push(part);
        else if (!replaced) {
          nextContent.push({ ...part, text: output });
          replaced = true;
        }
      }
      if (sources) nextContent.push(...state.docs.map(sourcePart));

      return {
        ...result,
        content: nextContent,
        providerMetadata: metadata(result.providerMetadata, report),
      };
    },

    async wrapStream({ doStream, params }) {
      const result = await doStream();
      const state = calls.get(params);
      if (!state) return result;

      // Redaction needs the whole answer, so with the post-generation guard
      // the text is held back and sent, redacted, when the model finishes.
      const buffer = Boolean(postGuard);
      // With repair (and no buffering), each text part goes through a stream
      // guard that passes a sentence on once it is checked.
      const guarded = Boolean(repairOptions) && !buffer;
      let text = '';
      let textId = null;
      let guard = null;
      let toolCalls = 0;
      const guardResults = [];

      const withDelta = (part, delta) => ({
        ...part,
        ...('textDelta' in part && !('delta' in part)
          ? { textDelta: delta }
          : { delta }),
      });
      const endGuard = async (controller, id) => {
        if (!guard) return;
        const out = await guard.end();
        if (out) controller.enqueue({ type: 'text-delta', id, delta: out });
        guardResults.push(guard.result());
        guard = null;
      };

      const stream = result.stream.pipeThrough(
        new TransformStream({
          async transform(part, controller) {
            if (part.type === 'tool-call') toolCalls += 1;
            if (part.type === 'text-delta') {
              const delta = part.delta ?? part.textDelta ?? '';
              text += delta;
              textId = textId ?? part.id;
              if (guarded) {
                if (!guard) guard = streamGuard(state);
                const out = await guard.push(delta);
                if (out) controller.enqueue(withDelta(part, out));
                return;
              }
              if (!buffer) controller.enqueue(part);
              return;
            }
            if (guarded && part.type === 'text-end') {
              await endGuard(controller, part.id ?? textId ?? 'text-0');
              controller.enqueue(part);
              return;
            }
            if (
              buffer &&
              (part.type === 'text-start' || part.type === 'text-end')
            ) {
              textId = textId ?? part.id;
              return;
            }
            if (part.type === 'finish') {
              await endGuard(controller, textId ?? 'text-0');
              const streamed = guarded
                ? {
                    delivered: guardResults.map((r) => r.delivered).join(''),
                    removed: guardResults.flatMap((r) => r.removed),
                    rewritten: guardResults.flatMap((r) => r.rewritten),
                    usedFallback: guardResults.some((r) => r.usedFallback),
                    errors: guardResults.flatMap((r) => r.errors),
                  }
                : undefined;
              const { output, report } = await finish(
                text,
                state,
                streamed,
                toolCalls,
              );
              if (buffer && output) {
                const id = textId ?? 'text-0';
                controller.enqueue({ type: 'text-start', id });
                controller.enqueue({ type: 'text-delta', id, delta: output });
                controller.enqueue({ type: 'text-end', id });
              }
              if (sources)
                state.docs.forEach((doc, i) =>
                  controller.enqueue(sourcePart(doc, i)),
                );
              controller.enqueue({
                ...part,
                providerMetadata: metadata(part.providerMetadata, report),
              });
              return;
            }
            controller.enqueue(part);
          },
        }),
      );
      return { ...result, stream };
    },
  };
}

module.exports = { groundingMiddleware, GroundingBlockedError, METADATA_KEY };

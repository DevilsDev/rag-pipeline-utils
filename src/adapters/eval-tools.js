'use strict';

/**
 * checkAnswer for the eval tools people already run: a promptfoo
 * assertion, an Evalite scorer, a vitest-evals judge and a Braintrust
 * (autoevals) scorer. Each scores groundedness, the share of answer
 * sentences the sources support, with no model calls unless `judge` is
 * given, and reports the unsupported sentences.
 *
 * None of these tools is a dependency: each adapter returns the plain
 * function or object the tool expects.
 */

const { checkAnswer } = require('../grounding/check-answer');

/** Text of an answer given as a string, `{ text }`, `{ answer }` or `{ output }`. */
function answerText(output) {
  if (output == null) return '';
  if (typeof output === 'string') return output;
  for (const key of ['text', 'answer', 'output', 'content']) {
    if (typeof output[key] === 'string') return output[key];
  }
  return '';
}

/** The question in an input given as a string, `{ question }`, `{ query }` or `{ input }`. */
function questionText(input) {
  if (input == null) return undefined;
  if (typeof input === 'string') return input;
  for (const key of ['question', 'query', 'input', 'prompt']) {
    if (typeof input[key] === 'string') return input[key];
  }
  return undefined;
}

/** Sources given as an array, one string, or a JSON-encoded array. */
function asSources(value) {
  if (value == null) return undefined;
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Not JSON: a single passage.
      }
    }
    return [value];
  }
  return undefined;
}

/** The first of `keys` on `object` that holds sources. */
function sourcesIn(object, keys) {
  if (!object || typeof object !== 'object') return undefined;
  for (const key of keys) {
    const sources = asSources(object[key]);
    if (sources) return sources;
  }
  return undefined;
}

const SOURCE_KEYS = ['sources', 'context', 'contexts', 'documents'];

/** Results of tool calls (vitest-evals `toolCalls`) as passages. */
function toolCallSources(toolCalls) {
  if (!Array.isArray(toolCalls)) return [];
  const sources = [];
  for (const call of toolCalls) {
    if (!call || call.status === 'error' || call.result == null) continue;
    const { result } = call;
    if (typeof result === 'string') sources.push(result);
    else if (Array.isArray(result)) sources.push(...result);
    else
      sources.push(
        ...(sourcesIn(result, [...SOURCE_KEYS, 'results', 'relevantContext']) || [
          JSON.stringify(result),
        ]),
      );
  }
  return sources;
}

/**
 * Score one answer. The result is what every adapter reports.
 * @private
 */
async function scoreGroundedness({ answer, question, sources, options }) {
  if (!Array.isArray(sources) || sources.length === 0) {
    return {
      score: 0,
      grounded: false,
      unsupported: [],
      reason:
        'No sources to check the answer against. Pass them in the test case, or set getSources.',
    };
  }
  if (!answer.trim()) {
    return {
      score: 0,
      grounded: false,
      unsupported: [],
      reason: 'The answer is empty.',
    };
  }
  const check = await checkAnswer({
    answer,
    sources,
    question,
    evaluate: false,
    ...(options.judge && { judge: options.judge }),
    ...(options.conditionCheck === false && { conditionCheck: false }),
  });
  const reason = check.grounded
    ? `All ${check.citations.length} sentence(s) are supported by the sources.`
    : `${check.unsupported.length} of ${check.citations.length} sentence(s) are not supported by the sources: ${check.unsupported
        .map((s) => `"${s}"`)
        .join(' ')}`;
  return {
    score: check.groundedness,
    grounded: check.grounded,
    unsupported: check.unsupported,
    reason,
  };
}

/**
 * Options shared by the eval tool adapters.
 *
 * @typedef {Object} EvalToolScorerOptions
 * @property {string} [name='Groundedness'] - The score's name in the tool's report
 * @property {Array<string|Object>} [sources] - Fixed sources for every test case
 * @property {(args: any) => (Array<string|Object>|undefined|Promise<Array<string|Object>|undefined>)} [getSources]
 *   - Sources for one test case, from the arguments the tool passes to the scorer
 * @property {import('../grounding/check-answer').JudgeLLM} [judge] - Opt-in LLM
 *   judge for sentences that fail on wording alone (see checkAnswer)
 * @property {boolean} [conditionCheck=true] - false: a sentence that drops its
 *   source's condition still counts as supported (see checkAnswer)
 */

/** Sources for a test case: getSources, then the tool's own fields, then `sources`. */
async function resolveSources(options, args, found) {
  if (typeof options.getSources === 'function') {
    const sources = await options.getSources(args);
    if (sources != null) return asSources(sources) || [];
  }
  return found || options.sources || [];
}

/**
 * A promptfoo assertion that checks the output against its sources.
 *
 * The sources come from the test's `vars.context` (or `vars.sources`): an
 * array, a JSON array, or one passage. The question comes from
 * `vars.query` or `vars.question`. The assertion passes when every
 * sentence is supported; to accept a share, set `minGroundedness` here or
 * in the assertion's `config`.
 *
 * @example
 * // groundedness.js
 * const { createPromptfooAssertion } = require("@devilsdev/rag-pipeline-utils");
 * module.exports = createPromptfooAssertion();
 *
 * // promptfooconfig.yaml
 * // assert:
 * //   - type: javascript
 * //     value: file://groundedness.js
 *
 * @param {EvalToolScorerOptions & {minGroundedness?: number}} [options]
 * @returns {(output: any, context?: any) => Promise<{pass: boolean, score: number, reason: string, namedScores: Object<string, number>}>}
 */
function createPromptfooAssertion(options = {}) {
  const name = options.name || 'Groundedness';
  return async function groundednessAssertion(output, context = {}) {
    const vars = context.vars || {};
    const sources = await resolveSources(
      options,
      { output, context },
      sourcesIn(vars, SOURCE_KEYS),
    );
    const result = await scoreGroundedness({
      answer: answerText(output),
      question: questionText(vars),
      sources,
      options,
    });
    const threshold =
      typeof context.config?.minGroundedness === 'number'
        ? context.config.minGroundedness
        : typeof options.minGroundedness === 'number'
          ? options.minGroundedness
          : 1;
    return {
      pass: result.score >= threshold,
      score: result.score,
      reason: result.reason,
      namedScores: { [name]: result.score },
    };
  };
}

/**
 * An Evalite scorer. Put the sources in each data item's `input`
 * (`{ question, sources }`), in `expected` (`{ sources }`), or pass
 * `sources` or `getSources`.
 *
 * @example
 * import { evalite } from "evalite";
 * import { createEvaliteScorer } from "@devilsdev/rag-pipeline-utils";
 *
 * evalite("Support bot", {
 *   data: [{ input: { question: "How many vacation days?", sources: handbook } }],
 *   task: (input) => answer(input.question),
 *   scorers: [createEvaliteScorer()],
 * });
 *
 * @param {EvalToolScorerOptions & {description?: string}} [options]
 * @returns {{name: string, description: string, scorer: (args: {input: any, output: any, expected?: any}) => Promise<{score: number, metadata: Object}>}}
 */
function createEvaliteScorer(options = {}) {
  return {
    name: options.name || 'Groundedness',
    description:
      options.description ||
      'Share of answer sentences supported by the sources (words, numbers, negation and conditions), with no model calls.',
    async scorer(args = {}) {
      const sources = await resolveSources(
        options,
        args,
        sourcesIn(args.input, SOURCE_KEYS) ||
          sourcesIn(args.expected, SOURCE_KEYS),
      );
      const result = await scoreGroundedness({
        answer: answerText(args.output),
        question: questionText(args.input),
        sources,
        options,
      });
      return {
        score: result.score,
        metadata: {
          grounded: result.grounded,
          unsupported: result.unsupported,
          reason: result.reason,
        },
      };
    },
  };
}

/**
 * A vitest-evals judge. The sources are, in order: `getSources(ctx)`, a
 * `sources` or `context` param passed to the judge, the input's `sources`
 * or `context`, the results of the run's tool calls, then `sources`.
 *
 * @example
 * import { describeEval } from "vitest-evals";
 * import { createVitestEvalsJudge } from "@devilsdev/rag-pipeline-utils";
 *
 * describeEval("support bot", {
 *   harness,
 *   judges: [createVitestEvalsJudge()],
 *   judgeThreshold: 1,
 * }, (it) => { ... });
 *
 * @param {EvalToolScorerOptions} [options]
 * @returns {{name: string, assess: (ctx: any) => Promise<{score: number, metadata: Object}>}}
 */
function createVitestEvalsJudge(options = {}) {
  return {
    name: options.name || 'GroundednessJudge',
    async assess(ctx = {}) {
      const tools = toolCallSources(ctx.toolCalls);
      const sources = await resolveSources(
        options,
        ctx,
        sourcesIn(ctx, SOURCE_KEYS) ||
          sourcesIn(ctx.input, SOURCE_KEYS) ||
          (tools.length ? tools : undefined),
      );
      const result = await scoreGroundedness({
        answer: answerText(ctx.output),
        question: questionText(ctx.input),
        sources,
        options,
      });
      return {
        score: result.score,
        metadata: {
          rationale: result.reason,
          grounded: result.grounded,
          unsupported: result.unsupported,
        },
      };
    },
  };
}

/**
 * A Braintrust scorer, in the shape of the autoevals scorers: it takes
 * `{ input, output, expected, context, metadata }` and returns
 * `{ name, score, metadata }`. The sources are `context` (as for
 * autoevals' Faithfulness), then `metadata.sources`, then the input's
 * `sources` or `context`.
 *
 * @example
 * import { Eval } from "braintrust";
 * import { createBraintrustScorer } from "@devilsdev/rag-pipeline-utils";
 *
 * Eval("Support bot", {
 *   data: () => cases,
 *   task: (input) => answer(input),
 *   scores: [createBraintrustScorer({ getSources: ({ metadata }) => metadata.sources })],
 * });
 *
 * @param {EvalToolScorerOptions} [options]
 * @returns {(args: {input?: any, output: any, expected?: any, context?: any, metadata?: any}) => Promise<{name: string, score: number, metadata: Object}>}
 */
function createBraintrustScorer(options = {}) {
  const name = options.name || 'Groundedness';
  const scorer = async (args = {}) => {
    const sources = await resolveSources(
      options,
      args,
      asSources(args.context) ||
        sourcesIn(args.metadata, SOURCE_KEYS) ||
        sourcesIn(args.input, SOURCE_KEYS),
    );
    const result = await scoreGroundedness({
      answer: answerText(args.output),
      question: questionText(args.input),
      sources,
      options,
    });
    return {
      name,
      score: result.score,
      metadata: {
        grounded: result.grounded,
        unsupported: result.unsupported,
        reason: result.reason,
      },
    };
  };
  Object.defineProperty(scorer, 'name', { value: name });
  return scorer;
}

module.exports = {
  createPromptfooAssertion,
  createEvaliteScorer,
  createVitestEvalsJudge,
  createBraintrustScorer,
};

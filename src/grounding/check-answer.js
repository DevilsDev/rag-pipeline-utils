'use strict';

/**
 * Check an answer that any framework produced (LangChain, LlamaIndex, Mastra,
 * the AI SDK, your own code) against the sources it was given: citations
 * per sentence, groundedness, unsupported sentences and evaluation scores,
 * without using createRagPipeline().
 */

const { CitationTracker } = require('../citation/citation-tracker');
const { PipelineEvaluator } = require('../evaluate/pipeline-evaluator');
const {
  computeSemanticSimilarity,
} = require('../evaluate/semantic-similarity');
const { runJudge } = require('./llm-judge');
const { runParaphrase } = require('./paraphrase');
const { runLocalModels } = require('./prose-check');
const { checkAbstention } = require('./abstention');
const { isFraming } = require('./framing');
const { normalizeToolResults } = require('./tool-results');

/**
 * Text of one source in the shapes common frameworks use.
 * @private
 */
function sourceText(source) {
  if (source == null) return '';
  if (typeof source === 'string') return source;
  if (typeof source.content === 'string') return source.content; // this library
  if (typeof source.pageContent === 'string') return source.pageContent; // LangChain Document
  if (typeof source.text === 'string') return source.text; // LlamaIndex node, plain
  if (source.node) return sourceText(source.node); // LlamaIndex NodeWithScore
  if (typeof source.getContent === 'function')
    return String(source.getContent());
  return '';
}

/**
 * A source's own id, or undefined when it has none.
 * @private
 */
function ownSourceId(source) {
  const candidates = [
    source && source.id,
    source && source.id_,
    source && source.node && (source.node.id_ || source.node.id),
    source && source.metadata && (source.metadata.id || source.metadata.source),
  ];
  const id = candidates.find(
    (c) => typeof c === 'string' || typeof c === 'number',
  );
  return id !== undefined ? String(id) : undefined;
}

/**
 * An id for a source: its own id when it has one, otherwise its position.
 * @private
 */
function sourceId(source, index) {
  const id = ownSourceId(source);
  return id !== undefined ? id : String(index + 1);
}

/**
 * Normalize sources to `{ id, content, metadata }`.
 *
 * Accepts strings, `{ id, content }` (this library), LangChain Documents
 * (`{ pageContent, metadata }`), LlamaIndex nodes (`{ text }`) and
 * `NodeWithScore` (`{ node, score }`).
 *
 * @param {Array<string|Object>} sources
 * @returns {Array<{id: string, content: string, metadata: Object}>}
 */
function normalizeSources(sources) {
  if (!Array.isArray(sources)) {
    throw new TypeError('sources must be an array');
  }
  return sources
    .map((source, index) => ({
      id: sourceId(source, index),
      content: sourceText(source),
      metadata:
        (source &&
          (source.metadata || (source.node && source.node.metadata))) ||
        {},
    }))
    .filter((s) => s.content.trim() !== '');
}

/**
 * @typedef {Object} AnswerCheck
 * @property {boolean} grounded - Every sentence is supported by a source
 * @property {number} groundedness - Share of supported sentences, 0..1
 * @property {string[]} unsupported - Sentences no source supports (this
 *   includes a sentence whose numbers do not match its source)
 * @property {Array<{sentence: string, sources: Array}>} citations - Sources
 *   supporting each sentence
 * @property {{scores: Object, details: Object, metadata: Object}|undefined} evaluation
 *   - Faithfulness, relevance, context precision (and context recall when a
 *   referenceAnswer is given); only when `evaluate` is not false
 * @property {Array<{id: string, content: string, metadata: Object}>} sources
 *   - The sources as they were checked, tool results (from `toolResults`)
 *   last
 * @property {JudgeReport} [judge] - Only when the `judge` option is given
 * @property {import('./paraphrase').ParaphraseReport} [paraphrase] - Only
 *   when the `paraphrase` option is given
 * @property {import('./prose-check').LocalModelsReport} [localModels] - Only
 *   when the `localModels` option is given
 * @property {import('./abstention').AbstentionCheck} abstention - Whether
 *   the answer abstains ("I don't know", "The sources don't say") and,
 *   with a question, whether the sources cover it (see checkAbstention)
 */

/**
 * Any LLM for the `judge` option: this library's LLM plugin contract.
 * `generate` may return the text, or an object with `text` or `content`
 * (and optionally `usage`).
 *
 * @typedef {Object} JudgeLLM
 * @property {(prompt: string, context: Array<any>, options?: Object) => (string|{text?: string, content?: string, usage?: Object}|Promise<string|{text?: string, content?: string, usage?: Object}>)} generate
 */

/**
 * The verdict on one sentence when a judge is used.
 *
 * @typedef {Object} JudgeVerdict
 * @property {string} sentence
 * @property {'supported'|'unsupported'} verdict - The combined verdict
 * @property {string|null} sourceId - Id of the supporting source, when supported
 * @property {string} reason - Why, in words (the judge's reason when it decided)
 * @property {'supported'|'low_overlap'|'number_mismatch'|'polarity_mismatch'|'condition_mismatch'|'no_sources'} lexicalReason
 *   - What the lexical check found. Only `low_overlap` sentences go to the judge
 * @property {'lexical'|'judge'|'paraphrase'} decidedBy - 'paraphrase':
 *   supported by the local paraphrase check, before the judge was asked
 */

/**
 * What the judge did.
 *
 * @typedef {Object} JudgeReport
 * @property {JudgeVerdict[]} verdicts - One per sentence, in order
 * @property {number} calls - Calls made to `judge.generate` (0 or 1)
 * @property {{inputTokens: number, outputTokens: number, totalTokens: number}} [usage]
 *   - Token usage summed over the calls, when the LLM result carries `usage`
 * @property {string} [error] - Why the judge's reply couldn't be used: no
 *   text (cut off at its token limit, or a refusal) or not the expected
 *   JSON. Those sentences keep their lexical verdict; checkAnswer doesn't
 *   reject because of a judge reply
 */

/**
 * What the `paraphrase` option takes: a ParaphraseChecker, or any object
 * that scores whether each premise (a source passage) entails its
 * hypothesis (an answer sentence).
 *
 * @typedef {Object} ParaphraseCheck
 * @property {(pairs: Array<[string, string]>) => Promise<number[]>} entailment
 *   - One probability, 0..1, per [premise, hypothesis] pair
 * @property {number} [threshold=0.8] - Probability from which a sentence
 *   counts as supported
 * @property {string} [model] - Reported in `paraphrase.model`
 */

/**
 * What the `localModels` option takes: a LocalModels, or any object with
 * these two methods.
 *
 * @typedef {Object} LocalModelsCheck
 * @property {(pairs: Array<[string, string]>) => Promise<Array<{entailment: number, contradiction: number}>>} inference
 *   - Per [passage, sentence] pair, how likely (0..1) the passage is to
 *   entail and to contradict the sentence
 * @property {(pairs: Array<[string, string]>) => Promise<Array<{text: string, margin: number}>>} answers
 *   - Per [question, passage] pair, the best answer in the passage, and how
 *   much better it scores than "no answer"
 * @property {string[]} [models] - Reported in `localModels.models`
 */

/**
 * Check an answer against the sources it was generated from.
 *
 * @example
 * // A LangChain chain's output
 * const check = await checkAnswer({
 *   question: input,
 *   answer: result.answer,
 *   sources: result.context, // LangChain Documents
 * });
 * if (!check.grounded) console.warn(check.unsupported);
 *
 * @example
 * // An AI SDK agent's answer, against what its tools returned
 * const { text, steps } = await generateText({ model, tools, prompt, stopWhen });
 * const check = await checkAnswer({
 *   answer: text,
 *   toolResults: steps.flatMap((step) => step.toolResults),
 * });
 *
 * @param {Object} params
 * @param {string} params.answer - The generated answer
 * @param {Array<string|Object>} [params.sources] - Documents the answer was
 *   generated from (see normalizeSources for accepted shapes). Needed
 *   unless `toolResults` is given
 * @param {Array<*>} [params.toolResults] - What an agent's tool calls
 *   returned: AI SDK `toolResults` or `response.messages`, OpenAI or
 *   Anthropic tool messages, LangChain `ToolMessage`s, Mastra tool
 *   invocations, MCP `CallToolResult`s, or plain values (see
 *   normalizeToolResults). The answer is checked against these and
 *   `sources` together; structured results are read as `key: value`
 *   lines, and results that report an error are skipped. Each becomes a
 *   source with `metadata.toolName` and `metadata.toolCallId`
 * @param {string} [params.question] - The question; needed for relevance
 * @param {string} [params.referenceAnswer] - Ground truth, for context recall
 *   (and semantic similarity when an embedder is given)
 * @param {Object} [params.embedder] - With a referenceAnswer, adds
 *   `evaluation.scores.semanticSimilarity` (computeSemanticSimilarity)
 * @param {boolean} [params.evaluate=true] - Also compute evaluation scores
 * @param {boolean} [params.conditionCheck=true] - false: a sentence that
 *   leaves out a restricting condition of its source (an approval,
 *   exception or eligibility rule) is no longer unsupported for that
 *   reason, as on 3.8 and earlier; for comparisons with saved baselines
 * @param {JudgeLLM} [params.judge] - Opt-in LLM judge for sentences the
 *   lexical check failed for lack of word overlap (correct paraphrases).
 *   It never overturns a sentence that failed the number, negation or
 *   condition check, and a "supported" verdict must name a source whose
 *   numbers and negation match the sentence. Unparseable output keeps a
 *   sentence unsupported. With a judge, `grounded`, `groundedness` and
 *   `unsupported` combine both checks and `judge` reports the verdicts;
 *   `citations` and `evaluation` stay lexical. A reply with no text (a
 *   connector error with code NO_TEXT or MODEL_REFUSED) is a judge error:
 *   the lexical verdicts stand and `judge.error` says why. Any other error
 *   thrown by `judge.generate` is not caught.
 * @param {ParaphraseCheck} [params.paraphrase] - Opt-in local paraphrase
 *   check, usually a ParaphraseChecker (a small NLI model run on this
 *   machine through transformers.js): like the judge, it rules only on
 *   sentences the lexical check failed for lack of word overlap, and a
 *   sentence it supports must clear its threshold and pass the number,
 *   negation and condition checks against the source. `grounded`,
 *   `groundedness` and `unsupported` combine both checks and `paraphrase`
 *   reports the verdicts. With a judge too, the judge rules only on the
 *   sentences the paraphrase check left unsupported, so it is called less
 *   often, or not at all
 * @param {LocalModelsCheck} [params.localModels] - Opt-in check of ordinary
 *   paragraphs, usually a LocalModels (two small models run on this machine
 *   through transformers.js). It finds wrong answers that share their words
 *   with the sources: a sentence that a passage contradicts, and, with
 *   `allowAbstention`, "the documents don't say" when they do. It also
 *   supports correct paraphrases, as `paraphrase` does. It reads only
 *   answers whose sources hold no table, list or heading, and never changes
 *   what the judge or the paraphrase check decided. `grounded`,
 *   `groundedness`, `unsupported` and `abstention` include its verdicts, and
 *   `localModels` reports them
 * @param {boolean} [params.allowAbstention=false] - true: sentences that
 *   abstain ("I don't know", "The handbook doesn't say") make no claim, so
 *   they are not unsupported, and groundedness counts the other sentences
 *   (an answer that only abstains is grounded). `abstention` reports them
 *   either way
 * @param {boolean} [params.allowFraming=false] - true: sentences that frame
 *   or refer rather than make a claim (a lead-in such as "A few related
 *   points:", a bare "Yes, with some conditions.", or "I'd suggest checking
 *   with your manager or HR.") are not unsupported, and groundedness counts
 *   the other sentences. A sentence with a number never counts as framing
 * @returns {Promise<AnswerCheck>}
 */
async function checkAnswer({
  answer,
  sources,
  toolResults,
  question,
  referenceAnswer,
  embedder,
  evaluate = true,
  judge,
  paraphrase,
  localModels,
  conditionCheck = true,
  allowAbstention = false,
  allowFraming = false,
} = {}) {
  if (typeof answer !== 'string') {
    throw new TypeError('answer must be a string');
  }
  if (judge != null && typeof judge.generate !== 'function') {
    throw new TypeError('judge must have a generate() method');
  }
  if (paraphrase != null && typeof paraphrase.entailment !== 'function') {
    throw new TypeError(
      'paraphrase must have an entailment() method (use new ParaphraseChecker())',
    );
  }
  if (
    localModels != null &&
    (typeof localModels.inference !== 'function' ||
      typeof localModels.answers !== 'function')
  ) {
    throw new TypeError(
      'localModels must have inference() and answers() methods (use new LocalModels())',
    );
  }
  if (toolResults != null && !Array.isArray(toolResults)) {
    throw new TypeError('toolResults must be an array');
  }
  const docs = [
    ...(toolResults != null && sources == null
      ? []
      : normalizeSources(sources)),
    ...(toolResults != null ? normalizeToolResults(toolResults) : []),
  ];

  // Models sometimes return nothing; that is an ungrounded answer, not an
  // error. (CitationTracker rejects empty text.)
  let abstention = checkAbstention({ answer, sources: docs, question });

  if (answer.trim() === '') {
    return {
      grounded: false,
      groundedness: 0,
      unsupported: [],
      citations: [],
      evaluation: undefined,
      sources: docs,
      ...(judge != null && { judge: { verdicts: [], calls: 0 } }),
      ...(paraphrase != null && {
        paraphrase: emptyParaphraseReport(paraphrase),
      }),
      ...(localModels != null && {
        localModels: { used: false, verdicts: [] },
      }),
      abstention,
    };
  }

  const tracked = new CitationTracker({ conditionCheck }).track(answer, docs);
  const sentences =
    (tracked.hallucinationReport && tracked.hallucinationReport.sentences) ||
    [];
  let unsupported = sentences
    .filter((s) => s.classification !== 'grounded')
    .map((s) => s.text);
  let groundedness = tracked.groundednessScore;

  let paraphrased;
  let judgeSentences = sentences;
  if (paraphrase != null) {
    paraphrased = await runParaphrase({
      checker: paraphrase,
      sentences,
      docs,
      conditionCheck,
    });
    unsupported = paraphrased.verdicts
      .filter((v) => v.verdict !== 'supported')
      .map((v) => v.sentence);
    groundedness =
      sentences.length > 0
        ? (sentences.length - unsupported.length) / sentences.length
        : 0;
    // The judge doesn't rule again on what the paraphrase check supported
    judgeSentences = sentences.map((s, i) =>
      byParaphrase(paraphrased.verdicts[i])
        ? { ...s, classification: 'grounded' }
        : s,
    );
  }

  let judged;
  if (judge != null) {
    judged = await runJudge({
      judge,
      sentences: judgeSentences,
      docs,
      conditionCheck,
    });
    if (paraphrased) {
      judged.verdicts = judged.verdicts.map((v, i) =>
        byParaphrase(paraphrased.verdicts[i])
          ? { ...paraphrased.verdicts[i] }
          : v,
      );
    }
    unsupported = judged.verdicts
      .filter((v) => v.verdict !== 'supported')
      .map((v) => v.sentence);
    groundedness =
      sentences.length > 0
        ? (sentences.length - unsupported.length) / sentences.length
        : 0;
  }

  // "The rules don't mention fire drills", when they do, shares the words of
  // the rule it denies, so the words alone would support it
  if (abstention.contradicted && !judged) {
    const denied = new Set(abstention.contradicted.map((t) => t.trim()));
    const held = new Set(unsupported);
    unsupported = sentences
      .map((s) => s.text)
      .filter((text) => held.has(text) || denied.has(String(text).trim()));
    groundedness =
      sentences.length > 0
        ? (sentences.length - unsupported.length) / sentences.length
        : 0;
  }

  let claimCount = sentences.length;
  const abstaining = new Set(
    allowAbstention ? abstention.sentences.map((t) => t.trim()) : [],
  );
  const unsupportedSet = new Set(unsupported);
  // A sentence makes no claim when it abstains, or frames and is not
  // supported anyway
  const noClaim = (text) =>
    abstaining.has(String(text).trim()) ||
    (allowFraming && unsupportedSet.has(text) && isFraming(text));
  const leftOut = sentences.filter((s) => noClaim(s.text)).length;
  if (leftOut > 0) {
    unsupported = unsupported.filter((text) => !noClaim(text));
    claimCount = sentences.length - leftOut;
    groundedness =
      claimCount > 0 ? (claimCount - unsupported.length) / claimCount : 1;
  }

  let modelled;
  if (localModels != null) {
    const ruledOn = (judged || paraphrased || { verdicts: [] }).verdicts;
    modelled = await runLocalModels({
      localModels,
      sentences,
      unsupported: new Set(unsupported),
      settled: new Set(
        ruledOn.filter((v) => v.decidedBy !== 'lexical').map((v) => v.sentence),
      ),
      abstention,
      allowAbstention,
      docs,
      question,
      answer,
      conditionCheck,
    });
    const changed = new Map(
      modelled.verdicts.map((v) => [v.sentence, v.verdict]),
    );
    const flagged = new Set(unsupported);
    unsupported = sentences
      .map((s) => s.text)
      .filter((text) =>
        changed.has(text)
          ? changed.get(text) === 'unsupported'
          : flagged.has(text),
      );
    // "The documents don't say", when they do, makes a claim after all
    const gaps = new Set(abstention.sentences.map((t) => t.trim()));
    const denied = modelled.verdicts
      .map((v) => v.sentence)
      .filter((text) => gaps.has(text.trim()));
    if (denied.length > 0) {
      abstention = withContradicted(abstention, denied);
      claimCount += sentences.filter((s) => denied.includes(s.text)).length;
    }
    if (changed.size > 0) {
      groundedness =
        claimCount > 0 ? (claimCount - unsupported.length) / claimCount : 1;
    }
  }

  let evaluation;
  if (evaluate) {
    evaluation = await new PipelineEvaluator({ conditionCheck }).evaluate(
      { query: question || '', answer, results: docs },
      referenceAnswer ? { referenceAnswer } : {},
    );
    if (referenceAnswer && embedder) {
      evaluation.scores.semanticSimilarity = await computeSemanticSimilarity(
        answer,
        referenceAnswer,
        { embedder },
      );
    }
  }

  return {
    grounded:
      sentences.length > 0 &&
      unsupported.length === 0 &&
      (claimCount > 0 || allowAbstention || allowFraming),
    groundedness,
    unsupported,
    citations: tracked.citations,
    evaluation,
    sources: docs,
    ...(judged && { judge: judged }),
    ...(paraphrased && { paraphrase: paraphrased }),
    ...(modelled && { localModels: modelled }),
    abstention,
  };
}

/** A sentence the paraphrase check supported. @private */
function byParaphrase(verdict) {
  return verdict.decidedBy === 'paraphrase' && verdict.verdict === 'supported';
}

/** An abstention check whose sentences the sources turn out to answer. @private */
function withContradicted(abstention, denied) {
  const isDenied = new Set(denied.map((text) => text.trim()));
  return {
    ...abstention,
    sentences: abstention.sentences.filter((s) => !isDenied.has(s.trim())),
    contradicted: [
      ...(abstention.contradicted || []),
      ...abstention.sentences.filter((s) => isDenied.has(s.trim())),
    ],
    ...(abstention.verdict === 'correct_abstention' && {
      verdict: 'unneeded_abstention',
    }),
  };
}

/** The paraphrase report of an empty answer. @private */
function emptyParaphraseReport(checker) {
  return {
    verdicts: [],
    ...(typeof checker.model === 'string' && { model: checker.model }),
    threshold: typeof checker.threshold === 'number' ? checker.threshold : 0.8,
    pairs: 0,
  };
}

module.exports = { checkAnswer, normalizeSources, ownSourceId };

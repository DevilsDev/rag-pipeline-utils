---
id: Integrations
title: Use with other frameworks
sidebar_label: Other frameworks
description: Ground any Vercel AI SDK model with middleware, use AI SDK models as an embedder and LLM, and check answers from LangChain, LlamaIndex, Mastra or your own code for citations and groundedness.
---

# Use with other frameworks

You don't have to switch frameworks to use this library. These pieces work with what you already have:

- **`groundingMiddleware`** adds retrieval, answer checks and guardrails to any Vercel AI SDK model.
- **`createMastraScorer`** and **`createMastraGuardrails`** bring the metrics and guardrails to Mastra agents.
- **`createPromptfooAssertion`**, **`createEvaliteScorer`**, **`createVitestEvalsJudge`** and **`createBraintrustScorer`** score groundedness inside the eval tool you already run (new in 4.1.0; see [Eval tools](#eval-tools-promptfoo-evalite-vitest-evals-and-braintrust)).
- **`checkAnswer`** checks an answer from any framework against its sources: per-sentence citations, groundedness, unsupported sentences and evaluation scores.
- **`verifyCitations`** checks the citations Claude or OpenAI file search returned: whether each cited passage supports its claim (3.5.0; see [Verify the citations a model returns](./Evaluation.md#verify-the-citations-a-model-returns)).
- **`createAiSdkAdapter`** turns Vercel AI SDK models into an embedder and an LLM for `createRagPipeline()`.
- **`@devilsdev/rag-mcp-server`** (3.4.0) serves a folder of documents to Claude and other MCP clients, with search and answer checks.

## Check an answer from any framework

`checkAnswer({ question, answer, sources })` takes the answer your chain produced and the documents it was given. The sources can be in the shape your framework returns:

| Framework              | Source shape                              |
| ---------------------- | ----------------------------------------- |
| LangChain              | `Document`: `{ pageContent, metadata }`   |
| LlamaIndex             | node `{ text }`, or `{ node, score }`     |
| AI SDK, Mastra, others | strings, or `{ id, content }`             |
| This library           | retrieved results, `{ id, content, ... }` |

```javascript
import { checkAnswer } from "@devilsdev/rag-pipeline-utils";

// What a LangChain retrieval chain returns: an answer and its context
const result = {
  answer: "Full-time employees receive twenty days of paid vacation per year.",
  context: [
    {
      pageContent:
        "Full-time employees receive twenty days of paid vacation per year.",
      metadata: { source: "handbook.md" },
    },
  ],
};

const check = await checkAnswer({
  question: "How many vacation days do I get?",
  answer: result.answer,
  sources: result.context,
});

console.log(check.grounded); // true
console.log(check.groundedness); // 1
console.log(check.citations[0].sources[0].docId); // "handbook.md"
```

When an answer is not supported, `unsupported` lists the sentences no source backs. That includes a sentence whose numbers don't match its source:

```javascript
import { checkAnswer } from "@devilsdev/rag-pipeline-utils";

const sources = [
  "Full-time employees receive twenty days of paid vacation per year.",
];

const check = await checkAnswer({
  answer:
    "Full-time employees receive thirty days of paid vacation per year. The office is in Paris.",
  sources,
  evaluate: false,
});

console.log(check.grounded); // false
console.log(check.unsupported.length); // 2
```

The result:

| Field          | Meaning                                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `grounded`     | Every sentence is supported by a source                                                                                           |
| `groundedness` | Share of supported sentences, 0 to 1                                                                                              |
| `unsupported`  | Sentences no source supports                                                                                                      |
| `citations`    | Sources supporting each sentence                                                                                                  |
| `evaluation`   | Faithfulness, relevance and context precision (context recall too when you pass a `referenceAnswer`); skip with `evaluate: false` |
| `sources`      | The sources as they were checked, normalized to `{ id, content, metadata }`                                                       |

Typical uses: log a warning or block a response when `grounded` is false, show citations in your UI, or track `groundedness` over time. `normalizeSources(sources)` is exported on its own if you only need the conversion.

### Agents: check against what the tools returned

> **Coming in 4.2.0.**

An agent answers from its tool calls as much as from documents: the order it looked up, the account balance an API returned, the passages its search tool found. Pass those as `toolResults` and `checkAnswer` checks the answer against them, with or without `sources`:

```javascript
import { checkAnswer } from "@devilsdev/rag-pipeline-utils";

// What an AI SDK agent's steps returned (steps.flatMap((s) => s.toolResults))
const toolResults = [
  {
    type: "tool-result",
    toolCallId: "call_1",
    toolName: "getOrder",
    input: { orderId: "A-1042" },
    output: {
      orderId: "A-1042",
      status: "shipped",
      carrier: "UPS",
      estimatedDelivery: "2026-12-10",
      giftWrapped: false,
    },
  },
];

const check = await checkAnswer({
  answer:
    "Order A-1042 has shipped with UPS. Order A-1042 should arrive on December 12, 2026.",
  toolResults,
  evaluate: false,
});

console.log(check.grounded); // false
console.log(check.unsupported); // ["Order A-1042 should arrive on December 12, 2026."]
console.log(check.citations[0].sources[0].docId); // "call_1"
```

Each tool result becomes a source whose id is the tool call's id, with `metadata.toolName` and `metadata.toolCallId`, so citations point at the call. A tool that returns passages (a search or vector query tool: a list of strings or documents, or one under `relevantContext`, `results`, `sources`, `documents` or `context`) gives one source per passage. Any other result is read as one sentence with a clause per field (`order id: A-1042; status: shipped; carrier: UPS; estimated delivery: December 10, 2026; not gift wrapped.`), so the word, number, negation and condition checks apply as they do to prose:

- Keys are split into words (`estimatedDelivery` reads as "estimated delivery") and nested keys are joined (`shipping address city: Lyon`). Each object in an array is a sentence of its own, without index numbers, which would otherwise count as numbers the result stated.
- ISO dates are written out, so the 12 in `2026-12-10` doesn't support "December 12".
- A `false` flag reads as a negation (`not gift wrapped`), so it can't support "The order is gift wrapped." Fields that are `null` are left out.
- The tool's input is not evidence: the model wrote it. Results that report an error (`isError`, `is_error`, `status: "error"`, the AI SDK's `tool-error` and its error and denied outputs) are skipped, and so are calls that haven't returned.

`toolResults` takes the shapes the common frameworks use, mixed freely:

| Source               | What to pass                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| AI SDK               | `steps.flatMap((s) => s.toolResults)`, or `response.messages` (other messages are skipped)                        |
| OpenAI               | the conversation's messages: `{ role: "tool", tool_call_id, content }`; or Responses `function_call_output` items |
| Anthropic            | the conversation's messages: `tool_result` blocks in user messages                                                |
| LangChain            | the messages, `ToolMessage`s among them                                                                           |
| Mastra, vitest-evals | tool invocations `{ toolName, result }`, or tool calls `{ name, result, status }`                                 |
| MCP                  | `CallToolResult`s: `{ content: [{ type: "text", text }], structuredContent }`                                     |
| Anything else        | the values themselves: a string, a JSON string, a list of passages or any object                                  |

`normalizeToolResults(toolResults)` gives the sources on their own, and `renderToolResult(value)` the text of one structured result.

Known gaps: a claim that a flag is false ("The order is not gift wrapped") shares its words with the other fields, so it is usually unsupported (the judge doesn't overturn it). An answer that repeats an ISO date as written ("2026-12-10") is unsupported, as the date is compared written out. And as for prose sources, the lexical check reads numbers as written, so "$1,250.50" doesn't match `1250.5`: the [judge](./Evaluation#paraphrases-the-optional-llm-judge) or the [local paraphrase check](./Evaluation#paraphrases-on-your-machine-the-local-check) can rule on those.

## Vercel AI SDK models in a pipeline

`createAiSdkAdapter` wraps an AI SDK embedding model and language model. Pass the AI SDK functions you already import. The AI SDK is not a dependency of this package, so any version from 5 on works, from ESM or CommonJS.

```javascript no-run
import { embed, embedMany, generateText, streamText } from "ai";
import { openai } from "@ai-sdk/openai";
import {
  createAiSdkAdapter,
  createRagPipeline,
  MemoryRetriever,
} from "@devilsdev/rag-pipeline-utils";

const { embedder, llm } = createAiSdkAdapter({
  ai: { embed, embedMany, generateText, streamText },
  embeddingModel: openai.embedding("text-embedding-3-small"),
  languageModel: openai("gpt-4o-mini"),
  settings: { temperature: 0 },
});

const retriever = new MemoryRetriever();
const policy =
  "Full-time employees receive twenty days of paid vacation per year.";
await retriever.store([
  { id: "vacation", content: policy, vector: await embedder.embed(policy) },
]);

const pipeline = createRagPipeline({ embedder, retriever, llm });
const result = await pipeline.run({
  query: "How many vacation days do I get?",
  options: { citations: true },
});
```

How the adapter behaves:

- **Prompt:** retrieved documents go to the model as delimited, untrusted reference data, with the same system prompt the built-in connectors use. It is sent as `instructions` (AI SDK 7) and `system` (AI SDK 5 and 6), so it reaches the model on every version.
- **Embedding:** `embedder.embedBatch(texts)` uses `embedMany` when you pass it.
- **Streaming:** `run({ options: { stream: true } })` streams through `streamText` when you pass it.
- **Cancellation:** the run's `AbortSignal` is passed to every AI SDK call as `abortSignal`.
- **Settings:** `settings` applies to every text call. Per-run `temperature`, `maxOutputTokens` and similar options override it. A run's `topK` is the number of passages to retrieve and is not sent to the model; put a sampling topK in `settings.topK`.
- **Providers:** any AI SDK provider works (OpenAI, Anthropic, Google, Mistral, Ollama and others), and so do the AI SDK's test models.

Tested against AI SDK 6 and 7.

## Ground an AI SDK app with middleware

Already calling `generateText` or `streamText`? `groundingMiddleware` adds retrieval and grounding to any AI SDK model without changing the rest of your code. Wrap the model with the AI SDK's `wrapLanguageModel`:

```javascript no-run
import { generateText, wrapLanguageModel } from "ai";
import { openai } from "@ai-sdk/openai"; // or anthropic("claude-haiku-4-5") from "@ai-sdk/anthropic"
import {
  groundingMiddleware,
  LocalEmbedder,
  MemoryRetriever,
} from "@devilsdev/rag-pipeline-utils";

// Any retriever and embedder; here an in-memory index of your documents
const embedder = new LocalEmbedder();
embedder.train(docs.map((d) => d.content));
const retriever = new MemoryRetriever();
await retriever.store(
  docs.map((d) => ({ ...d, vector: embedder.embed(d.content) })),
);

const model = wrapLanguageModel({
  model: openai("gpt-4o-mini"),
  middleware: groundingMiddleware({ retriever, embedder, topK: 4 }),
});

const { text, sources, providerMetadata } = await generateText({
  model,
  prompt: "How many vacation days do I get?",
});

sources; // the passages the answer was given, as AI SDK sources
providerMetadata.ragPipeline.grounded; // false if any sentence is unsupported
providerMetadata.ragPipeline.unsupported; // the sentences no passage supports
```

On each call it:

1. **Retrieves** passages for the last user message, through the same pipeline as `createRagPipeline`: your `embedder`, `retriever` and optional `reranker`, `topK`, and a token budget with `maxContextTokens`. Or pass a `pipeline` you already built; its `llm` is not called.
2. **Adds them to that message** as delimited, untrusted reference data, with the system prompt the built-in connectors use.
3. **Checks the answer** with `checkAnswer` and attaches the report as `providerMetadata.ragPipeline`: `grounded`, `groundedness`, `unsupported`, `citations`, the passages' ids and scores, and what each guard found. `onResult(report)` receives it too, for logging or metrics.
4. **Returns the passages as sources**, so `result.sources` lists them (and a UI message stream sends them with `sendSources: true`). `sources: false` turns this off.

`streamText` works the same way: text streams as the model writes it, and the report arrives with the last part (`await result.providerMetadata`).

### Per-request options

Pass them in `providerOptions.ragPipeline`. They are removed before the call reaches the provider.

```javascript no-run
await generateText({
  model,
  messages, // a conversation: retrieval uses the last user message
  providerOptions: {
    ragPipeline: {
      query: "vacation days for contractors", // retrieve for this instead
      topK: 6,
      context: { userPermissions: session.roles }, // for the ACL guard
    },
  },
});
```

### Guardrails

The three guards of [`GuardrailsPipeline`](./Concepts-Guardrails) are options (`true` for their defaults, or their options object):

| Option           | What it does                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preRetrieval`   | Prompt-injection detection on the query; from 3.5.0 also your own [`detectors`](./Concepts-Guardrails#plug-in-your-own-detectors)                                                                 |
| `retrieval`      | `enforceACL` with `context.userPermissions`, `minRelevanceScore`, `detectInjection` in retrieved documents: before the model sees them                                                            |
| `postGeneration` | PII redaction of the answer and the report, from 3.5.0 including what your PII `detectors` find. Redaction needs the whole answer, so streamed text is held back and sent when the model finishes |

Without `strict`, findings are reported in `providerMetadata.ragPipeline.guardrails` and the call continues (with the query sanitised, documents filtered and PII redacted). With `strict: true`, a flagged query or answer throws `GroundingBlockedError` (`code: "GROUNDING_BLOCKED"`, with the report), and a flagged query never reaches the model.

### Judge paraphrases

The answer check compares words, numbers and negation, so a correct paraphrase is reported unsupported. Pass `judge`, any LLM with `generate()`, and it rules on the sentences that failed for lack of word overlap, the same as [`checkAnswer({ judge })`](./Evaluation#paraphrases-the-optional-llm-judge): it never overturns a wrong number or a negation, and one call per answer at most.

```javascript no-run
import { generateText, wrapLanguageModel } from "ai";
import { openai } from "@ai-sdk/openai";
import {
  createAiSdkAdapter,
  groundingMiddleware,
} from "@devilsdev/rag-pipeline-utils";

const base = openai("gpt-4o-mini");
const { llm: judge } = createAiSdkAdapter({
  ai: { generateText },
  languageModel: base,
});

const model = wrapLanguageModel({
  model: base,
  middleware: groundingMiddleware({ retriever, embedder, judge }),
});

const { providerMetadata } = await generateText({
  model,
  prompt: "How many vacation days do I get?",
});
providerMetadata.ragPipeline.judge.verdicts; // [{ sentence, verdict, sourceId, reason, lexicalReason, decidedBy }]
```

Give the judge the base model, not the wrapped one: a judge on the wrapped model would retrieve and check its own verdicts. If the judge throws (a rate limit, a network error), the call still returns the answer: its sentences stay unsupported and `ragPipeline.judge.error` says why. With `postGeneration`, PII is redacted from the verdicts too.

### Repair the answer

> **Coming in 4.2.0.**

The report tells you which sentences the passages don't support; `repair` keeps them from reaching the user. With `repair: true`, `generateText` returns the answer without them ([`repairAnswer`](./Evaluation#repair-the-answer-drop-or-rewrite-unsupported-sentences)), and `streamText` holds each sentence back until it passes the check, then sends it, so the reader still sees the answer arrive sentence by sentence ([`createStreamGuard`](./Evaluation#streams-hold-each-sentence-until-it-passes)).

```javascript no-run
const model = wrapLanguageModel({
  model: base,
  middleware: groundingMiddleware({ retriever, embedder, repair: true }),
});

const result = streamText({
  model,
  prompt: "How many vacation days do I get?",
});
for await (const text of result.textStream) process.stdout.write(text);

const { ragPipeline } = await result.providerMetadata;
ragPipeline.unsupported; // what the model wrote that the passages don't support
ragPipeline.repair; // { mode, removed, rewritten, usedFallback, grounded, groundedness }
```

`grounded`, `groundedness` and `unsupported` still describe what the model wrote, so your hallucination metrics don't change; `repair` says what was removed or rewritten and whether the delivered answer is grounded. If nothing survives, the user gets the fallback, "The sources don't contain an answer to this."

`repair: "rewrite"` restates unsupported sentences from the passages instead of dropping them, using the `judge` model, or pass `repair: { mode: "rewrite", llm }` (again the base model, not the wrapped one). Rewrites that still fail the check are dropped. An object also takes `fallback` and `check` (see `repairAnswer`). With `postGeneration`, the stream is already held back until the end for redaction, so the whole answer is repaired at once.

### Agents with tools

> **Coming in 4.2.0.**

When the model calls tools, `toolResults: true` checks each answer against what they returned as well: every tool result in the prompt, which is where `generateText` and `streamText` put them between steps. With it, `retriever` is optional. Without one, nothing is retrieved or added to the prompt, and the answer is checked against the tool results alone:

```javascript no-run
const model = wrapLanguageModel({
  model: base,
  middleware: groundingMiddleware({ toolResults: true }),
});

const { text, providerMetadata } = await generateText({
  model,
  tools: { getOrder },
  stopWhen: stepCountIs(5),
  prompt: "Where is order A-1042?",
});

const { ragPipeline } = providerMetadata;
ragPipeline.grounded; // every sentence is supported by a tool result
ragPipeline.toolResults; // [{ id: "call_1", toolName: "getOrder" }]
ragPipeline.toolCalls; // 0: this step answered rather than calling a tool
```

Add a `retriever` and the answer is checked against the passages and the tool results together. The report lists the tool results in `toolResults`, apart from the retrieved `sources`, and counts the tool calls the model made in that step in `toolCalls`. Each step is checked, so a step that calls a tool reports on its preamble ("Let me look that up."); `toolCalls > 0` marks those reports, which `onResult` can skip. With `repair`, `generateText` leaves the text of a tool-calling step as it is. `streamText` can't know that a tool call is coming while the text streams, so it repairs that text too.

The tool results are read as `checkAnswer`'s `toolResults` reads them ([above](#agents-check-against-what-the-tools-returned)). The default system prompt tells the model to answer from the reference documents; with tools and a retriever, pass a `systemPrompt` that mentions the tools as well.

The middleware is a plain object and the package doesn't import the AI SDK, so it works from ESM or CommonJS. It is tested against AI SDK 6 and 7; AI SDK 5 uses the same call shapes but isn't tested. For TypeScript, set `specificationVersion` to your version's middleware version (`"v2"` for 5, `"v3"` for 6, the default, `"v4"` for 7).

## Mastra

### Scorers

`createMastraScorer` turns this library's metrics into Mastra scorers. They make no model calls, so they cost nothing and score the same way every run: run them on every response, or as a cheap first pass next to Mastra's LLM-judge scorers. Pass `createScorer` from Mastra; Mastra is not a dependency of this package.

```javascript no-run
import { Agent } from "@mastra/core/agent";
import { createScorer } from "@mastra/core/evals";
import { createMastraScorer } from "@devilsdev/rag-pipeline-utils";

const groundedness = createMastraScorer({
  createScorer,
  metric: "groundedness",
});

const agent = new Agent({
  id: "handbook",
  name: "Handbook assistant",
  instructions: "Answer from the handbook search tool.",
  model,
  tools: { vectorQueryTool },
  scorers: {
    groundedness: {
      scorer: groundedness,
      sampling: { type: "ratio", rate: 1 },
    },
  },
});
```

| `metric`                 | Score                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `groundedness` (default) | Share of answer sentences supported by the context: words, numbers and negation, as in `checkAnswer`. The reason quotes the unsupported sentences |
| `faithfulness`           | Share of answer sentences whose content words appear in the context (`computeFaithfulness`)                                                       |
| `contextPrecision`       | Share of passages relevant to the question                                                                                                        |
| `contextRecall`          | Share of the reference answer supported by the context. Needs `groundTruth`, for example from `runEvals`                                          |

The context is, by default, what the agent's tool calls returned: an array of passages, or an object with `relevantContext`, `results`, `sources` or `documents`, as Mastra's vector query tool returns. Pass `context` (fixed passages) or `getContext(run)` to score against something else. Passages can be strings, `{ id, content }`, LangChain `Document`s or LlamaIndex nodes. A run with no context scores 0, with a reason saying so.

### Guardrails processor

`createMastraGuardrails` is a Mastra processor with this library's guardrails: prompt-injection detection on the user's message, and PII redaction of the answer. A flagged message calls Mastra's `abort()`, so the run stops with a tripwire (`result.tripwire`), the same way Mastra's own processors stop it.

```javascript no-run
import { createMastraGuardrails } from "@devilsdev/rag-pipeline-utils";

const guardrails = createMastraGuardrails({ injection: true, pii: "redact" });

const agent = new Agent({
  // ...
  inputProcessors: [guardrails],
  outputProcessors: [guardrails],
});
```

| Option         | Default    | What it does                                                                                                                                  |
| -------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `injection`    | `true`     | Check the last user message; `false` to skip, or `PreRetrievalGuard` options                                                                  |
| `pii`          | `"redact"` | Replace emails, US phone numbers, US SSNs and card numbers in the answer with `[REDACTED]`; `"block"` aborts the run instead; `false` to skip |
| `piiPatterns`  |            | Extra patterns by name, such as `{ employeeId: /EMP-\d{5}/g }`                                                                                |
| `piiDetectors` |            | (from 3.5.0) PII [detectors](./Concepts-Guardrails#plug-in-your-own-detectors) to run on the answer too; their matches are redacted           |
| `piiBuiltIn`   | `true`     | (from 3.5.0) `false` uses only `piiDetectors`, not the built-in patterns                                                                      |

Both checks are pattern-based by default, unlike Mastra's `PromptInjectionDetector` and `PIIDetector`, which call a model: they are free and fast, and catch less. Use whichever fits, or both. From 3.5.0, `injection: { detectors }` and `piiDetectors` add a model or service of your own; with any detector configured, the processor's hooks return promises, which Mastra awaits.

Tested against `@mastra/core` 1.81.

## Eval tools: promptfoo, Evalite, vitest-evals and Braintrust

> **New in 4.1.0.**

Each adapter runs `checkAnswer` on a test case's answer and its sources and reports groundedness: the share of answer sentences the sources support, with numbers, negation and conditions checked. It makes no model calls unless you pass `judge`, so a run costs nothing and gives the same score every time. The unsupported sentences come back in the result, so a failing case says which sentence is wrong.

All four take the same options: `sources` (fixed sources for every case), `getSources(args)` (sources from the arguments the tool passes), `name`, `judge` and `conditionCheck`, as in `checkAnswer`. Sources can be strings, `{ id, content }`, LangChain Documents or LlamaIndex nodes. The adapters are also in `@devilsdev/rag-eval`.

### promptfoo

The assertion reads the sources from the test's `vars.context` (or `vars.sources`): an array, a JSON array or one passage. It passes when every sentence is supported; set `minGroundedness` to accept a share.

```js no-run
// groundedness.cjs
const { createPromptfooAssertion } = require("@devilsdev/rag-pipeline-utils");
module.exports = createPromptfooAssertion();
```

```yaml
# promptfooconfig.yaml
tests:
  - vars:
      query: How many vacation days do full-time employees get?
      context:
        - Full-time employees receive twenty days of paid vacation per year.
    assert:
      - type: javascript
        value: file://groundedness.cjs
        config:
          minGroundedness: 0.8 # optional; default 1
```

### Evalite

Put the sources in each data item's `input` (or `expected`) as `sources`, or pass `getSources`.

```ts
import { evalite } from "evalite";
import { createEvaliteScorer } from "@devilsdev/rag-pipeline-utils";

evalite("Support bot", {
  data: [{ input: { question: "How many vacation days?", sources: handbook } }],
  task: (input) => answer(input.question),
  scorers: [createEvaliteScorer()],
});
```

### vitest-evals

The judge reads `sources` passed to it, then the input's `sources`, then the results of the run's tool calls.

```ts
import { createVitestEvalsJudge } from "@devilsdev/rag-pipeline-utils";

const groundedness = createVitestEvalsJudge();

await expect(answer).toSatisfyJudge(groundedness, {
  input: "How many vacation days?",
  sources: handbook,
  threshold: 1,
});
```

### Braintrust

The scorer has the shape of the autoevals scorers and reads the sources from `context`, like autoevals' `Faithfulness`, then `metadata.sources`.

```ts
import { Eval } from "braintrust";
import { createBraintrustScorer } from "@devilsdev/rag-pipeline-utils";

Eval("Support bot", {
  data: () => cases, // [{ input, metadata: { sources } }]
  task: (input) => answer(input),
  scores: [createBraintrustScorer()],
});
```

## MCP server for Claude and other MCP clients

`@devilsdev/rag-mcp-server` gives Claude, Cursor or any other [MCP](https://modelcontextprotocol.io) client a folder of your documents to search, and a way to check answers against them. It indexes the folder when it starts, with the offline TF-IDF embedder and an in-memory retriever, so it needs no API key, database or network:

```bash
npx @devilsdev/rag-mcp-server ./docs
```

The client starts the server over stdio. In Claude Code:

```bash
claude mcp add docs -- npx -y @devilsdev/rag-mcp-server /absolute/path/to/docs
```

In Claude Desktop, and other clients with an `mcpServers` config:

```json
{
  "mcpServers": {
    "docs": {
      "command": "npx",
      "args": ["-y", "@devilsdev/rag-mcp-server", "/absolute/path/to/docs"]
    }
  }
}
```

It serves two read-only tools:

| Tool               | Input                                     | Returns                                                                                                                            |
| ------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `search_documents` | `query`, `topK` (1–20, default 4), `mode` | `{ mode, passages: [{ id, source, score, text }] }`, best first; `mode` is `vector`, `bm25` or `hybrid`                            |
| `check_answer`     | `answer`, `question`, `sources`, `topK`   | `checkAnswer` on the answer: `grounded`, `groundedness`, `unsupported` sentences, `citations` per sentence, the `sources` checked  |
| `repair_answer`    | `answer`, `question`, `sources`, `topK`   | `repairAnswer` on the answer: the repaired `answer`, the `removed` sentences, and the check `before` and `after` (coming in 4.2.0) |

`check_answer` checks against the `sources` you pass, as strings or `{ id, text }`; without them, it retrieves passages for the question and answer from the index. Passage text comes from your files, and the tool descriptions tell the client to treat it as data, not instructions.

The server reads Markdown, HTML, CSV, text, PDF and Word (`.docx`) files, the types the CLI's `ingest` reads, and skips the rest. A PDF passage in `search_documents` results has the `page` it comes from (PDF and Word new in 4.1.0). Options: `--top-k <n>` sets the default passage count, `--search-mode` the default search (`vector`, `bm25` keyword or `hybrid`, coming in 4.2.0), and `--embedder local` is the only embedder. `--paraphrase` (coming in 4.2.0) adds the [local paraphrase check](./Evaluation.md) to `check_answer` and `repair_answer`; it needs `@huggingface/transformers` and downloads an 87 MB model once. Coming in 4.2.0, the server is built on the v2 MCP TypeScript SDK, so it speaks the 2026-07-28 MCP specification and still serves clients that use the 2025 `initialize` handshake. For another embedder, a persistent index or a vector database, build your own server from the [MCP server example](https://github.com/DevilsDev/rag-pipeline-utils/tree/main/examples/mcp-server).

## Other frameworks

Most other frameworks give you an answer string and the retrieved chunks. Pass them to `checkAnswer` as above, as strings or as `{ id, content }` objects.

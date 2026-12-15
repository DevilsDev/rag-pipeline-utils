<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/DevilsDev/rag-pipeline-utils@main/assets/banner.svg" alt="rag-pipeline-utils: RAG for Node.js that tells you when your LLM is making things up" width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils"><img src="https://img.shields.io/npm/v/@devilsdev/rag-pipeline-utils?label=npm&labelColor=1f3a5a&color=b93815" alt="npm version"></a>
  <a href="https://github.com/DevilsDev/rag-pipeline-utils/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/DevilsDev/rag-pipeline-utils/ci.yml?branch=main&label=CI&labelColor=1f3a5a" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils"><img src="https://img.shields.io/npm/types/@devilsdev/rag-pipeline-utils?labelColor=1f3a5a&color=57534e" alt="TypeScript types"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/node/v/@devilsdev/rag-pipeline-utils?labelColor=1f3a5a&color=57534e" alt="Node.js version"></a>
  <a href="https://github.com/DevilsDev/rag-pipeline-utils/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-57534e?labelColor=1f3a5a" alt="License: MIT"></a>
</p>

# rag-pipeline-utils

**RAG for Node.js that tells you when your LLM is making things up.**

Your chatbot just told someone they get _thirty_ vacation days. The handbook says twenty. This library catches that: it checks every sentence of an answer against the sources it was given, numbers, "not"s and conditions included, with no extra model calls. It also builds the pipeline for you, if you want one.

```bash
npm install @devilsdev/rag-pipeline-utils
```

Node.js 22+. CommonJS, ESM and TypeScript types out of the box. To ingest PDF or Word files, also run `npm install unpdf mammoth`. Scanned PDF pages have no text layer and need OCR first, for example with [OCRmyPDF](https://ocrmypdf.readthedocs.io/): the library doesn't run OCR, and `ingest` lists the pages that gave no text or too little (under 50 characters) and leaves them out.

## New in 4.3

- **Correct answers stay grounded.** `allowAbstention` and the new `allowFraming` stop "The documents don't say…", "A few related points:" and "Please check with HR." from counting as hallucinations, in `checkAnswer`, `CitationTracker`, `toBeGroundedIn`, the AI SDK middleware and Mastra scorers. `rag-pipeline query` and the starters turn them on.
- **Load PDF, Word and HTML from code.** `loadDocuments("./docs")` returns chunks with the CLI's ids (`docs/vacation.md#0`), ready for `store()`. Word files with headings are chunked by section.
- **`eval` checks your `sourceIds`.** An id that matches nothing in the index gets a "did you mean `docs/vacation.md`?" warning, and eval fails when none match instead of passing with recall 0.
- **The small packages stand alone.** `@devilsdev/rag-core` exports `LocalEmbedder`, and `@devilsdev/rag-guardrails` exports `validateInput`.
- **4.3.1 to 4.3.4** keep scope sentences (with their numbers checked against the sources) and referrals ("Check with HR.") next to an abstention grounded, chunk HTML pages by heading, report the reranker in `serve`, fix the `init` hint after `npx -p`, name the file and page an `ingest` fails on, list PDF pages with no text, and catch near-miss abstentions. 4.2 added answer repair (`repairAnswer`, `createStreamGuard`), checks against agent tool results, a local paraphrase check and reranker, keyword and hybrid search, and the MCP server's `repair_answer` tool: see [4.2.0](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/CHANGELOG.md#420---2026-12-07).

Upgrading from 3.x? 4.0 removed only what 3.x deprecated: [Upgrading to v4.0.0](https://devilsdev.github.io/rag-pipeline-utils/docs/Migration#upgrading-to-v400) · [Changelog](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/CHANGELOG.md)

> **Upgrading from 3.8.1 or earlier?** Upgrade to 3.8.2 or later for its security fixes; 3.9.0 is recommended. If you store documents with top-level access restrictions in Qdrant, Pinecone, Weaviate or pgvector, re-ingest them: see [3.8.2](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/CHANGELOG.md#382---2026-11-09).

## Catch the made-up bits

Bring an answer from anywhere: this library, LangChain, Mastra, the AI SDK or LlamaIndex. Pass it in with the sources it was given:

```js
import { checkAnswer } from "@devilsdev/rag-pipeline-utils";

const check = await checkAnswer({
  answer:
    "Full-time employees receive thirty days of paid vacation per year. " +
    "Remote work is allowed two days per week.",
  sources: [
    {
      pageContent:
        "Full-time employees receive twenty days of paid vacation per year.",
    },
    {
      pageContent:
        "Remote work is allowed two days per week with manager approval.",
    },
  ],
});

console.log(check.grounded); // false
console.log(check.groundedness); // 0
console.log(check.unsupported); // ["Full-time employees receive thirty days of paid vacation per year.", "Remote work is allowed two days per week."]
```

<img src="https://cdn.jsdelivr.net/gh/DevilsDev/rag-pipeline-utils@main/assets/check-result.svg" alt="What checkAnswer catches: sentence 1 states the wrong number (thirty where the source says twenty); sentence 2 drops the condition &quot;with manager approval&quot;. grounded: false." width="100%">

Both sentences are caught: the first states the wrong number, and the second drops the "with manager approval" its source requires, which makes it claim more than the handbook says. That runs locally, with no API key and nothing sent anywhere. Worried about paraphrases? Add `judge` and your LLM gets asked about the sentences that failed on wording alone, and nothing else. Or keep it local: `paraphrase: new ParaphraseChecker()` asks a small model on your machine instead (`npm install @huggingface/transformers`). [Try it on StackBlitz](https://stackblitz.com/github/DevilsDev/rag-pipeline-utils/tree/main/examples/use-cases?file=check-your-answer.js) with an answer of your own.

Checking an agent? Pass its tool calls as `toolResults` ([shapes](https://devilsdev.github.io/rag-pipeline-utils/docs/api/rag-pipeline-utils/functions/normalizeToolResults)); structured results are read field by field:

```js
import { checkAnswer } from "@devilsdev/rag-pipeline-utils";
const output = { status: "shipped", carrier: "UPS", eta: "2026-12-10" };
const toolResults = [{ toolName: "getOrder", output }];
const answer = "It has shipped with UPS. It arrives on December 12, 2026.";
const { unsupported } = await checkAnswer({ answer, toolResults });
console.log(unsupported); // ["It arrives on December 12, 2026."]
```

## A pipeline in a dozen lines

No API key needed for this one either: a built-in TF-IDF embedder and an in-memory store. Swap in OpenAI, Anthropic, Ollama or any AI SDK model when you're ready.

```js
import {
  createRagPipeline,
  LocalEmbedder,
  MemoryRetriever,
} from "@devilsdev/rag-pipeline-utils";

const docs = [
  { id: "vacation", content: "Full-time employees get twenty vacation days." },
  { id: "remote", content: "Remote work is allowed two days per week." },
];

const embedder = new LocalEmbedder();
embedder.train(docs.map((doc) => doc.content));
const retriever = new MemoryRetriever();
await retriever.store(
  docs.map((doc) => ({ ...doc, vector: embedder.embed(doc.content) })),
);

const pipeline = createRagPipeline({ embedder, retriever });
const result = await pipeline.run({ query: "How many vacation days?" });

console.log(result.results?.[0]?.id); // "vacation"
```

Rather start from a working app? `npm create rag-pipeline@latest` scaffolds one for Next.js with the AI SDK, Mastra, or Cloudflare Workers.

## Why people reach for it

<img src="https://cdn.jsdelivr.net/gh/DevilsDev/rag-pipeline-utils@main/assets/features.svg" alt="Nine reasons: grounding you can see, regressions fail the build, plays well with your stack, guardrails with receipts, ready for production, connectors included, a real CLI, runs at the edge, talk to it from Claude." width="100%">

- **Grounding you can see.** Per-sentence citations and a groundedness score, with numbers, units, dates, negation and conditions actually checked. `repairAnswer()` drops or rewrites what the sources don't support, even mid-stream, and `verifyCitations()` double-checks the citations Claude and OpenAI hand back.
- **Regressions fail the build.** `rag-pipeline eval` scores a test set in CI and goes red when answers get worse. [rag-eval-action](https://github.com/DevilsDev/rag-eval-action) posts the results on your pull request.
- **Plays well with your stack.** Grounding middleware for any Vercel AI SDK model, agents checked against their tool results, Mastra scorers and guardrails, Jest and Vitest matchers, and scorers for promptfoo, Evalite and Braintrust.
- **Guardrails with receipts.** Prompt-injection detection and PII redaction with [published precision and recall](https://devilsdev.github.io/rag-pipeline-utils/docs/Benchmarks#guardrail-accuracy), plus ACL filtering before anything reaches the model.
- **Ready for production.** Keyword and hybrid search, reranking (a local cross-encoder included), token budgets, timeouts and cancellation, retries, caching, and OpenTelemetry (or Langfuse) traces with the scores attached.
- **Connectors included.** OpenAI, Anthropic, Cohere, Ollama, pgvector, Qdrant, Pinecone and Weaviate, local embeddings and reranking with no API key, and [PDF, Word and HTML loaders](https://devilsdev.github.io/rag-pipeline-utils/docs/Usage#indexing-documents) (`loadDocuments`, or `rag-pipeline ingest`). Anything with an `embed()` or `generate()` method works too.
- **A real CLI.** `init`, `ingest`, `query` (vector, keyword or hybrid, with `--rerank`), `eval` and `serve`, against a local index, offline if you like.
- **Runs at the edge.** A `/edge` build for Cloudflare Workers, Vercel Edge and Deno, and on phones: the Ionic example runs it all on the device.
- **Talk to it from Claude.** `@devilsdev/rag-mcp-server` lets Claude search a folder of your docs, check its own answers and repair them.

## Take only what you need

The main package has everything. The smaller ones are there if install size matters (sizes are a clean `npm install`, without optional peers):

| Package                                                                                        | What you get                                             | Installed   |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------- |
| [`@devilsdev/rag-pipeline-utils`](https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils) | Everything, including the CLI                            | about 14 MB |
| [`@devilsdev/rag-core`](https://www.npmjs.com/package/@devilsdev/rag-core)                     | The pipeline, a built-in embedder, retrieval and caching | about 4 MB  |
| [`@devilsdev/rag-connectors`](https://www.npmjs.com/package/@devilsdev/rag-connectors)         | Model and vector store connectors                        | about 7 MB  |
| [`@devilsdev/rag-eval`](https://www.npmjs.com/package/@devilsdev/rag-eval)                     | Evaluation and answer checks                             | about 4 MB  |
| [`@devilsdev/rag-guardrails`](https://www.npmjs.com/package/@devilsdev/rag-guardrails)         | Injection detection, ACL filtering and PII redaction     | about 4 MB  |
| [`@devilsdev/rag-mcp-server`](https://www.npmjs.com/package/@devilsdev/rag-mcp-server)         | Search and check a folder of documents from Claude (MCP) | about 32 MB |
| [`create-rag-pipeline`](https://www.npmjs.com/package/create-rag-pipeline)                     | `npm create rag-pipeline`: Next.js, Mastra or Workers    | under 1 MB  |

## Go further

- [Use cases with runnable code](https://github.com/DevilsDev/rag-pipeline-utils#use-cases), most of them one click away on StackBlitz
- [Docs](https://devilsdev.github.io/rag-pipeline-utils/): guides, the API reference and the [CLI](https://devilsdev.github.io/rag-pipeline-utils/docs/CLI)
- [How it compares](https://devilsdev.github.io/rag-pipeline-utils/docs/Comparison) with LangChain.js, Mastra and the AI SDK
- [Examples](https://github.com/DevilsDev/rag-pipeline-utils/tree/main/examples) and the [changelog](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/CHANGELOG.md)

Found a bug or have an idea? [Open an issue](https://github.com/DevilsDev/rag-pipeline-utils/issues). A star on [GitHub](https://github.com/DevilsDev/rag-pipeline-utils) helps other devs find it.

Published from GitHub Actions with npm provenance. Security reports: see [SECURITY.md](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/SECURITY.md). [MIT](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/LICENSE) licensed.

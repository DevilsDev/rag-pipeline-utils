---
sidebar_position: 1
description: RAG for Node.js that tells you when your LLM is making things up. Check any answer against its sources with checkAnswer, or build the whole pipeline with createRagPipeline.
---

# Introduction

**@devilsdev/rag-pipeline-utils is RAG for Node.js that tells you when your LLM is making things up.**

It checks every sentence of an answer against the sources it was given, numbers, "not"s and conditions included, with no extra model calls. The answer can come from this library or from LangChain, Mastra, the AI SDK or LlamaIndex. If you want one, it also builds the pipeline: loaders, embedders, vector stores, rerankers, LLM connectors, citations, evaluation and guardrails.

```bash
npm install @devilsdev/rag-pipeline-utils
```

Node.js 22 or later. CommonJS, ESM and TypeScript types out of the box. If you only need the answer checks, `npm install @devilsdev/rag-eval` installs them alone (about 4 MB; see [Packages](./Packages.md)).

---

## Check an answer

Pass an answer and the sources it was given:

```javascript
const { checkAnswer } = require("@devilsdev/rag-pipeline-utils");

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
console.log(check.unsupported.length); // 2
```

Both sentences are caught. The first states the wrong number. The second drops the "with manager approval" its source requires, so it claims more than the source says. This runs locally, with no API key and nothing sent anywhere. Sources can be LangChain or LlamaIndex documents, plain strings or `{ id, content }` objects. To catch paraphrases, pass a `judge` and your LLM is asked about the sentences that failed on wording alone (see [Evaluation](./Evaluation.md#paraphrases-the-optional-llm-judge)).

Next steps:

- **Already using a framework?** [Integrations](./Integrations.md) covers the AI SDK middleware, Mastra scorers and guardrails, LangChain and the MCP server.
- **Want this in CI?** [Testing RAG in TypeScript](./Testing-RAG-TypeScript.md) adds typed matchers such as `toBeGroundedIn`, and a test set that fails the build when scores drop.

---

## Build a pipeline

No API key is needed for this one either. It uses the built-in TF-IDF `LocalEmbedder` and an in-memory store. Swap in `OpenAIConnector`, `AnthropicConnector`, `OllamaConnector` or any AI SDK model when you're ready.

```javascript
const {
  createRagPipeline,
  LocalEmbedder,
  MemoryRetriever,
} = require("@devilsdev/rag-pipeline-utils");

const docs = [
  {
    id: "vacation",
    content:
      "Full-time employees receive twenty days of paid vacation per year.",
  },
  {
    id: "remote",
    content: "Remote work is allowed two days per week with manager approval.",
  },
];

// Fit the offline embedder to your corpus and index the documents.
const embedder = new LocalEmbedder();
embedder.train(docs.map((doc) => doc.content));

const retriever = new MemoryRetriever();
await retriever.store(
  docs.map((doc) => ({ ...doc, vector: embedder.embed(doc.content) })),
);

const pipeline = createRagPipeline({ embedder, retriever /*, llm */ });
const result = await pipeline.run({
  query: "How many vacation days do I get?",
});

console.log(result.results?.[0]?.id); // "vacation"
console.log(result.answer); // null
```

Without an `llm` the pipeline is retrieval-only and `answer` is `null`. With one, `run({ query, options: { citations: true, evaluate: true } })` also returns per-sentence citations and groundedness, faithfulness and relevance scores. See [Usage](./Usage.md) for the full walkthrough.

## Start from a template

`npm create rag-pipeline` scaffolds a working app that answers from a folder of documents and checks every answer: Next.js with the AI SDK, a Mastra agent, or a Cloudflare Worker.

```bash
npm create rag-pipeline@latest my-app -- --template next
```

See [Starter templates](./Starter-Templates.md).

---

## What's in the box

### Answers you can check

- **`checkAnswer`**: sentence-level grounding for answers from any framework, with numeric, unit, negation and dropped-condition checks and an optional LLM judge
- **Citations**: per-sentence source attribution and hallucination reports (`CitationTracker`, `options.citations`)
- **Evaluation**: faithfulness, answer relevance, context precision, context recall and groundedness via `PipelineEvaluator`, the `compute*` functions and `rag-pipeline eval` in CI
- **Guardrails**: prompt-injection detection before retrieval, ACL, relevance and freshness filtering before generation, and PII and groundedness checks after (`GuardrailsPipeline`)

### The pipeline

- **`createRagPipeline`**: embed, retrieve, filter, rerank and generate with any components that implement the stage contracts
- **Connectors**: OpenAI, Anthropic, Cohere and Ollama, any AI SDK model (`createAiSdkAdapter`), and an offline TF-IDF `LocalEmbedder`
- **Retrieval**: hybrid BM25 and vector search with reciprocal rank fusion, scoring, embedding, local cross-encoder and cascade rerankers, GraphRAG, and agentic RAG (query planning, iterative retrieval, self-critique)
- **Chunking**: sentence, fixed-size, recursive, semantic, structure-aware and Markdown by heading

### Production behaviour

- **Cancellation**: `options.signal` (an `AbortSignal`) and `options.timeout` reach every built-in connector and reranker
- **Streaming**: token streams, with citations and evaluation delivered in the final chunk
- **Caching, cost and tracing**: pipeline cache, `CostTracker` and `TokenBudget` with pricing provenance, `ExecutionTracer`, metrics and OpenTelemetry spans
- **Audit logging**: `AuditLogger` with optional field encryption and HMAC integrity checks
- **Runtimes**: Node.js, Cloudflare Workers, and Vercel Edge, Deno and Netlify through the `/edge` entry

### Tools

- **CLI**: build a local index from Markdown, HTML, CSV and text files, query it, serve it, evaluate test sets and diagnose configuration (`doctor`)
- **MCP**: `MCPServer` and [`@devilsdev/rag-mcp-server`](./Integrations.md#mcp-server-for-claude-and-other-mcp-clients) serve a search tool to Claude and other MCP clients
- **Plugins**: write your own component as a plain object with its stage's method, or install one with `rag-pipeline hub`

---

## Core components

Each stage is a plugin that implements one contract method: loader `load()`, embedder `embed()` (optionally `embedQuery()`), retriever `store()` and `retrieve()`, llm `generate()` (optionally `generateStream()`), reranker `rerank()`. Built-in implementations:

| Stage     | Library classes                                                                                                                                             | `.ragrc.json` names (CLI)                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Loader    | (bring your own)                                                                                                                                            | `auto` (.md, .html, .csv, .txt; .pdf and .docx from 4.1)             |
| Embedder  | `LocalEmbedder`, `OpenAIConnector`, `OllamaConnector`, `CohereConnector`                                                                                    | `local`, `openai`, `ollama`, `cohere`                                |
| Retriever | `MemoryRetriever`, `FileVectorStore`, `HybridRetriever`, `GraphRetriever`, `PgVectorRetriever`, `QdrantRetriever`, `PineconeRetriever`, `WeaviateRetriever` | `memory`, `file-store`, `pgvector`, `qdrant`, `pinecone`, `weaviate` |
| LLM       | `OpenAIConnector`, `AnthropicConnector`, `OllamaConnector`                                                                                                  | `openai`, `anthropic`, `ollama`, `router`                            |
| Reranker  | `ScoringReranker`, `EmbeddingReranker`, `CrossEncoderReranker`, `CascadeReranker`, `CohereConnector`                                                        | `scoring`, `cross-encoder`                                           |

Qdrant (`QdrantRetriever`), Pinecone (`PineconeRetriever`), Weaviate (`WeaviateRetriever`, 3.7.0) and PostgreSQL with pgvector (`PgVectorRetriever`, needs `npm install pg`) are built in. Connect other vector databases (Chroma and others) with a custom retriever plugin (see [Plugins](./Plugins.md)).

PostgreSQL with pgvector needs `npm install pg`, and `OpenAIConnector` needs `npm install openai`. Connect other vector databases (Chroma and others) with a custom retriever plugin (see [Plugins](./Plugins.md)). The [Architecture](./Architecture.md) page shows how the pieces fit together.

---

## Command line

```bash
# Install in your project, with the OpenAI SDK the openai template uses
npm install --save-dev @devilsdev/rag-pipeline-utils openai

# Write .ragrc.json in the current directory (OpenAI embeddings and LLM)
npx rag-pipeline init --no-interactive --template openai

# Ingest documents (.md, .csv, .txt; .html needs `npm install jsdom`,
# .pdf and .docx need `npm install unpdf mammoth`)
npx rag-pipeline ingest ./docs

# Query your knowledge base
npx rag-pipeline query "What is the plugin architecture?"

# Serve the pipeline as a local HTTP API (GET /health, POST /query)
npx rag-pipeline serve --port 3000
```

Evaluate a test set from the command line with `rag-pipeline eval <dataset>`
(it exits 1 on failures, low scores or regressions) and create one with
`rag-pipeline generate-dataset`; in code, use `PipelineEvaluator`. See
[Evaluation](./Evaluation.md). The full command list is in the
[CLI Reference](./CLI.md).

---

## New in 4.7

- **Tables from CSV, Word, PDF and HTML files keep their columns** (4.7.2), so an amount from the wrong column is unsupported. Ingest these files again after upgrading.
- **A kept PDF page can be tied to its text** (4.7.2): `keepPages` stops approving a page that has changed. See the [CLI Reference](./CLI.md).
- **Each amount is tied to its policy and coverage** (4.7.1), also when a heading or a Markdown table names them. An answer that passed on 4.7.0 can fail. See [Evaluation](./Evaluation.md).
- **A wrong "not covered" is flagged, and more correct ones pass** with `allowAbstention`. Some wrong ones still pass: see the error rates in [Benchmarks](./Benchmarks.md).
- **A scan hidden by its header is reported**: `ingest` lists a page when an image covers much of it and its only text is in the header or footer. See the [CLI Reference](./CLI.md).
- **4.6** marks the PDF pages you kept (`kept: true`), tells blank pages from scans, and makes `dag.resume()` skip finished nodes and reject when a node fails.
- **4.5** added `ingest.keepPages` for short pages that are complete, and flags a number that belongs to something else in the sources. An answer that passed on 4.4 can fail. See [Evaluation](./Evaluation.md).
- **4.4** added the 50-character page floor (`--min-page-chars`) and a line per PDF page in `ingest --dry-run`.
- **4.3** added `allowFraming`, `loadDocuments()` for PDF, Word and HTML files, and the `sourceIds` check in `rag-pipeline eval`.

Upgrading from 3.x? 4.0 removed only what 3.x deprecated: see [Upgrading to v4.0.0](./Migration.md#upgrading-to-v400). Full details are in the [changelog](./Changelog.md).

## Experimental modules

SSO, multi-tenancy, data governance, plugin sandboxing and plugin certification classes are simulated or incomplete. They are exported from `@devilsdev/rag-pipeline-utils/experimental`. See [Experimental modules](./Experimental.md).

---

## Community and support

- **Source and issues**: [GitHub](https://github.com/DevilsDev/rag-pipeline-utils) and [GitHub Issues](https://github.com/DevilsDev/rag-pipeline-utils/issues)
- **Questions**: [GitHub Discussions](https://github.com/DevilsDev/rag-pipeline-utils/discussions)
- **Package**: [@devilsdev/rag-pipeline-utils on npm](https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils)
- **Contributing**: see the [Contributing Guide](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/docs/CONTRIBUTING.md) for the development setup, tests, plugins and pull requests

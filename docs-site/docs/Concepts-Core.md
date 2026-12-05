---
id: Concepts-Core
title: "Core: pipeline and contracts"
sidebar_label: Core
description: The pipeline orchestrator, plugin registry, and primitive contracts. The minimal surface you need to run a RAG query end-to-end.
---

# Concept: rag-core

The framework is internally organized around four conceptual modules.
**rag-core** is the orchestrator and contract layer — the pieces every
pipeline needs, regardless of which connectors, evaluators, or
guardrails you bolt on top.

> **Concepts and packages.**
> Since 3.2.0 each conceptual module is also an npm package:
> `@devilsdev/rag-core`, `rag-connectors`, `rag-eval` and `rag-guardrails`.
> The full package, `@devilsdev/rag-pipeline-utils`, re-exports all four, and
> they share the same objects. See [Packages](./Packages) for what each one
> installs. The concepts describe **what code is responsible for what** so
> you can reason about blast radius, security review scope, and dependency
> footprint.

## What's in rag-core

The table lists what is part of the core. `@devilsdev/rag-core` exports the factory and its building blocks (the retrieval, reranking, cache and cost classes are listed in [Packages](./Packages)); `pluginRegistry`, the contract files and `logger` come with the full package.

| Surface                                                                                         | Purpose                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createRagPipeline({ loader, embedder, retriever, llm, reranker, registry, cache, telemetry })` | The factory. Wires the components into a runnable pipeline and returns `{ run, cleanup, cacheStats }`; `cache` is described in [Caching](./Caching) and `telemetry` in [Observability](./Observability#opentelemetry). |
| `run({ query, queryVector, options })`                                                          | The main execution entry point. Resolves `{ success, query, results, answer, citations?, evaluation? }`; failures, timeouts and aborts resolve `{ success: false, error }`.                                            |
| `pluginRegistry`                                                                                | Holds registered loader, embedder, retriever, reranker, LLM and evaluator plugins by name. Validates them against the contract schemas in `contracts/`.                                                                |
| Plugin contracts                                                                                | JSON files in `contracts/` that define the required methods for each plugin type.                                                                                                                                      |
| Cancellation                                                                                    | Each run creates an `AbortController`; its signal reaches every component call. `options.signal` lets callers cancel and `options.timeout` aborts the run.                                                             |
| `retry` / `withRetry`                                                                           | Retry helpers with backoff for your own components (the built-in connectors already retry transient failures).                                                                                                         |
| `logger`                                                                                        | `pino`-based structured logger.                                                                                                                                                                                        |

## Minimum viable pipeline

```js
import {
  createRagPipeline,
  MemoryRetriever,
  OpenAIConnector,
} from "@devilsdev/rag-pipeline-utils";

const openai = new OpenAIConnector({ apiKey: process.env.OPENAI_API_KEY });

const pipeline = createRagPipeline({
  embedder: openai, // embeds the query for vector search
  retriever: new MemoryRetriever(), // populate with retriever.store([...])
  llm: openai,
});
// OpenAIConnector needs the OpenAI SDK: npm install openai

const result = await pipeline.run({ query: "What does X do?" });
```

That's it. No evaluation, no guardrails, no GraphRAG — just retrieval
and generation. Add layers as needed.

## Chunking Markdown along its headings

> **Coming in 4.1.0.**

`chunkMarkdown()` splits Markdown at its headings, so a chunk never mixes two sections, and starts each chunk with the headings above it. A chunk retrieved on its own still says what it is about: "Tell your manager on the first day" arrives as part of `# Leave policy` / `## Sick leave`. Each result also lists those headings, for citations or filters.

```js
import { chunkMarkdown } from "@devilsdev/rag-pipeline-utils";

const chunks = chunkMarkdown(
  [
    "# Leave policy",
    "",
    "## Vacation",
    "",
    "| Country | Days |",
    "| ------- | ---- |",
    "| Canada  | 20   |",
    "",
    "## Sick leave",
    "",
    "Tell your manager on the first day.",
  ].join("\n"),
  { chunkSize: 1000 },
);

chunks[1].text; // "# Leave policy\n## Sick leave\n\nTell your manager on the first day."
chunks[1].headings; // ["Leave policy", "Sick leave"]
```

- Fenced code blocks and tables stay whole when they fit. A longer table is cut between rows and every piece repeats the header row; a longer code block is cut between lines and every piece keeps its fences. Text is cut at paragraph, line, sentence and word breaks.
- `chunkSize` (default 1000 characters) includes the headings. When the headings would take more than half of it, only the nearest heading is repeated.
- A `#` line inside a code block is not a heading, setext headings (underlined with `===` or `---`) are, and YAML front matter is dropped.
- Options: `includeHeadings: false` keeps the headings out of the text (they stay in `headings`), and `decodeEntities: true` turns `&amp;` and the like into characters outside code.
- The same chunking is the `markdown` strategy of `ChunkingEngine`, which returns the texts: `new ChunkingEngine({ strategy: "markdown" })`.
- `rag-pipeline ingest` chunks `.md` and `.markdown` files this way, with chunks of up to 1000 characters.

## When to extend rag-core

You're operating in **rag-core** territory when you:

- Build a custom plugin (loader, embedder, retriever, reranker, LLM)
- Configure run behaviour (`topK`, `timeout`, cancellation via `signal`,
  streaming, the `filterResults` hook)
- Tune logging, observability, correlation tracking
- Need to compose multiple pipelines (e.g. a planner + executor pattern)

## When to leave rag-core alone

You **don't** need to touch rag-core internals when you:

- Swap providers — that's [rag-connectors](./Concepts-Connectors)
- Add quality scoring — that's [rag-eval](./Concepts-Evaluation)
- Add safety filters — that's [rag-guardrails](./Concepts-Guardrails)

## Stability

Everything documented in the [API reference](./API-Reference) under
"Core" is stable per the [SEMVER policy](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/SEMVER.md).

Internal modules (plugin registry private methods, CLI internals, etc.)
may change in patch releases. Experimental modules (see
[Experimental](./Experimental)) are not covered by SEMVER.

## Related

- [Architecture](./Architecture) — the deeper reference on how these
  pieces fit together
- [Plugins](./Plugins) — building custom plugins against the contracts
- [API reference](./API-Reference) — full export list

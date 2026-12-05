# Architecture

This guide outlines the internal architecture of @devilsdev/rag-pipeline-utils: the pipeline factory, the plugin contracts and registry, the guardrails, and how the CLI builds on them. Understanding it helps when you extend the system, write custom plugins or tune performance.

---

## System Architecture Overview

### **High-Level Component Diagram**

```mermaid
graph TB
    subgraph "Application Layer"
        CLI[CLI: rag-pipeline]
        API[Programmatic API]
        Serve[serve / DevServer]
    end

    subgraph "Core Pipeline"
        Factory[createRagPipeline]
        Registry[pluginRegistry]
        Guardrails[GuardrailsPipeline]
    end

    subgraph "Components"
        Loaders[Loaders]
        Embedders[Embedders]
        Retrievers[Retrievers / Vector Stores]
        Rerankers[Rerankers]
        LLMs[LLMs]
    end

    subgraph "Quality and Observability"
        Check[checkAnswer]
        Citations[CitationTracker]
        Evaluator[PipelineEvaluator]
        Tracing[ExecutionTracer / metrics]
    end

    Other["Answers from LangChain, Mastra, AI SDK, LlamaIndex"]

    CLI --> Factory
    API --> Factory
    API --> Guardrails
    Serve --> Factory
    Guardrails --> Factory

    Factory --> Registry
    Registry --> Loaders
    Registry --> Embedders
    Registry --> Retrievers
    Registry --> Rerankers
    Registry --> LLMs

    Factory --> Citations
    Factory --> Evaluator
    Tracing --> Factory
    Other --> Check
    API --> Check
    Check --> Citations
    Check --> Evaluator
```

`checkAnswer` sits outside the pipeline on purpose: it takes an answer and the sources it was given, from this library or any other, and runs the same `CitationTracker` and `PipelineEvaluator` checks the pipeline uses.

### **Entry points and packages**

| Import                                       | What it is for                                                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `@devilsdev/rag-pipeline-utils`              | Everything supported: the pipeline, connectors, checks, guardrails, loaders, configuration and observability                        |
| `@devilsdev/rag-pipeline-utils/testing`      | Test helpers: `createTestPipeline`, `HashEmbedder`, `EchoLLM`, fixtures, contract tests and the `toBeGroundedIn` family of matchers |
| `@devilsdev/rag-pipeline-utils/edge`         | The library without Node.js modules, for Vercel Edge, Cloudflare Workers without `nodejs_compat`, Deno and Netlify Edge             |
| `@devilsdev/rag-pipeline-utils/experimental` | Simulated or incomplete modules, not covered by SemVer (see [Experimental modules](#experimental-modules))                          |
| `rag-pipeline` (bin)                         | The CLI                                                                                                                             |

The same code is also published as four smaller packages that share the same objects: `@devilsdev/rag-core` (the pipeline and contracts), `rag-connectors`, `rag-eval` (`checkAnswer`, citations, metrics) and `rag-guardrails`. See [Packages](./Packages.md). `@devilsdev/rag-mcp-server` serves a pipeline to MCP clients, and `create-rag-pipeline` scaffolds the starter templates.

### **Data Flow Architecture**

The library pipeline (`createRagPipeline`) handles the query path. Ingestion is done by the CLI (`rag-pipeline ingest`) or by your own code calling the embedder and the retriever's `store()`.

```mermaid
sequenceDiagram
    participant U as User
    participant P as Pipeline
    participant L as Loader
    participant E as Embedder
    participant R as Retriever
    participant Re as Reranker
    participant LLM as Language Model

    Note over U,LLM: Ingestion (CLI ingest or your code)
    U->>L: load(path)
    L->>U: chunks[]
    U->>E: embed(chunk)
    E->>U: vector
    U->>R: store([{ id, vector, content, metadata }])

    Note over U,LLM: Query: run({ query, options })
    U->>P: run({ query, options })
    P->>E: embedQuery(query, { signal })
    E->>P: queryVector
    P->>R: retrieve({ query, queryVector, topK, signal })
    R->>P: docs[]
    P->>P: options.filterResults(docs)
    P->>Re: rerank(query, docs, { topK, signal })
    Re->>P: ranked docs[]
    P->>LLM: generate(query, docs, { ...options, signal })
    LLM->>P: answer
    P->>U: { success, query, results, answer, citations?, evaluation? }
```

---

## Plugin System

### **Plugin Registry**

`pluginRegistry` (exported singleton) maps a stage and a name to a component, so pipelines and `.ragrc.json` files can refer to plugins by name:

```javascript no-run
import {
  pluginRegistry,
  createRagPipeline,
} from "@devilsdev/rag-pipeline-utils";

const myEmbedder = {
  metadata: { name: "my-embedder", version: "1.0.0", type: "embedder" },
  async embed(text, { signal } = {}) {
    // return number[]
  },
};

await pluginRegistry.register("embedder", "my-embedder", myEmbedder);

const pipeline = createRagPipeline({
  embedder: "my-embedder", // resolved from pluginRegistry
  retriever,
  llm,
});
```

- `register(category, name, impl, manifest?, { content }?)` is asynchronous. Categories are `loader`, `embedder`, `retriever`, `llm` and `reranker`.
- The implementation must carry `metadata: { name, version, type }` (with `type` equal to the category) and the methods of the stage contract, otherwise registration throws.
- If a signed manifest is supplied, its Ed25519 signature (and `contentDigest`, if present) is verified before registration. Verification is on and fails closed when `NODE_ENV=production`; the trust store is empty by default. See the [Security guide](./Security.md#plugin-signature-verification).
- `get(category, name)` and `list(category)` look plugins up.

### **Plugin Contract System**

Each stage has a JSON contract under `contracts/` listing its required methods:

| Stage       | Required methods        | Called by the pipeline as                                                                                  |
| ----------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| `loader`    | `load()`                | `loader.load()` at the start of a run (if a loader is configured)                                          |
| `embedder`  | `embed()`               | `embedder.embedQuery(query, { signal })` if present, else `embedder.embed(query, { signal })`              |
| `retriever` | `store()`, `retrieve()` | `retriever.retrieve({ query, queryVector, topK, signal })`                                                 |
| `reranker`  | `rerank()`              | `reranker.rerank(query, docs, { topK, signal })`                                                           |
| `llm`       | `generate()`            | `llm.generate(query, docs, { ...options, signal })`; `generateStream()` is used for streaming when present |

Components that ignore `signal` still work: on abort the run settles anyway and no later stage starts.

### **Configuration-driven components (CLI)**

The CLI reads `.ragrc.json` pipeline entries `{ stage, name, config }`. A name resolves to a built-in component (for example `local`, `openai`, `ollama`, `cohere` embedders; `file-store`, `memory`, `pgvector`, `qdrant`, `pinecone` and `weaviate` retrievers; `openai`, `anthropic`, `ollama` LLMs and the `router` LLM, which picks among other LLM entries; `scoring` reranker), to a custom module listed under `plugins`, or to a plugin registered on `pluginRegistry`. See the [CLI reference](./CLI.md).

---

## Pipeline Factory Pattern

`createRagPipeline({ loader, embedder, retriever, llm, reranker, registry, cache, telemetry })` returns `{ run, cleanup, cacheStats }`; `cache` enables the pipeline cache (see [Caching](./Caching.md)) and `telemetry` records OpenTelemetry spans (see [Observability](./Observability.md#opentelemetry)). Each component may be an instance or a name resolved from `registry` (default: the exported `pluginRegistry`).

`run({ query, queryVector, options })` performs, in order:

1. `loader.load()` if a loader is configured.
2. Query embedding with the embedder, unless `queryVector` is given.
3. `retriever.retrieve({ query, queryVector, topK, signal })` (`topK` defaults to 3).
4. `options.filterResults(docs)`, a hook that runs before anything downstream (including the LLM) sees the documents. `GuardrailsPipeline` uses it for the retrieval guard.
5. `reranker.rerank(query, docs, { topK, signal })` if a reranker is configured.
6. `llm.generate(query, docs, { ...options, signal })`. Without an llm the pipeline is retrieval-only and returns `answer: null`.
7. Citations (`options.citations`) and evaluation (`options.evaluate`, with `referenceAnswer` for context recall).

Run options also include `timeout` (ms, resolves `{ success: false, error: 'Execution timeout' }`), `signal` (caller cancellation, resolves `'Execution aborted'`) and `stream`. With `stream` plus `citations` or `evaluate`, the stream ends with one `{ token: '', done: true, citations, evaluation }` chunk.

---

## Design principles

The library follows the SOLID principles. Each one shows up as something you can do with it:

- **Single responsibility: each stage has one contract method.** A loader loads, an embedder embeds, a retriever stores and retrieves, an LLM generates. The [contract table](#plugin-contract-system) is the whole interface.
- **Open for extension, closed for modification: add behaviour by wrapping.** There is no middleware stack to edit. `GuardrailsPipeline`, `CostTracker.wrap()` and `ExecutionTracer.trace()` each wrap a pipeline and return something with the same `run()`.
- **Substitution: swap a component without touching the rest.** Moving from the in-memory store to Qdrant changes one line:

  ```diff
  - const retriever = new MemoryRetriever();
  + const retriever = new QdrantRetriever({ url: process.env.QDRANT_URL });
    const pipeline = createRagPipeline({ embedder, retriever, llm });
  ```

- **Interface segregation: a component implements only its stage.** A custom embedder is an object with `metadata` and `embed()`. It never sees retriever or LLM methods.
- **Dependency inversion: everything depends on the contracts, not on each other.** The pipeline takes instances or names resolved from `pluginRegistry`, and `.ragrc.json` chooses them for the CLI. `checkAnswer` doesn't depend on the pipeline at all, which is why it works on answers from any framework. In tests, `@devilsdev/rag-pipeline-utils/testing` swaps in `HashEmbedder` and `EchoLLM` the same way.

A few more rules hold everywhere:

- **Cancellable by design**: every run has an `AbortSignal` that reaches every component call.
- **Results, not exceptions**: `run()` resolves `{ success: false, error }` on failure, timeout or abort.
- **Fail fast**: plugin contracts and configuration are validated when they're registered or loaded, with error messages that name what's missing.

---

## Cross-cutting Concerns

There is no middleware stack. Cross-cutting behaviour is added by wrapping the pipeline or the components:

- **Guardrails**: `GuardrailsPipeline` wraps any object with a `run()` method (see [Guardrails](#guardrails)).
- **Retries**: built-in connectors retry transient failures (network errors, 408/409/425/429/5xx) with exponential backoff, jitter and `Retry-After`. `retry` / `withRetry` are exported for your own components.
- **Cost**: `CostTracker` wraps a pipeline and records token usage and cost; `CostCalculator` exposes pricing provenance (`PRICING_METADATA`).
- **Tracing**: `ExecutionTracer` wraps a pipeline and records per-run traces; `TraceInspector` analyses them.
- **Caching**: `createRagPipeline({ cache })` caches query embeddings, retrieval results and answers (see [Caching](./Caching.md)); `EmbeddingReranker` keeps an LRU cache of document embeddings (`cacheSize`).

---

## Event System & Observability

Several classes are `EventEmitter`s and report what they do: `PipelineEvaluator` emits `evaluated`, the guards emit `checked` / `filtered`, `GuardrailsPipeline` emits `preRetrieval`, and `DevServer` / `HotReloadManager` emit reload events. The `metrics` export provides `Counter`, `Histogram`, `Gauge`, `MetricsRegistry` and a `pipelineMetrics` instance; `eventLogger` provides `PipelineEventLogger`. `MetricsAggregator` and `DashboardGenerator` turn recorded metrics into a self-contained HTML dashboard. See [Observability](./Observability.md).

---

## Security Architecture

### **Plugins run in-process**

Plugins run in the same Node.js process with your permissions; there is no working sandbox (`PluginSandbox` is experimental and non-functional). Trust is established before code runs: signed manifests with a `contentDigest`, and, for `rag-pipeline hub install`, a static security scan and a contract check in a separate process.

### **Configuration Security**

- API keys come from environment variables (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `COHERE_API_KEY`) or explicit options; a call without a key fails fast with `MISSING_API_KEY`.
- `.ragrc.json` is validated against a schema; `rag-pipeline validate` and `doctor` report unknown components, missing stages and missing API keys.

### **Untrusted retrieved content**

Built-in LLM connectors put retrieved context in the user message as delimited, untrusted reference data, never in the system role, and tell the model to treat it as data. `RetrievalGuard` can scan retrieved documents for indirect prompt injection (`detectInjection: true`).

### **Network Security**

- Built-in cloud connectors call HTTPS APIs.
- `DevServer` / `rag-pipeline serve` bind to `127.0.0.1` by default, accept JSON only with a 64 KB body limit, send no CORS headers and require a loopback `Host` header while bound to loopback.

---

## Experimental Modules

Some classes are simulations or incomplete: `ModelTrainingOrchestrator`, `FederatedLearningCoordinator`, `MultiModalProcessor`, `AdaptiveRetrievalEngine`, the SSO providers (`SSOManager`, `SAMLProvider`, `OAuth2Provider`, `OIDCProvider`, `ActiveDirectoryProvider`), `TenantManager`, `ResourceMonitor`, `DataGovernanceManager` / `DataGovernance`, `PluginSandbox` and `PluginCertification`. They are exported only from `@devilsdev/rag-pipeline-utils/experimental`, not from the main entry. They are not part of the architecture described on this page; see [Experimental](./Experimental.md) for what each one really does.

---

## Developer Tools

### **CLI Doctor Diagnostics**

`rag-pipeline doctor` checks configuration, plugins, dependencies, performance, security and environment, and exits 1 on errors. `--auto-fix` fixes what it can (npm install, file permissions) and `--report <path>` saves a JSON report.

### **Plugin Hub**

`rag-pipeline hub` (alias `plugin`) installs plugins from a local directory, `.tgz`, single `.js` file, `npm:<package>` or a registry, lists the plugins registered in the config, and scores a local plugin with `hub certify check <path>`. There is no default registry; registry operations need `--registry <url>` or `RAG_PLUGIN_REGISTRY`. `PluginHub.installPlugin()` uses the same installer.

---

## Pipeline Flow

The ingestion and query paths end to end, with the guardrails in place:

```
Ingestion:  Documents → Loader (chunks) → Embedder → Retriever.store() (e.g. FileVectorStore)
```

```
Query:      PreRetrievalGuard → Embedder → Retriever → RetrievalGuard (filterResults) → Reranker → LLM
            → PostGenerationGuard → CitationTracker / PipelineEvaluator → Result
```

**Ingestion path**: `rag-pipeline ingest` loads files, splits them into chunks, embeds each chunk and stores it in the configured retriever (by default a `FileVectorStore` at `.rag/index.json`). Re-ingesting a source replaces its previous chunks; corpus-fitted embedders such as `LocalEmbedder` are retrained and the index re-embedded.

### **Guardrails**

`GuardrailsPipeline` wraps the pipeline rather than living inside it:

1. **Pre-retrieval**: `PreRetrievalGuard.check(query)` validates length and topics and detects prompt injection on normalised text. The query is never rewritten; in strict mode a failed check returns `{ success: false }` before anything is retrieved.
2. **Retrieval**: `RetrievalGuard.filter(docs, context)` is passed to the pipeline as `options.filterResults`, so it runs after retrieval and **before generation**. It applies the relevance threshold, freshness, ACL (`enforceACL` fails closed without `context.userPermissions`) and the optional injection scan. Removed documents are reported by id only.
3. **Post-generation**: `PostGenerationGuard` checks the answer for PII, groundedness and length. PII is also redacted in citations and evaluation details; strict-mode blocks never return the raw answer.

**Query path**: the embedder turns the query into a vector, the retriever returns candidates (a `HybridRetriever` merges vector and BM25 results with Reciprocal Rank Fusion), the guard filters them, the reranker reorders them and the LLM generates the answer. `CitationTracker` maps each answer sentence to supporting documents and `PipelineEvaluator` computes faithfulness, relevance, context precision, context recall (only with a reference answer) and groundedness. Grounding is lexical plus a numeric-consistency check. `AgenticPipeline` adds query planning (`QueryPlanner`, optionally LLM-proposed sub-queries), iterative retrieval and self-critique on top of the same components, and propagates the run's `signal`.

### **GraphRAG Architecture**

GraphRAG adds a knowledge-graph layer on top of the standard vector retrieval pipeline:

- **KnowledgeGraph**: Stores entities and the relationships between them as a directed graph.
- **EntityExtractor**: Finds entities in source documents using heuristic, pattern-based extraction.
- **GraphRetriever**: Combines graph traversal with text overlap. Given a query, it identifies relevant entities, traverses their relationships and scores documents by entity and text weights.

```javascript no-run
import { GraphRetriever } from "@devilsdev/rag-pipeline-utils";

const retriever = new GraphRetriever({ traversalDepth: 2 });
await retriever.store(docs); // [{ id, content, metadata? }]
const results = await retriever.retrieve({
  query: "Who founded Acme?",
  topK: 5,
});
```

---

_Continue to [Usage](./Usage.md) for practical implementation examples, or explore [Plugins](./Plugins.md) to learn about creating custom components._

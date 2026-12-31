# Usage Guide

This guide covers how to use **@devilsdev/rag-pipeline-utils** programmatically via the JavaScript/TypeScript API and through the command-line interface.

---

## Installation

### **NPM Installation**

```bash
npm install @devilsdev/rag-pipeline-utils
```

yarn and pnpm work the same way. Some components need an extra package, installed only if you use them:

| Package  | Needed for                                   |
| -------- | -------------------------------------------- |
| `openai` | `OpenAIConnector`                            |
| `pg`     | `PgVectorRetriever`                          |
| `jsdom`  | Loading `.html` and `.htm` files (since 4.0) |

Without them, the component fails with an error that names the package to install. For the CLI alone, `npx rag-pipeline` runs it from your project.

### **System Requirements**

- **Node.js**: 22 or later
- **Memory**: depends on corpus size; the in-memory and file-based retrievers keep the index in memory while running
- **Storage**: varies with the vector store and document size

### **Environment Setup**

The built-in connectors read their API key from the environment when they are constructed (or from an `apiKey` option). Calls without a key fail fast with `MISSING_API_KEY`.

```bash
# OpenAI (OpenAIConnector)
OPENAI_API_KEY=your_openai_api_key_here

# Anthropic (AnthropicConnector, optional)
ANTHROPIC_API_KEY=your_anthropic_api_key

# Cohere (CohereConnector, optional)
COHERE_API_KEY=your_cohere_api_key
```

`OllamaConnector` and `LocalEmbedder` need no API key.

---

## Programmatic API Usage

### **Basic Pipeline Setup**

`createRagPipeline` takes component instances (or names registered on `pluginRegistry`) for the stages `loader`, `embedder`, `retriever`, `llm` and `reranker`, plus an optional `registry`. It returns `{ run, cleanup, cacheStats }`; `cacheStats()` returns the cache's hits and misses per layer, or `null` without the `cache` option.

```javascript
const {
  createRagPipeline,
  OpenAIConnector,
  MemoryRetriever,
} = require("@devilsdev/rag-pipeline-utils");

const openai = new OpenAIConnector({
  model: "gpt-4o-mini",
  embeddingModel: "text-embedding-3-small",
  temperature: 0.1,
});
const retriever = new MemoryRetriever();

// Index a few documents (vectors must come from the same embedder)
const docs = [
  {
    id: "1",
    content: "Plugins implement one stage method, such as generate().",
  },
  { id: "2", content: "Register plugins with pluginRegistry.register()." },
];
await retriever.store(
  await Promise.all(
    docs.map(async (d) => ({ ...d, vector: await openai.embed(d.content) })),
  ),
);

// The embedder turns each query into a queryVector for the retriever
const pipeline = createRagPipeline({
  embedder: openai,
  retriever,
  llm: openai,
});

const response = await pipeline.run({
  query: "How do I implement custom plugins in the RAG pipeline?",
});

if (response.success) {
  console.log("Answer:", response.answer);
  console.log("Sources:", response.results.length);
} else {
  console.error("Pipeline error:", response.error);
}
```

`run()` resolves `{ success: false, error }` instead of throwing when a stage fails, times out or is aborted. In TypeScript, `answer`, `results`, `citations` and `evaluation` are optional on `PipelineRunResult` for that reason: check `result.success` first, or read them as `result.results?.[0]`.

### **Advanced Configuration Examples**

#### **Multi-Provider Setup**

```javascript
const {
  createRagPipeline,
  OpenAIConnector,
  AnthropicConnector,
  CohereConnector,
  MemoryRetriever,
} = require("@devilsdev/rag-pipeline-utils");

const pipeline = createRagPipeline({
  embedder: new OpenAIConnector({ embeddingModel: "text-embedding-3-large" }),
  retriever: new MemoryRetriever(),
  reranker: new CohereConnector({ rerankModel: "rerank-english-v3.0" }),
  llm: new AnthropicConnector({ maxTokens: 4096 }),
});
```

#### **Local-First Setup**

```javascript no-run
const {
  createRagPipeline,
  LocalEmbedder,
  MemoryRetriever,
  OllamaConnector,
} = require("@devilsdev/rag-pipeline-utils");

const embedder = new LocalEmbedder(); // TF-IDF, no network
embedder.train(corpus); // array of strings or { content } objects

const pipeline = createRagPipeline({
  embedder,
  retriever: new MemoryRetriever(),
  llm: new OllamaConnector({
    baseURL: "http://localhost:11434",
    model: "llama3",
    temperature: 0.2,
  }),
});
```

For an index that persists to disk, use `FileVectorStore` as the retriever (see the [API Reference](./API-Reference.md)).

---

## Pipeline Methods & Operations

### **Indexing Documents**

The pipeline object only exposes `run()`, `cleanup()` and `cacheStats()`; there is no separate ingest method. Index documents by embedding them and calling your retriever's `store()` (as in the example above), or use the CLI's `rag-pipeline ingest <path>`, which loads, embeds and stores files into a local `FileVectorStore` index.

To read files from code, `loadDocuments(path)` uses the CLI's own loaders and returns documents ready for `store()`, one per chunk:

```js no-run
import {
  createRagPipeline,
  loadDocuments,
  LocalEmbedder,
  MemoryRetriever,
} from "@devilsdev/rag-pipeline-utils";

// A file or a folder: .md, .txt and .csv as they are; .html needs
// `npm install jsdom`; .pdf and .docx need `npm install unpdf mammoth`.
const docs = await loadDocuments("./docs");
// [{ id: "docs/vacation.md#0", content: "...", metadata: { source: "docs/vacation.md", chunk: 0 } }, ...]

const embedder = new LocalEmbedder();
embedder.train(docs.map((doc) => doc.content));
const retriever = new MemoryRetriever();
await retriever.store(
  docs.map((doc) => ({ ...doc, vector: embedder.embed(doc.content) })),
);
const pipeline = createRagPipeline({ embedder, retriever });
```

Ids are `<source>#<chunk>`, with `source` relative to the working directory (or to `baseDir`: `loadDocuments("./docs", { baseDir })`), the same ids `rag-pipeline ingest` stores. So an eval case's `sourceIds: ["docs/vacation.md"]` matches them. PDF chunks also carry `metadata.page`. In a folder, `.pdf` and `.docx` files are skipped with one `RAG_SKIPPED_MISSING_PEER` warning per type when their parser isn't installed; an `.html` file without jsdom, or a single `.pdf` or `.docx` file without its parser, throws an error with code `MISSING_DEPENDENCY`. A file that can't be read throws an error that names it (`error.file`), and the page for a PDF page that failed (`error.page`). A PDF with pages that give no text, such as scanned pages, gets one `RAG_PAGES_WITHOUT_TEXT` warning (new in 4.3.3). It is a Node process warning, so by default Node prints it to stderr, and you can catch it:

```js
process.on("warning", (warning) => {
  if (warning.code === "RAG_PAGES_WITHOUT_TEXT") console.log(warning.message);
  // docs/scan.pdf: no text on pages 2-3 (2 of 3). Scanned pages have no text layer: …
});
```

The message names the file and the pages. `loadDocuments` doesn't return the pages as data. A blank page, with no text, image or drawing, is not in the warning (since 4.6.0), unless every page of the file is blank.

PDF pages with fewer than 50 characters of text, such as a scanned page that gives only a folio or a stamp, are left out too, with one `RAG_PAGES_LOW_TEXT` warning per file that gives each page's character count: run OCR on the file, then load it again. Pass `minPageChars` to set the floor, `0` to leave out only pages with no text:

```js no-run
import { loadDocuments } from "@devilsdev/rag-pipeline-utils";

const docs = await loadDocuments("./docs", { minPageChars: 20 });
// docs/scan.pdf: too little text on page 2 (1 of 5; under 20 characters: p.2 2), left out of the index. …
```

A scanned page can pass that floor because it has a long header and footer. Since 4.7.0, a page with images over a third of it or more, and fewer than 50 characters between its header and footer, is loaded with one `RAG_PAGES_LIKELY_SCAN` warning per file: its text is there, but what the image says is not. Run OCR on the file, then load it again, or list the page in `keepPages` when nothing is missing.

To load a page that is short but complete, and leave the other short pages out, list it in `keepPages` (new in 4.5.0), by the file's `metadata.source` and the page number counted from 1:

```js no-run
import { loadDocuments } from "@devilsdev/rag-pipeline-utils";

const docs = await loadDocuments("./docs", {
  keepPages: { "docs/handbook.pdf": [2] },
});
```

The chunks of a kept page have `kept: true` in their metadata, next to `page` (new in 4.6.0). To record why the page was kept, list it as an object, and its chunks carry the reason as `keptReason`:

```js no-run
import { loadDocuments } from "@devilsdev/rag-pipeline-utils";

const docs = await loadDocuments("./docs", {
  keepPages: {
    "docs/handbook.pdf": [{ page: 2, reason: "Section divider, checked" }],
  },
});
// metadata: { source: "docs/handbook.pdf", chunk: 1, page: 2, kept: true, keptReason: "Section divider, checked" }
```

A page number points at another page once the file changes. Add the page's `text` (coming in 4.7.2), and the page is kept only while it still says that:

```js no-run
import { loadDocuments } from "@devilsdev/rag-pipeline-utils";

const docs = await loadDocuments("./docs", {
  keepPages: {
    "docs/handbook.pdf": [
      { page: 2, reason: "Section divider, checked", text: "Part Two: Travel" },
    ],
  },
});
```

When the text is different, the approval is not used, and a `RAG_KEEP_PAGES_CHANGED` warning shows the old and the new text, and the page that has the approved text now. An entry without `text` works as before, by number alone, with a `RAG_KEEP_PAGES_NO_TEXT` warning that gives the entry to use instead.

When the file doesn't have a listed page, a `RAG_KEEP_PAGES_MISSING` warning says so.

A file keeps at most 1,000,000 characters of text; when a PDF passes that, its `RAG_PAGES_TRUNCATED` warning names the pages left out.

### **Querying & Response Generation**

```javascript
// Basic query
const response = await pipeline.run({ query: "What is RAG?" });
console.log(response.answer);

// Query with options
const detailed = await pipeline.run({
  query: "Explain the plugin architecture",
  options: {
    topK: 5,
    timeout: 10000, // resolves { success: false, error: 'Execution timeout' }
    citations: true,
    evaluate: true,
  },
});

console.log(detailed.answer, detailed.citations, detailed.evaluation);

// Streaming responses (resolves to an async iterable when stream: true)
const stream = await pipeline.run({
  query: "How do I optimize performance?",
  options: { stream: true, timeout: 60000 }, // the timeout covers the whole stream
});

if (stream.success === false) {
  // failed before streaming started (embedding, retrieval or the timeout)
  console.error(stream.error);
} else {
  try {
    for await (const chunk of stream) {
      if (!chunk.done) {
        process.stdout.write(chunk.token);
      }
    }
  } catch (error) {
    // failed while streaming: the model errored, or the run was aborted or timed out
    console.error(error.message);
  }
}
```

If the run fails before streaming starts, `run()` resolves `{ success: false, error }` instead of a stream. A failure after streaming has started makes the `for await` loop throw. `timeout` limits the whole run, the stream included: a stream still running when it elapses is aborted and iteration throws `Execution timeout`, so set it long enough for your longest answers.

A stream always ends with one done chunk, `{ token: '', done: true }`, which carries `results` (and `cache`, with caching on) as a non-streamed result does, and `citations` and `evaluation` when you ask for them.

The done chunk also carries `timing: { firstTokenMs, totalMs }`. `firstTokenMs` is the time to first token: how long after `run()` was called the first non-empty token arrived, retrieval and reranking included, so it is the wait your users see. It is `null` when the model produced no tokens. A non-streamed result carries `timing: { totalMs }`.

```javascript
for await (const chunk of stream) {
  if (chunk.done) {
    console.log(
      `first token ${chunk.timing.firstTokenMs} ms, total ${chunk.timing.totalMs} ms`,
    );
  }
}
```

Without an `llm`, the pipeline runs retrieval only and returns `answer: null`.

### **Cancellation**

Pass an `AbortSignal` as `options.signal`. Every component receives the run's signal, and no later stage starts after an abort.

```javascript
const controller = new AbortController();
setTimeout(() => controller.abort(), 2000);

const result = await pipeline.run({
  query: "Summarise the release notes",
  options: { signal: controller.signal },
});
// On abort: { success: false, error: 'Execution aborted' }
```

### **Pipeline Cleanup**

```javascript
pipeline.cleanup();
```

---

## Command Line Interface (CLI)

```bash
npm install -g @devilsdev/rag-pipeline-utils

rag-pipeline init                      # writes .ragrc.json
rag-pipeline ingest ./docs             # builds the local index
rag-pipeline query "What is the plugin architecture?"
rag-pipeline serve --port 3000         # local HTTP API (GET /health, POST /query)
rag-pipeline doctor                    # diagnose config, plugins and environment
```

See the [CLI Reference](./CLI.md) for every command and option.

---

## Configuration File (.ragrc.json)

The CLI reads its pipeline from `.ragrc.json`. Each entry names a built-in component or a custom plugin, with optional constructor `config`:

```json
{
  "namespace": "default",
  "pipeline": [
    { "stage": "loader", "name": "auto" },
    {
      "stage": "embedder",
      "name": "openai",
      "config": { "embeddingModel": "text-embedding-3-small" }
    },
    {
      "stage": "retriever",
      "name": "file-store",
      "config": { "path": ".rag/index.json" }
    },
    { "stage": "llm", "name": "my-llm", "config": { "temperature": 0.1 } }
  ],
  "plugins": {
    "llm": { "my-llm": "./plugins/my-llm.js" }
  }
}
```

Run `rag-pipeline info --plugins` to list the built-in names, and `rag-pipeline validate` to check that every entry resolves.

---

## Advanced Usage Patterns

### **Error Handling & Resilience**

`run()` does not throw for stage failures: check `success` and `error`. For your own code, `createError(code, context)` and `wrapError(error, code, context)` create errors with a `code` from `ERROR_CODES`, a formatted message and suggestions.

```javascript no-run
const {
  createError,
  wrapError,
  ERROR_CODES,
} = require("@devilsdev/rag-pipeline-utils");

const response = await pipeline.run({ query: "Complex query" });
if (!response.success) {
  throw createError(ERROR_CODES.PIPELINE_EXECUTION_FAILED, {
    reason: response.error,
  });
}

try {
  await loadMyDocuments();
} catch (err) {
  throw wrapError(err, ERROR_CODES.PLUGIN_EXECUTION_FAILED, {
    plugin: "my-loader",
  });
}
```

### **Tracing Runs**

The pipeline object does not emit events. To record what each run did, wrap it with `ExecutionTracer`:

```javascript no-run
const { ExecutionTracer } = require("@devilsdev/rag-pipeline-utils");

const tracer = new ExecutionTracer();
const traced = tracer.trace(pipeline);

tracer.on("traced", (trace) => {
  console.log(`Run ${trace.id} took ${trace.totalDurationMs}ms`);
});

const result = await traced.run({ query: "What is RAG?" });
console.log(result.trace.metadata.resultCount);
```

### **Wrapping a Pipeline**

There is no middleware API. Because a pipeline is just an object with `run()`, you can wrap it yourself; `GuardrailsPipeline`, `CostTracker.wrap()` and `ExecutionTracer.trace()` all work this way.

```javascript
function withTiming(pipeline) {
  return {
    ...pipeline,
    async run(input) {
      const start = Date.now();
      const result = await pipeline.run(input);
      console.log(`Query completed in ${Date.now() - start}ms`);
      return result;
    },
  };
}

const timed = withTiming(pipeline);
```

---

## Plugin Configuration

You can register plugins by name on the exported `pluginRegistry` and then refer to them by name in `createRagPipeline` or `.ragrc.json`. `register()` is asynchronous. Each plugin needs a `metadata` object with `name`, `version` and `type` (the stage), plus the stage's methods (a retriever needs both `store()` and `retrieve()`).

```javascript no-run
const {
  pluginRegistry,
  createRagPipeline,
} = require("@devilsdev/rag-pipeline-utils");

class MyCustomLoader {
  metadata = { name: "custom", version: "1.0.0", type: "loader" };
  async load() {
    /* ... */
  }
}

await pluginRegistry.register("loader", "custom", new MyCustomLoader());
await pluginRegistry.register(
  "retriever",
  "opensearch",
  new MyOpenSearchRetriever(), // metadata.type === "retriever"
);

const pipeline = createRagPipeline({
  loader: "custom",
  retriever: "opensearch",
  embedder,
  llm,
});
```

See [Plugins](./Plugins.md) for the stage contracts. For more use cases, see the [Tutorials](./Tutorials.md).

---

Next → [CLI](./CLI.md)

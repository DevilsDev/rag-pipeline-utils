# FAQ

### Can I use this with my own vector database?

Yes. Write a retriever plugin that implements `store(docs)` and `retrieve({ query, queryVector, topK, signal })`, then either pass an instance to `createRagPipeline({ retriever })` or register it by name. Registered plugins need a `metadata` object:

```js
const { pluginRegistry } = require("@devilsdev/rag-pipeline-utils");

await pluginRegistry.register("retriever", "mydb", {
  metadata: { name: "mydb", version: "1.0.0", type: "retriever" },
  async store(docs) {
    /* write to your database */
  },
  async retrieve({ queryVector, topK = 5 }) {
    /* return [{ id, content, score, metadata }] */
  },
});
```

For the CLI, list the module under `plugins` in `.ragrc.json` (see [Plugins](./Plugins.md)), or install it with `rag-pipeline hub install`.

---

### Is streaming LLM response supported?

Yes. Pass `options: { stream: true }` to `run()` to get an async iterable of `{ token, done }` chunks. LLMs that implement `generateStream()` (the OpenAI, Anthropic and Ollama connectors do) stream token by token; others fall back to one chunk from `generate()`. With `citations` or `evaluate`, the stream ends with a `{ token: '', done: true, citations, evaluation }` chunk.

---

### Can I cancel a running query?

Yes. Pass an `AbortSignal` as `options.signal`, or set `options.timeout` in milliseconds. Every component receives the run's signal, and no later stage starts after an abort. The run resolves `{ success: false, error: 'Execution aborted' }` (or `'Execution timeout'`).

---

### How do I evaluate performance?

From the command line, `rag-pipeline eval <dataset>` scores a `.json` or `.jsonl` test set (with `--min faithfulness=0.8`, `--baseline` and `--report`), and `rag-pipeline generate-dataset` creates one. In code, use `PipelineEvaluator` (or `run({ query, options: { evaluate: true } })`) to score individual pipeline results, and `evaluateRagDataset(datasetPath, pipelineConfig)` for a `{ prompt, expected }[]` dataset with BLEU/ROUGE. Context recall is only computed when you pass a `referenceAnswer`. `DashboardGenerator` renders metrics as a standalone HTML page. For latency, `rag-pipeline ai benchmark` reports p50/p95/mean per stage. See [Evaluation](./Evaluation.md).

---

### What file types can I ingest?

The CLI's built-in `auto` loader (`rag-pipeline ingest <path>`) reads:

- `.md`, `.markdown`
- `.html`, `.htm` (needs `npm install jsdom` since 4.0)
- `.csv`
- `.txt`
- `.pdf` (new in 4.1.0; needs `npm install unpdf`), one page at a time, each chunk keeping its page
- `.docx` (new in 4.1.0; needs `npm install mammoth`)
- Whole directories of these files

Other formats, such as `.doc`, `.pptx` and scanned PDFs without a text layer, are not read by `ingest`. `ingest` lists the PDF pages that gave no text, so you can find scanned pages; run OCR on them first, for example with [OCRmyPDF](https://ocrmypdf.readthedocs.io/), and ingest the result. Extract the text yourself, then chunk, embed and store it from your own code. A loader plugin does not do this: the pipeline calls `load()` with no arguments before each run and does not use what it returns, and `ingest` does not use a configured loader.

---

### Can I rerank results using a local model?

Yes. `CrossEncoderReranker` (4.2.0) runs a cross-encoder on your machine with transformers.js (`npm install @huggingface/transformers`), with no API key. Retrieve more passages than you keep, so the reranker has something to choose from:

```js no-run
const { CrossEncoderReranker } = require("@devilsdev/rag-pipeline-utils");

const reranker = new CrossEncoderReranker(); // Xenova/ms-marco-MiniLM-L-6-v2
const candidates = await retriever.retrieve({ query, topK: 30 });
const top = await reranker.rerank(query, candidates, { topK: 5 });
```

From the CLI, `rag-pipeline query "..." --rerank` does the same. `EmbeddingReranker` reranks with any embedder instead, including the offline `LocalEmbedder` or a local model via `OllamaConnector`:

```js no-run
const {
  EmbeddingReranker,
  OllamaConnector,
} = require("@devilsdev/rag-pipeline-utils");

const reranker = new EmbeddingReranker(new OllamaConnector());
const pipeline = createRagPipeline({ embedder, retriever, reranker, llm });
```

`ScoringReranker` (lexical scoring) needs no model at all, and `CascadeReranker` chains several rerankers.

---

### How do I contribute?

Fork the repo → add your plugin or CLI feature → test → submit PR.

---

Still stuck? Open an issue at [GitHub](https://github.com/DevilsDev/rag-pipeline-utils/issues).

---

Next → [Back to Introduction](./Introduction.md)

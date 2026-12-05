---
id: Use-Cases
title: Real-World Use Cases
sidebar_position: 5
---

# Use cases

What people use the library for, with the page to read for each. The first three are the most common starting points.

---

### 1. Catch hallucinated numbers in an existing chatbot

**Use case:** You already have a RAG chatbot on LangChain, Mastra, the AI SDK or LlamaIndex, and it sometimes states a number or a condition its sources don't support.

Pass each answer and the documents it was given to `checkAnswer`. Nothing else in your stack changes, and nothing is sent anywhere:

```js no-run
const { checkAnswer } = require("@devilsdev/rag-pipeline-utils");

// result: what your LangChain retrieval chain returned
const check = await checkAnswer({
  question,
  answer: result.answer,
  sources: result.context, // LangChain Documents
});

if (!check.grounded) {
  logger.warn({ unsupported: check.unsupported }, "ungrounded answer");
}
```

Install `@devilsdev/rag-eval` instead of the full package if this is all you need. See [Use with your framework](./Integrations.md) for each framework's source shape, the AI SDK middleware and the Mastra scorers.

---

### 2. Fail CI when answer quality drops

**Use case:** Someone changes the chunk size, the prompt or the model, everything still runs, and the answers quietly get worse.

Unit-test answers with typed matchers such as `toBeGroundedIn`, and score a test set on every pull request:

```bash
rag-pipeline eval tests.json --output eval-main.json
```

[Testing RAG in TypeScript](./Testing-RAG-TypeScript.md) builds the whole setup with Vitest, and the [CLI reference](./CLI.md) covers baselines and the GitHub Action.

---

### 3. Ship a Q&A app with citations

**Use case:** You want a working app that answers from a folder of documents, cites its sources and checks its answers, without wiring it yourself.

```bash
npm create rag-pipeline@latest my-app -- --template next
```

Templates cover Next.js with the AI SDK, a Mastra agent and a Cloudflare Worker. See [Starter templates](./Starter-Templates.md).

---

### 4. Compare providers on the same documents

**Use Case:** A team wants to compare LLM providers (or embedders and retrievers) on the same documents.

Components are chosen in `.ragrc.json`, so keep one config per variant and
select it with `--config`:

```bash
rag-pipeline --config configs/openai.json run --ingest ./docs --query "How does this work?"
rag-pipeline --config configs/anthropic.json run --ingest ./docs --query "How does this work?"
```

---

### 5. Score answers against expected ones

**Use Case:** You want to run BLEU/ROUGE scoring across prompt templates or documents. In code (to run a whole test set from the command line, use `rag-pipeline eval <dataset>`):

```js no-run
const { scoreAnswer } = require("@devilsdev/rag-pipeline-utils");

// cases: [{ "prompt": "...", "expected": "..." }, ...]
for (const { prompt, expected } of cases) {
  const { answer } = await pipeline.run({ query: prompt });
  console.log(prompt, scoreAnswer(answer ?? "", expected)); // { bleu, rouge }
}
```

---

### 6. Add RAG to an existing backend

**Use Case:** Embed RAG processing into a backend:

```js no-run
const {
  createRagPipeline,
  OpenAIConnector,
  FileVectorStore,
} = require("@devilsdev/rag-pipeline-utils");

// Index built earlier with `rag-pipeline ingest` from a config created by
// `rag-pipeline init --template openai` (install `openai` too); query vectors must come from the
// same embedder that built the index
const store = new FileVectorStore({ path: ".rag/index.json" });

const openai = new OpenAIConnector();
const pipeline = createRagPipeline({
  embedder: openai,
  retriever: store,
  llm: openai,
});

app.post("/ask", async (req, res) => {
  const controller = new AbortController();
  req.on("close", () => controller.abort()); // stop work if the client leaves
  const output = await pipeline.run({
    query: req.body.question,
    options: { signal: controller.signal, citations: true },
  });
  res.json(output);
});
```

For a quick local HTTP API without writing a server, use `rag-pipeline serve` (binds 127.0.0.1, `GET /health`, `POST /query`).

---

### 7. Install and check third-party plugins

**Use Case:** You want to use a community plugin, but only after checking it.

```bash
# Install from a local directory, .tgz, single .js file or npm:<package>
rag-pipeline hub install npm:some-rag-plugin

# Score a local plugin against the automated certification thresholds
rag-pipeline hub certify check ./my-plugin
```

`hub install` runs a static security scan (high-risk findings block unless `--allow-risky`), checks the stage contract in a separate process, and registers the plugin in `.ragrc.json`. See the [CLI Reference](./CLI.md).

---

> Want to contribute your use case? PRs welcome on [GitHub](https://github.com/DevilsDev/rag-pipeline-utils).

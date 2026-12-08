---
id: Testing-RAG-TypeScript
title: Testing RAG in TypeScript
sidebar_label: Testing RAG in TypeScript
description: A step-by-step guide to testing retrieval-augmented generation in TypeScript with Vitest - typed matchers such as toBeGroundedIn, catching wrong numbers with checkAnswer, and failing CI when a test set's scores drop.
---

# Testing RAG in TypeScript

RAG code rarely fails loudly. Someone changes the chunk size, the prompt, the model or the embedder, everything still runs, and the answers quietly get worse: a number changes, a sentence stops matching the document it came from. This guide sets up a TypeScript project that catches that, in three layers:

1. **Unit tests** that assert on answers with typed matchers (`toBeGroundedIn`, `toCite`, `toContainNoPII`), offline and deterministic.
2. **Answer checks** with `checkAnswer`, which flag a sentence that its sources don't support, numbers and negation included, for answers from any framework.
3. **A test set** that `rag-pipeline eval` scores in CI, failing the build when the scores drop.

Everything here runs without an API key. The finished project is in [examples/testing-typescript](https://github.com/DevilsDev/rag-pipeline-utils/tree/main/examples/testing-typescript); its tests run in this repository's CI, and before each release a check installs the packed package with the latest Vitest and TypeScript, then type-checks it, runs the tests and runs the evaluation, so the code below works as written.

## Set up the project

You need Node.js 22 or later.

```bash
npm install @devilsdev/rag-pipeline-utils
npm install --save-dev vitest typescript @types/node
```

```json title="package.json"
{
  "name": "rag-pipeline-testing-typescript",
  "version": "1.0.0",
  "description": "Testing RAG answers in TypeScript with Vitest and @devilsdev/rag-pipeline-utils: the code of the Testing RAG in TypeScript guide",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "ingest": "rag-pipeline ingest docs",
    "eval": "rag-pipeline eval eval/tests.json --min sourceRecall=1"
  },
  "dependencies": {
    "@devilsdev/rag-pipeline-utils": "^4.2.1"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "typescript": "^7.0.0",
    "vitest": "^5.1.0"
  },
  "license": "MIT"
}
```

A strict TypeScript configuration, checking the package's own declarations too (`skipLibCheck: false`):

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": false
  },
  "include": [
    "tests",
    "vitest.config.ts",
    "vitest.setup.ts",
    "rag-matchers.d.ts"
  ]
}
```

## Register the matchers, with their types

`ragMatchers` adds three matchers to `expect`. Register them once, in a Vitest setup file:

```ts title="vitest.setup.ts"
import { expect } from "vitest";
import { ragMatchers } from "@devilsdev/rag-pipeline-utils/testing";

expect.extend(ragMatchers);
```

```ts title="vitest.config.ts"
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { setupFiles: ["./vitest.setup.ts"] },
});
```

TypeScript also needs to know about them, or `expect(result).toBeGroundedIn()` doesn't compile. The package exports their signatures as `RagMatchers`; add them to Vitest's `Matchers` in a declaration file:

```ts title="rag-matchers.d.ts"
import "vitest";
import type { RagMatchers } from "@devilsdev/rag-pipeline-utils/testing";

declare module "vitest" {
  interface Matchers<R, T> extends RagMatchers<R> {}
}
```

Now a misspelled matcher or a wrong argument is a compile error, like any other assertion: `expect(answer).toCite(123)` fails with `Argument of type 'number' is not assignable to parameter of type 'string | string[]'`.

On Jest, add the same signatures to Jest's `Matchers` instead:

```ts title="rag-matchers.d.ts (Jest)"
import type { RagMatchers } from "@devilsdev/rag-pipeline-utils/testing";

declare global {
  namespace jest {
    interface Matchers<R> extends RagMatchers<R> {}
  }
}

export {};
```

## Write the first tests

```ts title="tests/answers.test.ts"
import { describe, expect, test } from "vitest";
import { checkAnswer } from "@devilsdev/rag-pipeline-utils";
import { createTestPipeline } from "@devilsdev/rag-pipeline-utils/testing";

describe("vacation answers", () => {
  test("are grounded in the handbook and cite it", async () => {
    const { pipeline } = await createTestPipeline();
    const result = await pipeline.run({
      query: "How many vacation days do I get?",
    });

    expect(result).toBeGroundedIn();
    expect(result).toCite("vacation");
    expect(result).toContainNoPII();
  });

  test("a wrong number is caught", async () => {
    const sources = [
      {
        pageContent:
          "Full-time employees receive twenty days of paid vacation per year.",
      },
    ];
    const answer =
      "Full-time employees receive thirty days of paid vacation per year.";

    expect(answer).not.toBeGroundedIn(sources);

    const check = await checkAnswer({ answer, sources });
    expect(check.grounded).toBe(false);
    expect(check.unsupported).toEqual([answer]);
  });
});
```

The first test runs a whole pipeline with `createTestPipeline()`: a `HashEmbedder`, an in-memory retriever holding three short policy documents, and an `EchoLLM` that answers with the top retrieved document. No network, no keys, the same result every run. Then it asserts three things about the answer:

- **`toBeGroundedIn()`**: every sentence is supported by the retrieved passages (`result.results`), checking content words, numbers and negation.
- **`toCite("vacation")`**: at least one sentence is supported by the `vacation` document.
- **`toContainNoPII()`**: no email address, US phone number, US social security number or card number anywhere in the result.

The second test is the failure this library exists for: an answer that says thirty days when the source says twenty. `not.toBeGroundedIn(sources)` passes, and `checkAnswer` returns the exact sentence in `unsupported`, so a failing test tells you what went wrong.

```bash
npx vitest run
npx tsc --noEmit
```

## Test your own pipeline

`createTestPipeline()` is for testing code around the pipeline. To test your real pipeline, build it in the test the way your app does and keep the same assertions. Two things change:

- **Answers from a real model vary.** Assert on properties, not exact text: grounded, cites the right document, no PII, mentions the right number. `toBeGroundedIn(sources, { threshold })` takes a per-sentence support threshold (default 0.5).
- **Model calls cost money and time.** Keep those tests in a separate file or project and run them less often than the offline ones, for example nightly or before a release.

`checkAnswer` works on answers from any framework. Pass LangChain documents (`{ pageContent, metadata }`), LlamaIndex nodes or plain strings as `sources`; see [Check an answer from any framework](./Integrations.md#check-an-answer-from-any-framework).

## Score a test set in CI

Unit tests check single answers. A test set checks the whole system against cases you care about, and `rag-pipeline eval` turns it into a pass or fail. The example has two documents in `docs/`, an offline configuration and two cases:

```json title=".ragrc.json"
{
  "pipeline": [
    { "stage": "loader", "name": "auto" },
    { "stage": "embedder", "name": "local" },
    {
      "stage": "retriever",
      "name": "file-store",
      "config": { "path": ".rag/index.json" }
    }
  ]
}
```

```json title="eval/tests.json"
[
  {
    "id": "vacation-days",
    "prompt": "How many vacation days do full-time employees get?",
    "expected": "Full-time employees receive twenty days of paid vacation per year.",
    "sourceIds": ["docs/vacation.md"]
  },
  {
    "id": "remote-work",
    "prompt": "How often can I work remotely?",
    "expected": "Remote work is allowed two days per week with manager approval.",
    "sourceIds": ["docs/remote-work.md"]
  }
]
```

`sourceIds` names the documents a case should retrieve; with the CLI's index a file path matches its chunks. Index the documents and run the set:

```bash
npx rag-pipeline ingest docs
npx rag-pipeline eval eval/tests.json --min sourceRecall=1
```

```text
2 cases, 0 failed

  sourceRecall      1.000

✅ Evaluation passed
```

Without an `llm` stage only `sourceRecall` is measured. Add a model to `.ragrc.json` and the same command scores `faithfulness`, `groundedness`, `citationCoverage` and the rest; see [`eval`](./CLI.md#eval).

To catch regressions rather than fixed minimums, save a report on your main branch and compare pull requests with it. A metric whose mean drops by more than `--tolerance` (default 0.02), or a case that now fails, fails the run:

```bash
# on main
npx rag-pipeline eval eval/tests.json --output eval-main.json

# on a pull request
npx rag-pipeline eval eval/tests.json --baseline eval-main.json --report eval-summary.md
```

The [rag-eval-action](https://github.com/DevilsDev/rag-eval-action) GitHub Action does this for you: it keeps the main branch's report in the Actions cache, runs the set on every pull request, posts the summary as a comment and fails the check when scores drop. A plain workflow that runs all three layers:

```yaml title=".github/workflows/rag-tests.yml"
name: RAG tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 22
      - run: npm ci
      - run: npx tsc --noEmit
      - run: npx vitest run
      - run: npx rag-pipeline ingest docs
      - run: npx rag-pipeline eval eval/tests.json --min sourceRecall=1
```

## Reference: the testing helpers

`@devilsdev/rag-pipeline-utils/testing` has deterministic, offline stand-ins for the parts of a pipeline that normally call a model. Tests that use them need no network and no API keys, and give the same result on every run.

| Export                 | What it is                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `HashEmbedder`         | Embedder that hashes words into a vector. Texts that share words come out similar, so retrieval ranks sensibly |
| `EchoLLM`              | LLM that answers with the top retrieved document, or an answer you set, and records every call                 |
| `fixtures.documents`   | Three short policy documents (vacation, remote work, expenses)                                                 |
| `createTestPipeline()` | A pipeline with `HashEmbedder`, a `MemoryRetriever` holding the documents, and `EchoLLM`                       |
| `ragMatchers`          | `toBeGroundedIn`, `toCite` and `toContainNoPII` for `expect.extend()` in Jest and Vitest                       |

### A test pipeline in one call

```javascript
import { createTestPipeline } from "@devilsdev/rag-pipeline-utils/testing";

const { pipeline, llm } = await createTestPipeline();
const result = await pipeline.run({
  query: "How many vacation days do I get?",
  options: { citations: true },
});

console.log(result.results?.[0]?.id); // "vacation"
console.log(result.citations.groundednessScore); // 1
console.log(llm.calls.length); // 1
```

Pass your own documents, an LLM, or `llm: null` for retrieval only. `pipeline` takes extra `createRagPipeline` options, such as a reranker:

```javascript
import { createTestPipeline } from "@devilsdev/rag-pipeline-utils/testing";

const { pipeline } = await createTestPipeline({
  documents: [
    { id: "cats", content: "Cats sleep up to sixteen hours a day." },
    { id: "dogs", content: "Dogs need daily walks." },
  ],
  llm: null,
});

const result = await pipeline.run({ query: "How long do cats sleep?" });
console.log(result.results?.[0]?.id); // "cats"
console.log(result.answer); // null
```

### Asserting on what the model received

`EchoLLM` keeps every call in `calls`: the query, the documents and the options (including the `signal`). Use it to check what your code sends to the model, for example that guardrails removed a document before generation.

```javascript
import {
  EchoLLM,
  createTestPipeline,
} from "@devilsdev/rag-pipeline-utils/testing";

const llm = new EchoLLM({ answer: "Twenty days." });
const { pipeline } = await createTestPipeline({ llm });

await pipeline.run({ query: "vacation" });

const [call] = llm.calls;
console.log(call.query); // "vacation"
console.log(call.docs[0].id); // "vacation"
```

`answer` can also be a function of the query and documents, `(query, docs) => string`. `EchoLLM` streams too (`generateStream`), word by word.

### Matchers for answers

Register the matchers once, in a setup file or at the top of a test file, then assert on answers the way you assert on any other value:

```js no-run
import { expect, test } from "vitest"; // or Jest's global expect
import {
  createTestPipeline,
  ragMatchers,
} from "@devilsdev/rag-pipeline-utils/testing";

expect.extend(ragMatchers);

test("answers vacation questions from the handbook", async () => {
  const { pipeline } = await createTestPipeline();
  const result = await pipeline.run({
    query: "How many vacation days do I get?",
  });

  expect(result).toBeGroundedIn(); // every sentence supported by result.results
  expect(result).toCite("vacation");
  expect(result).toContainNoPII();
});
```

| Matcher                                                                                  | Passes when                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toBeGroundedIn(sources?, { threshold, conditionCheck, allowAbstention, allowFraming })` | Every sentence of the answer is supported by a source: its content words, numbers and negation match, as in `checkAnswer`; `conditionCheck: false` turns off the 3.9 condition check; `allowAbstention: true` (new in 4.3.0) leaves out sentences that say the sources don't hold the answer; `allowFraming: true` (new in 4.3.0) leaves out lead-ins, bare verdicts and referrals ("A few related points:", "Please check with HR.") |
| `toCite(id \| ids, sources?)`                                                            | At least one sentence is supported by each given source. An id matches a source's `id` or its `metadata.source`, so `toCite("docs/vacation.md")` matches the CLI's chunk `docs/vacation.md#0` (new in 4.3.0)                                                                                                                                                                                                                          |
| `toContainNoPII({ patterns })`                                                           | No email, US phone number, US SSN or card number (the post-generation guard's patterns, plus yours) appears in the string, or in any string inside an object                                                                                                                                                                                                                                                                          |

The value under test is an answer string or anything with an `answer`, such as a `pipeline.run()` result. Without `sources`, `toBeGroundedIn` and `toCite` use the result's `results`. Sources can be in any shape `checkAnswer` reads: strings, `{ id, content }`, LangChain `Document`s or LlamaIndex nodes, so you can test answers from another framework too:

```js no-run
expect(chainOutput.answer).toBeGroundedIn(chainOutput.context); // LangChain Documents
```

A failure lists what went wrong, for example:

```text
expected the answer to be grounded in the 1 source(s), but 1 of 2 sentence(s) are not supported (groundedness 0.50):
  - Contractors get a company car.
```

The checks are deterministic, so a test fails or passes the same way every run. Like `checkAnswer`, they compare words, so a correct paraphrase can fail `toBeGroundedIn`; assert on answers from `EchoLLM`, fixtures, or recorded model output you've reviewed.

#### Matchers in TypeScript

The package exports the matchers' signatures as `RagMatchers`. Add them to your test runner's types once, in a declaration file, so `expect(result).toBeGroundedIn()` compiles and a wrong argument is a type error:

```ts title="rag-matchers.d.ts (Vitest)"
import "vitest";
import type { RagMatchers } from "@devilsdev/rag-pipeline-utils/testing";

declare module "vitest" {
  interface Matchers<R, T> extends RagMatchers<R> {}
}
```

```ts title="rag-matchers.d.ts (Jest)"
import type { RagMatchers } from "@devilsdev/rag-pipeline-utils/testing";

declare global {
  namespace jest {
    interface Matchers<R> extends RagMatchers<R> {}
  }
}

export {};
```

[Testing RAG in TypeScript](./Testing-RAG-TypeScript.md) walks through a whole project: Vitest, these types, answer checks and a test set in CI.

### Contract tests for your plugins

`runContractTests(type, factory)` registers tests for the behaviour `createRagPipeline` relies on from a plugin of that type, so a plugin author doesn't have to work it out from the source. Pass a factory that returns a new plugin; each check gets its own.

```js no-run
// my-retriever.test.js
const { runContractTests } = require("@devilsdev/rag-pipeline-utils/testing");
const { MyRetriever } = require("./my-retriever");

runContractTests("retriever", () => new MyRetriever());
```

That works as is in Jest, Mocha and Vitest with `globals: true`. Elsewhere, pass your framework's `describe` and `it`:

```js no-run
import { describe, it } from "vitest"; // or "node:test"
import { runContractTests } from "@devilsdev/rag-pipeline-utils/testing";

runContractTests("llm", () => new MyLLM(), { describe, it });
```

The checks use `node:assert`, so they need nothing from the framework beyond `describe` and `it`. Each type checks what the pipeline calls:

| Type        | Checks                                                                                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loader`    | `load()` can be called with no arguments                                                                                                                                                                                                            |
| `embedder`  | `embed(text)` returns a non-empty array of finite numbers; every vector, `embedQuery()`'s included, has the same length; it accepts `{ signal }`                                                                                                    |
| `retriever` | an empty store returns an array; after `store(documents)`, `retrieve({ query, queryVector, topK, signal })` returns the closest first, sorted by numeric `score`, at most `topK`, with content and metadata                                         |
| `reranker`  | `rerank(query, documents, { topK })` returns only documents it was given, at most `topK`, with the one that answers the query first                                                                                                                 |
| `llm`       | `generate(query, documents, options)` resolves to a string; `generateStream()`, when present, yields `{ token, done }` and ends with `done: true`                                                                                                   |
| `detector`  | (from 3.5.0) a [guard detector](./Concepts-Guardrails#plug-in-your-own-detectors): doesn't flag ordinary text, flags an obvious case of its kind (or `positive`), PII matches are exact substrings, and it works in its guard with `builtIn: false` |

Every pipeline type also runs `validatePlugin` and one query through `createRagPipeline` with stand-ins for the other stages. The options:

- `registry: true` also requires the `metadata` that `pluginRegistry.register()` needs.
- `setup(retriever, documents)` loads the test documents into a retriever that has no `store()`, such as one that reads an existing index.
- `name` names the test group (default `"<type> contract"`).
- `positive` is text a detector must flag, in place of the default sample for its kind (an injection, or a name, email and phone number).

To run the same checks without a test framework, for example in a script, use `checkContract`:

```js
import { checkContract, EchoLLM } from "@devilsdev/rag-pipeline-utils/testing";

const report = await checkContract("llm", () => new EchoLLM());
console.log(report.passed); // true
console.log(report.results.length); // 4

const broken = await checkContract("llm", () => ({
  async generate() {
    return { text: "Twenty days." }; // an object, not the answer text
  },
}));
console.log(broken.results.find((r) => !r.passed).error);
// "generate() resolved to object; the pipeline needs the answer text"
```

### In your own plugins' tests

`HashEmbedder` and `EchoLLM` pass `validatePlugin(stage, plugin, { registry: true })`, so they can stand in for real components anywhere a pipeline stage is expected, including `checkAnswer`, `computeSemanticSimilarity` and your own plugins' tests.

## Next steps

- [Evaluation](./Evaluation.md): the metrics, the dataset format and comparing configurations.
- [Concepts: evaluation](./Concepts-Evaluation.md): how grounding checks words, numbers and negation, and what it can't see.

# CLI Reference

The `rag-pipeline` command builds a local index from your documents and answers questions against it, using the pipeline described in `.ragrc.json`. Everything below matches `rag-pipeline <command> --help`.

---

## Installation

```bash
# Per project (recommended)
npm install --save-dev @devilsdev/rag-pipeline-utils
npx rag-pipeline --help

# Or a one-off run, with nothing installed
npx -p @devilsdev/rag-pipeline-utils rag-pipeline --help

# Or globally, to type rag-pipeline without npx
npm install -g @devilsdev/rag-pipeline-utils
rag-pipeline --version
```

The command is `rag-pipeline`, but the package is `@devilsdev/rag-pipeline-utils`. Outside a project that installed it, `npx rag-pipeline` looks for a package named `rag-pipeline` and fails with an npm 404: use the `npx -p` form above. The examples on this page write `rag-pipeline`; after a per-project install, put `npx` in front.

Requires Node.js 22 or newer (2.x runs on Node.js 18 and later).

---

## Quick start

```bash
npm install --save-dev @devilsdev/rag-pipeline-utils
npx rag-pipeline init                  # writes .ragrc.json (offline "local" template)
npx rag-pipeline ingest ./docs         # index .md, .txt and .csv files (see ingest for .html, .pdf, .docx)
npx rag-pipeline query "How many vacation days do employees get?"
```

With the default `local` template there is no language model, so `query` prints the best-matching passages. Use `--template openai`, `ollama` or `anthropic` (or edit the config) to generate answers. The `openai` embedder and LLM need the OpenAI SDK: `npm install openai` (an optional peer dependency since 3.0.0).

---

## Configuration (`.ragrc.json`)

> **Tip:** the [configuration builder](./Config-Builder.mdx) writes this file for you in the browser.

`init` (the default `local` template) writes:

```json
{
  "namespace": "default",
  "metadata": {
    "name": "rag-pipeline",
    "createdAt": "2026-10-30T12:00:00.000Z"
  },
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

`--template openai` uses `openai` for the embedder and adds `{ "stage": "llm", "name": "openai" }`; `ollama` does the same with `ollama`; `anthropic` keeps the `local` embedder and adds an `anthropic` LLM. Add `"config": { "model": "gpt-4o-mini" }` to an entry to override its defaults.

Each pipeline entry is `{ "stage", "name", "config"? }`. `config` is passed to the component's constructor. Names resolve in this order:

1. **Built-in components** (`rag-pipeline info --plugins` lists them):

   | Stage     | Names                                                                | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
   | --------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | loader    | `auto`                                                               | Picks a loader per file extension                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
   | embedder  | `local`, `transformers`, `openai`, `ollama`, `cohere`                | `local` is TF-IDF, offline; `transformers` (4.1.0) is semantic and runs on this machine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
   | retriever | `file-store`, `memory`, `pgvector`, `qdrant`, `weaviate`, `pinecone` | `file-store` persists to `config.path` (relative to the config file); `pgvector` reads its connection string from `DATABASE_URL`, see [PostgreSQL with pgvector](./Concepts-Connectors.md#postgresql-with-pgvector); `qdrant` reads `QDRANT_URL` and `QDRANT_API_KEY`, see [Qdrant](./Concepts-Connectors.md#qdrant); `weaviate` reads `WEAVIATE_URL` and `WEAVIATE_API_KEY`, see [Weaviate](./Concepts-Connectors.md#weaviate); `pinecone` reads `PINECONE_API_KEY` and `PINECONE_INDEX` (or `PINECONE_INDEX_HOST`), see [Pinecone](./Concepts-Connectors.md#pinecone) |
   | llm       | `openai`, `anthropic`, `ollama`, `router`                            | Optional; for `router` see [Routing between models](#routing-between-models)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
   | reranker  | `scoring`, `cross-encoder`                                           | Optional; `cross-encoder` (4.2.0) runs a model on this machine, see [Reranking](#reranking)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

2. **Custom plugins** declared under `plugins`, as module paths relative to the config file. The module may export a class (constructed with the entry's `config`) or an object:

   ```json
   {
     "pipeline": [{ "stage": "llm", "name": "my-llm" }],
     "plugins": { "llm": { "my-llm": "./plugins/my-llm.js" } }
   }
   ```

3. Plugins registered programmatically on `pluginRegistry`.

API keys come from the environment: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `COHERE_API_KEY` (or `config.apiKey`).

### Routing between models

The `router` llm sends each query to the cheapest model suited to it ([how it decides](./Performance.md#routing-queries-to-cheaper-models)). Its `routes` are llm entries like the ones above: a `name`, its `config`, and optionally `handles` (the query classes it serves, `simple` or `complex`; all when omitted), `model` and `pricing`:

```json
{
  "pipeline": [
    { "stage": "loader", "name": "auto" },
    { "stage": "embedder", "name": "local" },
    { "stage": "retriever", "name": "file-store" },
    {
      "stage": "llm",
      "name": "router",
      "config": {
        "routes": [
          {
            "name": "anthropic",
            "config": { "model": "claude-haiku-4-5" },
            "handles": ["simple"]
          },
          { "name": "anthropic", "config": { "model": "claude-sonnet-5-5" } }
        ],
        "fallback": true
      }
    }
  ]
}
```

- A route is priced by `model`, else `config.model`, else the connector's default model, from the [pricing table](./API-Reference.md#pricing_metadata). A model that isn't in the table (an Ollama model, say) needs `"pricing": { "input": 0, "output": 0 }` in USD per 1000 tokens, or the config is rejected rather than treating it as free.
- `fallback: true` hands a failed query to the next cheapest route for its class. `expectedOutputTokens` (default 300) is the answer length used in the estimate.
- Queries are classified by the default classifier. A custom classifier is code: use [`createModelRouter`](./API-Reference.md#createmodelrouter) in JavaScript.
- `query --trace` prints the chosen model, the query's class and the estimated cost, `--stats` prices the run at the chosen model, and `--json` adds a `route` key.

---

## Global options

| Option            | Description                                                                          |
| ----------------- | ------------------------------------------------------------------------------------ |
| `--config <path>` | Config file (default `.ragrc.json`). Relative paths in it resolve from its directory |
| `--verbose`       | Extra output (e.g. the files `ingest` read, and the stack trace of a failure)        |
| `--no-color`      | Disable colored output                                                               |
| `--dry-run`       | Show what `init`, `ingest`, `query` or `run` would do without doing it               |
| `--quiet`         | `query` prints only the answer (or the passages), no status lines                    |
| `-v, --version`   | Print the version                                                                    |

Commands exit with status `1` on failure and print the error on stderr, in
one line (`--verbose` adds the stack trace). A missing or refused API key
names the provider, the variable to set and what the API said, and never
prints the key:

```text
❌ Query failed: no Anthropic API key. Set ANTHROPIC_API_KEY and run the command again.
❌ Query failed: Anthropic rejected the API key (401 authentication_error: invalid x-api-key). Check ANTHROPIC_API_KEY.
```

`ingest`, `eval` and `generate-dataset` say the same, once, for the
embedder or llm whose key is missing or refused.

---

## `init`

Create `.ragrc.json`. In a terminal, `init` runs a setup wizard; with `--no-interactive` (or when stdin is not a terminal) it writes the `--template` pipeline as-is. In the wizard `--template` only pre-selects the embedder and language model.

The wizard steps:

1. **Embedder**: `local` (TF-IDF, offline), `transformers` (new in 4.1.0: semantic embeddings on this machine, no API key; needs `npm install @huggingface/transformers`), `openai`, `ollama`, `cohere`, or a custom plugin. Provider options are pre-filled with the connector defaults: `embeddingModel` for OpenAI/Cohere, and `baseURL` + `embeddingModel` for Ollama.
2. **Language model**: none (`query` prints the retrieved passages), `openai`, `anthropic` or `ollama` (`model`, plus `baseURL` for Ollama), or a custom plugin.
3. **Retriever**: `file-store` with an index path (default `.rag/index.json`, relative to the config file), `memory`, or a custom plugin. `memory` does not persist between CLI commands, so documents from `ingest` are gone by the time `query` runs.
4. **Reranker** (optional): none, `scoring` (BM25, offline), `cross-encoder` (a model on this machine; needs `@huggingface/transformers`) or a custom plugin.
5. **Custom plugins**: enter a path to a `.js` module (relative to the current directory). The wizard loads it the same way the pipeline will (a class, factory function or object, optionally as `default`) and checks the stage's method. Embedders need `embed()` or `embedQuery()`, LLMs `generate()`, retrievers `retrieve()` and rerankers `rerank()`. If the check fails, the wizard asks again; enter an empty path to go back. It warns when an embedder has no `embed()` or a retriever has no `store()`, because `ingest` needs them. The path is saved under `plugins.<stage>.<name>`, relative to the config file. The name comes from the file name and is renamed if it clashes with a built-in.
6. **Environment check**: for each chosen provider, the wizard reports whether `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `COHERE_API_KEY` is set, and shows the Ollama URL in use. Keys are never asked for and never written to the file. Export them in your shell instead.
7. **Connection test** (optional, default no): makes one real call to the embedder (`embedQuery("test")`) and the LLM (`generate("Say OK")`), each with a 15 s timeout, and reports pass or fail. A failure does not stop you from saving.
8. **Preview**: prints the JSON and asks for confirmation before writing. If the output file already exists, the wizard asks before replacing it, unless you passed `--force`.

```bash
rag-pipeline init
rag-pipeline init --no-interactive --template openai
rag-pipeline init --output config/rag.json --force
```

| Option              | Description                                        |
| ------------------- | -------------------------------------------------- |
| `--template <name>` | `local` (default), `openai`, `ollama`, `anthropic` |
| `--no-interactive`  | Don't run the wizard; write the template           |
| `--output <path>`   | Output file (default `.ragrc.json`)                |
| `--force`           | Overwrite an existing file without asking          |

---

## `ingest`

Load a file or a directory (recursively), split it into chunks, embed them and store them in the configured retriever.

```bash
rag-pipeline ingest ./docs
rag-pipeline ingest handbook.md
rag-pipeline ingest ./docs --rebuild
```

- Supported files: `.md`, `.markdown`, `.html`, `.htm`, `.csv`, `.txt`, and, new in 4.1.0, `.pdf` and `.docx`.
- **New in 4.1.0:** PDF files are read with unpdf and Word files with mammoth, both optional peer dependencies: run `npm install unpdf mammoth` in your project. A PDF is read page by page, and each chunk keeps its page in `metadata.page`, which `query` shows next to the file (`docs/handbook.pdf, page 2`). Reading a folder without these packages skips its PDF or Word files with one warning per file type (`RAG_SKIPPED_MISSING_PEER`); ingesting one such file on its own fails with `MISSING_DEPENDENCY`. Scanned pages with no text layer give no text, so run OCR on them first (for example with [OCRmyPDF](https://ocrmypdf.readthedocs.io/)); the library does not run OCR. Since 4.3.3, `ingest` and `ingest --dry-run` end with a line for each PDF with pages that gave no text (`docs/scan.pdf: no text on pages 2-3`, or `no text on any page`). Older `.doc` files are not read; save them as `.docx`.
- HTML files are read with jsdom, an optional peer dependency since 4.0: run `npm install jsdom` in your project to ingest `.html` and `.htm` files. Without it, `ingest` stops at the first HTML file with an error that says so (code `MISSING_DEPENDENCY`). With `npx`, add it with `npx -p jsdom -p @devilsdev/rag-pipeline-utils rag-pipeline ingest ./docs`.
- Word files with headings (Word's Heading 1 to 6 styles) are chunked by section like Markdown, new in 4.3.0; a Word file without headings is chunked as plain text by sentence. HTML files are chunked the same two ways.
- Markdown files are chunked along their headings: each chunk holds one section, starts with the headings above it, and keeps code blocks and tables whole when they fit ([Chunking Markdown](./Concepts-Core#chunking-markdown-along-its-headings), new in 4.1.0). Ingest Markdown again after upgrading to get the new chunks.
- Tables in CSV, HTML, Word and PDF files become Markdown tables, new in 4.7.2, so each amount keeps its row and column name; a CSV file gives one chunk per row, each with the column names. PDF tables are found by how their text lines up: one with merged cells between its rows, for example, stays plain text. Ingest these files again after upgrading to get the new chunks.
- Headings in PDF files are read from the size and font of the text, new in 4.7.3, and each chunk starts with the headings above it. A PDF page also starts with what it goes on with from the page before: the table's name and column names, the name in the page header, the row that names the group, the line that introduces a list, or the start of a sentence. Ingest PDF files again after upgrading to get the new chunks.
- Chunks are stored as `<source path>#<chunk number>`; ingesting a file again replaces its previous chunks.
- A file that can't be read stops the ingest before anything is stored, with an error that names it, and the page for a PDF page that failed: `Ingestion failed: Could not read docs/handbook.pdf, page 3: …` (new in 4.3.3).
- **PDF pages with too little text** are left out of the index (new in 4.4.0). A scanned page that gives only a folio, a stamp or a header line has a few characters of text; a page with fewer than 50 characters (whitespace collapsed) is flagged low-text, like a page with no text, and `ingest` ends with a line for each such file (`docs/scan.pdf: pages 2, 4 (p.2 2, p.4 21 chars)`). Run OCR on the file, then ingest it again. Set the floor with `--min-page-chars <n>` or `ingest.minPageChars` in `.ragrc.json`; `0` flags only pages with no text, as before. The floor is the core check of [pdf-slice](https://github.com/kamalmosadegh/pdf-slice) by Kamal Mosadegh.
- **Keep a page that is short but complete** (new in 4.5.0). The floor can't tell a scan that gives only its page number from a page that holds one real line, so it flags both. When you have looked at a page and its text is complete, list it under `ingest.keepPages` in `.ragrc.json`, and every later ingest indexes it:

  ```json
  {
    "ingest": {
      "keepPages": { "docs/handbook.pdf": [2] }
    }
  }
  ```

  To record why, give the page as an object (new in 4.6.0): `{ "page": 2, "reason": "Section divider, checked" }`. Each chunk of a kept page has `kept: true` in its metadata, next to its `page`, and the reason as `keptReason`, so a later reviewer can tell it from a page that passed the length check. `query --json` shows both. A chunk indexed by 4.5.0 gets them when its file is ingested again.

  Files are named as `ingest` prints them, relative to the config file, and pages are the PDF's own page numbers, counted from 1. Other short pages stay flagged. The dry run shows a kept page as `indexed: kept by ingest.keepPages (under 50)`, and `ingest` ends with a line for each file with kept pages. A page with no text can't be kept: it needs OCR. `ingest` warns when `keepPages` lists a page the file doesn't have.

  **Tie the approval to the page's text** (new in 4.7.2). A page number points at another page once someone inserts a cover sheet, so give the text you checked too:

  ```json
  {
    "ingest": {
      "keepPages": {
        "docs/handbook.pdf": [
          {
            "page": 2,
            "reason": "Section divider, checked",
            "text": "Part Two: Travel"
          }
        ]
      }
    }
  }
  ```

  You don't have to type it: for an entry without `text`, `ingest` and `--dry-run` print the entry to paste. Make sure the text is what you checked first. The page is then kept only while its text is the same, whitespace aside. When it isn't, the page is judged like any other, the reason is not stored, and `ingest` shows both texts:

  ```text
  ⚠️  Some PDF pages changed since ingest.keepPages approved them, so those approvals were not used. Check each page, then update its number and text in the config, or remove the entry:
    docs/handbook.pdf:
      p.2 approved: "Part Two: Travel" ("Section divider, checked")
      p.2 now:      "2"
      The approved text is on page 3 now.
  ```

  An entry without `text` still goes by its number alone, so check it again when the file changes. Only the text is compared: a page whose image changed under the same text is not noticed.

- **A blank page is not a scan** (new in 4.6.0). A PDF page with no text, image or drawing, such as an empty separator page, is reported as `blank: no text, image or drawing`, without OCR advice. A page with no text but with something on it still needs OCR. When in doubt a page counts as a scan: a scan of an empty sheet has an image, so it is not called blank.

- **A scan can hide behind its header** (new in 4.7.0). A scanned page can pass the 50-character floor because a scanner or an archive stamped a long header and footer on it. When images cover a third of a page or more, and fewer than 50 characters are between its header and footer (the top and bottom 15% of the page), the page's text is indexed, and `ingest` lists the page as a possible scan. Run OCR on the file, then ingest it again. A cover or a full-page photo can be listed too; if nothing is missing from the page, list it under `ingest.keepPages` and it is no longer reported. A page that OCR has already read is not listed. An image under a third of the page is not reported.

  A short page with no image or drawing on it, such as one with only a page number, is still left out, but as `low text (under 50), and nothing else on the page`, without OCR advice.

- **Every PDF page is accounted for.** `ingest --dry-run`, and `ingest --verbose`, print one line per PDF page with its character count and what became of it, so that pages = pages indexed + pages blank + pages flagged:

  ```text
  🧪 Dry run: would ingest 1 file(s)
    docs/scan.pdf (2 chunks; 5 pages: 2 indexed, 3 flagged)
      p.1  66 chars  indexed
      p.2   2 chars  low text (under 50): run OCR, then re-ingest
      p.3   0 chars  no text: run OCR, then re-ingest
      p.4  21 chars  low text (under 50): run OCR, then re-ingest
      p.5  63 chars  indexed
  ```

  Chunks keep their original page number in `metadata.page`. Chunk numbers in ids count the indexed chunks only, so keeping a page moves the ids after it: compare by page across two ingests.

- A file keeps at most 1,000,000 characters of text. The pages after that point are flagged `left out: past the 1,000,000-character limit for one file`, the file's line says it hit the limit, and `ingest` ends with a line for the file. Split the file to index all of it.
- The index records which embedder built it. Changing the embedder requires `--rebuild`, which discards the index first.
- With a retriever that embeds text itself, the pipeline needs no embedder: `ingest` stores the chunks' text and computes no vectors, and `query` sends the question's text. See [No embedder](#no-embedder-a-retriever-that-embeds-text).

| Option                 | Description                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `--rebuild`            | Discard the existing index before ingesting                                                                       |
| `--min-page-chars <n>` | Leave out PDF pages with fewer characters (default 50, or `ingest.minPageChars`); `0` leaves out only empty pages |

### No embedder: a retriever that embeds text

A Pinecone index with integrated embedding, such as the console's quick-start index, embeds text itself. With `pinecone` as the retriever on such an index, leave the embedder out of `.ragrc.json`:

```json
{
  "pipeline": [
    { "stage": "loader", "name": "auto" },
    {
      "stage": "retriever",
      "name": "pinecone",
      "config": { "index": "quickstart" }
    },
    { "stage": "llm", "name": "anthropic" }
  ]
}
```

`ingest` then stores each chunk's text and Pinecone embeds it; `query`, `run`, `eval`, `ai search` and `ai benchmark` send the question's text, and `doctor` doesn't report a missing embedder. The CLI asks the retriever: a retriever whose `embedsText()` method resolves `true` needs no embedder (`PineconeRetriever` reads it from the index description). Every other retriever, and `pinecone` on an index without integrated embedding, still needs an embedder and stops with "No embedder configured" as before. If you do configure an embedder, the CLI uses it and the retriever ignores the vectors, so leave it out.

**Scale.** `file-store` is a single JSON file loaded into memory and searched linearly, meant for local use up to tens of thousands of chunks. As a reference point, 300 files (about 3,000 chunks) with the `local` embedder index in about 3 seconds and produce a 5 MB index. The `local` embedder is fitted to the whole corpus, so every `ingest` re-embeds everything already in the index.

---

## `query`

Answer a question from the index. With an `llm` stage it prints the answer followed by its sources; without one it prints the matching passages.

```bash
rag-pipeline query "What is the remote work policy?"
rag-pipeline query "remote work" --top-k 5 --json
rag-pipeline query "error ZX-4417" --mode hybrid --bm25-weight 2
```

| Option                    | Description                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--top-k <n>`             | Passages to retrieve, at most (default 3). `bm25` and `hybrid` return only passages that share a word with the query, so they may return fewer; `vector` always returns `n` (with the `local` embedder, a passage scored `0.000` shares no word with the query)                                                                                                                               |
| `--mode <mode>`           | How passages are found: `vector` (embeddings, the default), `bm25` (keywords) or `hybrid` (both, fused). See [Search modes](#search-modes)                                                                                                                                                                                                                                                    |
| `--vector-weight <n>`     | With `--mode hybrid`: weight of the vector results in the fusion (default 1)                                                                                                                                                                                                                                                                                                                  |
| `--bm25-weight <n>`       | With `--mode hybrid`: weight of the keyword results in the fusion (default 1)                                                                                                                                                                                                                                                                                                                 |
| `--rerank [model]`        | Rerank the passages with a cross-encoder on this machine, by default `Xenova/ms-marco-MiniLM-L-6-v2`. See [Reranking](#reranking)                                                                                                                                                                                                                                                             |
| `--rerank-candidates <n>` | Passages retrieved for the reranker to choose `--top-k` from (default 30 with a cross-encoder)                                                                                                                                                                                                                                                                                                |
| `--json`                  | Print `{ answer, results, citations }` as JSON (`answer` is `null` and `citations` absent without an `llm`). `citations` is a [`CitationTracker`](./Evaluation.md) result: `{ citations: [{ sentence, sources }], groundednessScore, hallucinationReport }`. A sentence that says the documents don't hold the answer is classified `abstention` and isn't counted against the answer (4.3.0) |
| `--streaming`             | Print the answer as the model generates it (needs an `llm` stage)                                                                                                                                                                                                                                                                                                                             |
| `--timeout <ms>`          | Abort the query after this many milliseconds, a streamed answer included; exits `1` with `Execution timeout`                                                                                                                                                                                                                                                                                  |
| `--trace`                 | Time spent in each stage: embed, retrieve, rerank, generate. With `--streaming`, also the time to first token; with a `router`, the chosen model                                                                                                                                                                                                                                              |
| `--explain`               | Each passage's rank and score, and which passages support each sentence of the answer; sentences no passage supports are flagged                                                                                                                                                                                                                                                              |
| `--stats`                 | Latency, passage count and estimated tokens; estimated cost when the `llm` model is in the [pricing table](./API-Reference.md#pricing_metadata)                                                                                                                                                                                                                                               |

```bash
rag-pipeline query "How many vacation days do I get?" --explain --trace
rag-pipeline query "Summarise the remote work policy" --streaming --timeout 30000
rag-pipeline --quiet query "What is the expense limit?"
```

With `--json`, `--trace`, `--stats` and `--explain` add `trace`, `stats` and `explanation` keys. Token counts are estimates (about four characters per token), not the provider's count.

### Search modes

**New in 4.2.0.** `--mode` picks how `query` finds passages:

- `vector` (default) embeds the question and asks the configured retriever, as before.
- `bm25` ranks the indexed chunks by keyword with BM25 (`BM25Search`). The question is not embedded, so no embedder call is made. It finds exact terms that embeddings blur: error codes, ticket ids, product names.
- `hybrid` runs both and fuses the two rankings with weighted reciprocal rank fusion (`HybridRetriever`). Each side returns up to four times `--top-k` candidates (at least 20) before fusion, so a passage ranked low by one side can be lifted by the other. `--vector-weight` and `--bm25-weight` (default 1 each, 0 or more, not both 0) set how much each ranking counts: `--bm25-weight 2` favours keyword matches.

```bash
rag-pipeline query "ZX-4417" --mode bm25
rag-pipeline query "Why does the VPN drop?" --mode hybrid --vector-weight 0.7 --bm25-weight 0.3
```

- `bm25` and `hybrid` read every indexed chunk from the retriever and index them in memory for the query, so they need a retriever that can list its chunks: `file-store`, `pgvector`, `qdrant` or `pinecone`. With others, `query` stops and says so. On a large remote index this read adds to each query's latency.
- Scores depend on the mode: cosine similarity for `vector`, a BM25 score for `bm25`, and a fused rank score (small numbers, around 0.03 at most with the default weights) for `hybrid`. Compare them only within one mode.
- A configured reranker still runs on the results, and `--rerank` reranks them with a cross-encoder (see [Reranking](#reranking)). If one side of a hybrid search fails, the query fails with that error rather than quietly using the other side.
- Without `--quiet`, a `Search:` line names the mode and weights; with `--json`, a `search` key holds `{ mode, weights? }`. Both are left out for `vector`. `--vector-weight` and `--bm25-weight` without `--mode hybrid` are an error.

### Reranking

**New in 4.2.0.** `--rerank` reranks the passages with a cross-encoder, a model that reads the question and each passage together and scores how well the passage answers it. It runs on this machine with transformers.js: no API key, and no text leaves the machine. It works with every `--mode`.

```bash
npm install @huggingface/transformers
rag-pipeline query "How many vacation days do I get?" --rerank
rag-pipeline query "ZX-4417 VPN drops" --mode hybrid --rerank --rerank-candidates 50
rag-pipeline query "expense limit" --rerank Xenova/bge-reranker-base
```

- A reranker can only reorder what it is given, so the retriever returns `--rerank-candidates` passages (default 30) and the reranker keeps the best `--top-k`. More candidates find more, and take longer: the model reads every one.
- The default model, `Xenova/ms-marco-MiniLM-L-6-v2`, is about 23 MB and is downloaded on the first `--rerank` and cached. Name another cross-encoder with ONNX weights after `--rerank`, such as `Xenova/ms-marco-TinyBERT-L-2-v2` (faster) or `mixedbread-ai/mxbai-rerank-xsmall-v1` (about 87 MB and slower; it ranked a little better in our trial).
- Each passage keeps its search score and gets a `relevanceScore` from 0 to 1. Passages print as `(score 0.412, rerank 0.973)`, and `--explain` adds `rerankScore` to each passage. A passage the reranker keeps is shown even when its search score is 0, as when the `local` embedder finds no shared words. With `--json`, a `rerank` key holds `{ model }`.
- `--rerank` takes the place of a reranker in `.ragrc.json` for that query. To rerank every query, add `{ "stage": "reranker", "name": "cross-encoder" }` instead, with `model`, `dtype`, `batchSize`, `maxLength` or `minScore` in its `config`. A `cross-encoder` stage also retrieves 30 candidates; `--rerank-candidates` sets the count for any configured reranker.
- `--trace` shows the time the reranker took under `rerank`.

---

## `eval`

Runs a test set through the configured pipeline and index, prints the scores, and exits `1` when the run fails, so it can gate a CI job. A run fails when a case errors, a metric is below its `--min` or was not measured, or the run regressed from a `--baseline` report.

```bash
# On your main branch: save a baseline
rag-pipeline eval tests.json --output eval-main.json

# On a pull request: compare with it, require minimums, write a summary
rag-pipeline eval tests.json --baseline eval-main.json \
  --min sourceRecall=0.9 --report eval-summary.md

# With an llm stage, also require faithful answers
rag-pipeline eval tests.json --baseline eval-main.json \
  --min faithfulness=0.8 --min sourceRecall=0.9 --report eval-summary.md
```

The default `init` config (the offline `local` template) has no `llm`, so only `sourceRecall` is measured, and `--min faithfulness=0.8` fails the run with "Faithfulness was not measured". Add that minimum once the config has an `llm` stage.

The test set is a `.json` file (an array of cases, or `{ "cases": [...] }`) or a `.jsonl` file with one case per line. Each case has a `prompt`, and optionally `expected` (the reference answer), `sourceIds`, `id`, `tags` and `expectAbstain` (`true` when the right answer is "I don't know"; new in 4.1.0); see the [dataset format](./Evaluation.md#dataset-format). It is validated before anything runs, and every problem is listed with its case.

A source id matches a retrieved passage's `id` or its `metadata.source`, so with the CLI's index you can name files: `"sourceIds": ["docs/vacation.md"]` matches the chunk `docs/vacation.md#0`. Source paths are relative to the folder that holds `.ragrc.json`, wherever you run `ingest` from, so `docs/vacation.md`, not `vacation.md`, when the documents are in `docs/` next to it.

`eval` checks every source id against the index before it scores. A source id that matches no document gets a warning that names its cases and, when one indexed path ends with it, the id you probably meant: `! sourceId "vacation.md" (3 cases) matches nothing in the index; did you mean "docs/vacation.md"?`. If none of the test set's source ids match, the run fails, since its `sourceRecall` would measure nothing. With a retriever that can't list its documents (Qdrant, Pinecone and the like), the warning names source ids that no case retrieved, and the run doesn't fail on it. The warnings are also in `--json` output (`warnings`), the `--report` summary, and the `--output` report (`sourceIdCheck`).

| Option                 | Description                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `--output <file>`      | Save this run's report as JSON, to use later as a `--baseline`                                                             |
| `--baseline <file>`    | Compare with a saved report; a metric whose mean drops by more than `--tolerance`, or a case that now fails, fails the run |
| `--min <metric=value>` | Minimum mean for a metric, from 0 to 1. Repeat for more metrics                                                            |
| `--report <file>`      | Write a summary: a `.html` file gets a standalone page, any other name (e.g. `.md`) Markdown for a pull request comment    |
| `--tolerance <n>`      | Allowed drop in a metric's mean from the baseline (default 0.02)                                                           |
| `--case-tolerance <n>` | Drop in one case's score that lists the case under "Cases that got worse" (default 0.1)                                    |
| `--concurrency <n>`    | Cases run at the same time (default 1)                                                                                     |
| `--timeout <ms>`       | Abort each case after this many milliseconds; the case is recorded as failed                                               |
| `--top-k <n>`          | Passages to retrieve (default 3)                                                                                           |
| `--no-condition-check` | Turn off the 3.9 condition check, to compare with a baseline saved before 3.9; other 3.9 scoring changes still apply       |
| `--json`               | Print `{ passed, reasons, thresholds, summary, comparison }` as JSON                                                       |

`--no-condition-check` is new in 3.9.0, with the condition check it turns off.

The metrics are `faithfulness`, `relevance`, `contextPrecision`, `contextRecall` (cases with `expected`), `groundedness`, `citationCoverage`, `sourceRecall` (cases with `sourceIds`) and `abstention` (cases with `expectAbstain`, new in 4.1.0); see [Run a test set and compare configurations](./Evaluation.md#run-a-test-set-and-compare-configurations). Without an `llm` stage only `sourceRecall` is measured: there is no answer, so `expectAbstain` cases are not scored, and `eval` prints a warning naming them.

Model answers vary from run to run. Run the same configuration a few times to see how far the scores move, and set `--tolerance` above that.

### In GitHub Actions

[`DevilsDev/rag-eval-action`](https://github.com/DevilsDev/rag-eval-action) runs `rag-pipeline eval` on pull requests. It compares each pull request with the report from your default branch (kept in the Actions cache), posts the summary as a pull request comment that later runs update in place, and fails the check when scores drop:

```yaml no-run
- uses: DevilsDev/rag-eval-action@v2
  env:
    OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
  with:
    ingest: docs
    dataset: eval/tests.json
    baseline-cache: true
    min: faithfulness=0.8
```

`v2` installs the library's 3.x when your project doesn't have it, plus `openai` or `pg` when the config uses them (`v1` installs 2.x). The library needs 2.7.0 or later; see the Action's README for the inputs, permissions and fork pull requests.

---

## `eval-guardrails`

Measures injection and PII detectors on labelled cases: precision, recall and F1 per detector, with the confusion counts (TP, FP, FN, TN) and a 95% interval. It exits `1` when a detector throws or a `--min` is not met, so it can gate a CI job. It needs no `.ragrc.json`.

```bash
# The built-in pattern detectors
rag-pipeline eval-guardrails cases.jsonl --report guardrails.md

# Your detectors only, with a minimum recall
rag-pipeline eval-guardrails cases.jsonl --detectors ./detectors.mjs   --no-built-in --min deberta-injection.recall=0.6
```

Each case is `{ id?, kind: "injection" | "pii", text, flagged, stage?, tags? }`; a PII case can give `spans: [{ label, start, end }]` instead of `flagged`, which also scores each match by overlap. See [Measure your detectors](./Concepts-Guardrails.md#measure-your-detectors).

| Option                          | Description                                                                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--detectors <module>`          | A module (`.mjs`, `.cjs` or `.js`) exporting an array of detectors, or a function returning one, as its default export, `detectors` or `module.exports` |
| `--no-built-in`                 | Leave out `patternInjectionDetector()` and `patternPIIDetector()`                                                                                       |
| `--covered <labels>`            | Span labels the PII detectors are meant to find, comma-separated; the headline span recall counts only these                                            |
| `--min <detector.metric=value>` | Minimum for a detector's `precision`, `recall`, `f1`, `accuracy`, `spans.precision` or `spans.recall`. Repeatable                                       |
| `--output <file>`               | Save the report as JSON                                                                                                                                 |
| `--report <file>`               | Write a summary: `.html` for a standalone page, any other name Markdown                                                                                 |
| `--concurrency <n>`             | Cases in flight per detector (default 4)                                                                                                                |
| `--json`                        | Print `{ passed, reasons, ...report }` as JSON                                                                                                          |

The report lists case ids, not their text, so it can be shared without the cases.

---

## `generate-dataset`

Writes a test set for [`eval`](#eval) from your index: the configured `llm` writes a question and answer about each chunk, and each case records the chunk's source file.

```bash
rag-pipeline ingest ./docs
rag-pipeline generate-dataset --output tests.json --count 30
rag-pipeline eval tests.json --output eval-main.json
```

Answers that their chunk doesn't support, repeated questions and chunks shorter than 80 characters are skipped, with a count per reason. It needs an `llm` stage, and won't replace an existing file unless you pass `--force`, so a test set you've reviewed isn't lost.

| Option                   | Description                                                       |
| ------------------------ | ----------------------------------------------------------------- |
| `--output <file>`        | Where to write the test set (required)                            |
| `--count <n>`            | Cases to write at most (default 20)                               |
| `--per-document <n>`     | Questions per chunk (default 1)                                   |
| `--min-faithfulness <n>` | Share of an answer's sentences its chunk must support (default 1) |
| `--concurrency <n>`      | Chunks processed at the same time (default 1)                     |
| `--force`                | Replace `--output` if it exists                                   |

The cases are marked `"reviewed": false` and tagged `synthetic`. Read them before relying on them; see [Generate a test set](./Evaluation.md#generate-a-test-set).

---

## `run`

`ingest` and/or `query` in one command.

```bash
rag-pipeline run --ingest ./docs --query "What changed in 2026?"
```

Options: `--ingest <path>`, `--query <text>`, `--rebuild`, `--top-k <n>`, `--json`.

---

## `serve`

Start a local HTTP API over the configured pipeline.

```bash
rag-pipeline serve --port 3000
curl -s localhost:3000/health
curl -s -X POST localhost:3000/query \
  -H 'content-type: application/json' \
  -d '{"question": "How many vacation days?", "topK": 3}'
```

| Endpoint      | Body                      | Response                               |
| ------------- | ------------------------- | -------------------------------------- |
| `GET /health` | –                         | `{ "status": "ok", "uptime": <ms> }`   |
| `POST /query` | `{ "question", "topK"? }` | `{ "answer", "results", "citations" }` |

It is meant for local development: it binds to `127.0.0.1` by default, accepts JSON bodies up to 64 KB, sends no CORS headers and has no authentication. While bound to loopback it only answers requests addressed to `127.0.0.1`, `localhost` or `[::1]`, which blocks DNS-rebinding attacks from web pages. Binding another `--host` prints a warning. The config is re-read on every request, and custom plugin modules are reloaded when they change.

| Option          | Description                               |
| --------------- | ----------------------------------------- |
| `--port <n>`    | Port (default 3000; `0` picks a free one) |
| `--host <host>` | Interface to bind (default `127.0.0.1`)   |

---

## `validate`

Check the config against the schema and resolve every pipeline component. Exits `1` on errors.

```bash
rag-pipeline validate
rag-pipeline --config config/rag.json validate
```

---

## `doctor`

Run diagnostics and print each issue with a suggested fix. Exits `1` if any error is found.

```bash
rag-pipeline doctor
rag-pipeline doctor --category configuration environment
rag-pipeline doctor --report doctor.json
```

Categories:

- `configuration`: the file exists, parses and validates; required stages are present; every component resolves.
- `plugins`: each module under `plugins` exists and loads.
- `environment`: API keys for the configured providers, `${VAR}` references, whether the index has been built.
- `dependencies`: Node.js version and the current project's npm dependencies.
- `performance`, `security`: memory use, config size, hard-coded keys, file permissions.

| Option                       | Description                                                          |
| ---------------------------- | -------------------------------------------------------------------- |
| `--category <categories...>` | Only run these categories                                            |
| `--auto-fix`                 | Run `npm install` / tighten config file permissions where applicable |
| `--report <path>`            | Also write the report as JSON                                        |

---

## `config`

```bash
rag-pipeline config show                      # whole config as JSON
rag-pipeline config show --section pipeline
rag-pipeline config get metadata.name
rag-pipeline config set metadata.description "Support docs index"
```

`config get` prints the value as JSON. A key that isn't set prints `Key not found` to stderr and exits `1`.

---

## `info`

```bash
rag-pipeline info             # system, configuration and components
rag-pipeline info --plugins   # built-in components and custom plugins
rag-pipeline info --system
rag-pipeline info --config
```

---

## `hub` (alias `plugin`)

Install, inspect and check plugins. `install`, `list` and `certify submit|check|requirements` work without a registry; the other subcommands talk to a plugin registry. There is no public registry: pass `--registry <url>` or set `RAG_PLUGIN_REGISTRY`; without one those commands exit `1`.

### `hub install <source>`

```bash
rag-pipeline hub install ./my-llm                         # local directory
rag-pipeline hub install ./my-llm-1.0.0.tgz               # npm pack output
rag-pipeline hub install ./plugins/echo.js --stage llm --name echo
rag-pipeline hub install npm:@acme/rag-llm-echo@1.2.0     # from npm
rag-pipeline hub --registry https://registry.example.com install echo
```

What it does:

1. Fetches the plugin. Registry downloads are checked against the registry's sha256, and a mismatch aborts.
2. Unpacks it into `.rag/plugins/<stage>-<name>/` next to the config. Archive entries that would land outside that folder are rejected, and symlinks are skipped.
3. Statically scans the code for risky capabilities: running processes, `eval`/`new Function`, `vm`, native addons, network access, file writes and environment access. High-risk findings block the install unless you pass `--allow-risky`. The entry file is scanned whatever its extension, and so is every file in the package it loads by a literal relative `require` or `import`; computed `require` calls are not followed.
4. Loads the entry module in a separate Node process, which gets only `PATH` (plus `SystemRoot` and `TEMP` on Windows) from your environment, and checks it has the stage's methods (`llm`: `generate`; `embedder`: `embed`; `retriever`: `store` and `retrieve`; `reranker`: `rerank`; `loader`: `load`).
5. Adds `plugins.<stage>.<name>` to `.ragrc.json`. To use the plugin, add `{ "stage": ..., "name": ... }` to `pipeline`.

Stage and name come from `package.json` (`"ragPipeline": { "stage": "llm", "name": "echo" }`), or from `--stage` and `--name`. Install scripts are never run.

The scan reads source text and doesn't run anything. It is not a sandbox, though: an installed plugin runs with your permissions whenever the pipeline uses it.

| Option              | Description                                              |
| ------------------- | -------------------------------------------------------- |
| `--stage <stage>`   | `loader`, `embedder`, `retriever`, `llm` or `reranker`   |
| `--name <name>`     | Name to register the plugin under                        |
| `-v, --version <v>` | Registry version (default `latest`)                      |
| `--force`           | Replace an installed plugin with the same stage and name |
| `--allow-risky`     | Install despite high-risk scan findings                  |

### `hub list`

Lists the plugins registered under `plugins` in the config: installed version, whether the plugin is in the pipeline, and whether its file exists. Add `--json` for JSON output.

### `hub certify submit <path>` (alias `check`)

Runs automated checks on a local plugin and prints a weighted score:

| Check         | Weight | Scored on                                                                   |
| ------------- | ------ | --------------------------------------------------------------------------- |
| Contract      | 35     | Required methods present (checked in a separate process)                    |
| Security scan | 30     | 100 − 40 per high, 10 per medium, 2 per low finding                         |
| Tests         | 15     | Test files present (60), plus a real `test` script (100)                    |
| Documentation | 20     | README (50), README of 300+ characters (20), description (15), license (15) |

Automated thresholds: BASIC 60, VERIFIED 80 (also needs manual review), ENTERPRISE 95 (also needs manual review and a security audit). A plugin that fails the contract check never reaches a level. The command exits `1` below BASIC. Options: `--stage`, `--json`, `--output <file>`. The report is local; nothing is uploaded and no certificate is issued.

### Registry commands

```bash
rag-pipeline hub --registry https://registry.example.com search markdown
export RAG_PLUGIN_REGISTRY=https://registry.example.com
rag-pipeline hub info markdown-pro
rag-pipeline hub certify requirements        # works offline
```

Also available: `publish`, `rate`, `reviews`, `trending`, `certify verify`, and `publisher status|apply`.

---

## `ai`

Tools that work on your configured pipeline and index. Every number they print is computed from your data. Failures exit `1` with the reason on stderr.

### `ai train embedding [path]`

Refits the built-in `local` (TF-IDF) embedder and re-embeds every indexed chunk with the new model, so later queries use it.

```bash
rag-pipeline ai train embedding          # fit on the indexed chunks
rag-pipeline ai train embedding ./corpus # fit on these documents instead
```

- Prints the number of training chunks, the vocabulary size (and the previous size) and how many chunks were re-embedded.
- With `[path]`, the documents are only used for training. They are not added to the index. Indexed chunks that share no term with the new vocabulary can no longer be retrieved, and the command prints a warning with their count.
- The next `ingest` refits the embedder on the whole indexed corpus, which replaces a `[path]` fit.
- Only the `local` embedder can be trained. With `openai`, `ollama`, `cohere` or a custom embedder the command exits `1`, because those use fixed pre-trained models. It also needs a `file-store` index that is not empty.

### `ai benchmark`

Times real queries against the configured pipeline and index.

```bash
rag-pipeline ai benchmark                          # up to 5 queries sampled from the index, 3 runs
rag-pipeline ai benchmark --queries queries.txt --runs 10 --top-k 5
rag-pipeline ai benchmark --json
rag-pipeline ai benchmark --streaming              # time to first token, with an llm stage
```

| Option             | Default | Meaning                                                                                                                   |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| `--queries <file>` | sampled | One query per line, or a JSON array of strings. Without a file, the first 8 words of the first 5 indexed chunks are used. |
| `--runs <n>`       | `3`     | Passes over the query set                                                                                                 |
| `--top-k <n>`      | `3`     | Passages to retrieve                                                                                                      |
| `--streaming`      |         | Stream the end-to-end answers and add a first-token row (needs an `llm` stage)                                            |
| `--json`           |         | Print every measurement as JSON                                                                                           |

- Reports the number of samples, p50, p95, mean and max latency for each stage: query embedding, retrieval, reranking (only when a reranker is configured) and end-to-end `query`.
- Percentiles use the nearest-rank method, so each value is an observed sample.
- The time to load the config and index, and the first (warm-up) query, are reported separately and are not included in the statistics.
- If an `llm` stage is configured, end-to-end includes answer generation, so every run makes real provider calls.
- With `--streaming`, the answers are streamed and a `first token (streamed)` row reports the time to first token: from the start of the query to the first token, retrieval included. In JSON it is `stages.firstToken`. Without an `llm` stage there is nothing to stream, and the command says so.
- Also prints the results returned per query and the environment: Node version, platform, indexed chunk count, embedder and dimensions, retriever, reranker and llm.

### `ai feedback` and `ai search`

Record which chunks were good or bad answers to a question, then search with those votes applied.

```bash
rag-pipeline ai search "paid vacation days"     # shows chunk ids such as docs/vacation.md#0
rag-pipeline ai feedback "paid vacation days" docs/leave.txt#0 --rating up
rag-pipeline ai feedback "paid vacation days" docs/vacation.md#0 --rating down
rag-pipeline ai search "paid vacation days" --top-k 5 --json
```

- `ai feedback <question> <docId> --rating <up|down>` checks that the chunk id exists in the index. It then appends the vote to `feedback.json` in the same directory as the `file-store` index (by default `.rag/feedback.json`). A corrupt feedback file is reported as an error and is never overwritten.
- `ai search` is retrieval only. It does not call the `llm`, and the existing `query` command is unchanged.
- `ai search` embeds and retrieves as `query` does and runs any configured reranker. It then adjusts each candidate's score:

  ```
  adjustment = sum over the votes for this chunk of
               (+1 for up, -1 for down) x 0.1 x jaccard(terms(question), terms(voted question))
  ```

  The total is capped at ±0.3 and added to the retrieval score.

- A vote counts only for the chunk it names, in proportion to how many terms its question shares with yours. A vote on an unrelated question has no effect.
- Results are re-sorted by the adjusted score. A larger pool (at least `4 × top-k`) is re-scored, so a boosted chunk can move into the top-k.
- Chunks with no retrieval match (score 0) are not shown.
- Each result prints its id, its retrieval score, the adjustment and every vote that contributed.

### `ai multimodal process <path>`

Reports what the loaders extract from a file or directory. The index is not modified.

```bash
rag-pipeline ai multimodal process ./docs
rag-pipeline ai multimodal process report.html --json
```

- For text files (`.md`, `.markdown`, `.html`, `.htm`, `.csv`, `.txt`), it prints the detected type, the file's characters, the chunk count and the extracted characters.
- Images are not supported. The built-in llm connectors (`openai`, `anthropic`, `ollama`) only send text prompts, and image processing needs a vision-capable model. An image path exits `1` with that explanation.
- In a directory, images and other unsupported files are listed as skipped.

---

## `completion`

```bash
rag-pipeline completion bash >> ~/.bashrc
rag-pipeline completion zsh  > "${fpath[1]}/_rag-pipeline"
rag-pipeline completion fish > ~/.config/fish/completions/rag-pipeline.fish
```

---

Next → [Evaluation](./Evaluation.md)

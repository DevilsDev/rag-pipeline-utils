---
mdx:
  format: md
---

# Function: loadDocuments()

```ts
function loadDocuments(inputPath, options?): Promise<object[]>;
```

Load a file, or every supported file under a directory, as documents ready
for a retriever's `store()`: the same loaders, chunks and ids as
`rag-pipeline ingest`.

Reads `.md`, `.markdown`, `.txt` and `.csv` with no extra packages.
`.html` and `.htm` need `npm install jsdom`; `.pdf` and `.docx` need
`npm install unpdf mammoth`. Reading a directory skips `.pdf` and `.docx`
files whose parser is missing, with one `RAG_SKIPPED_MISSING_PEER`
warning per type; a single such file, or any HTML file without jsdom,
throws an error with code `MISSING_DEPENDENCY`.

Each chunk's id is `<source>#<n>`, where `source` is the file's path
relative to `baseDir` with forward slashes (`docs/vacation.md#0`), so an
eval case's `sourceIds: ["docs/vacation.md"]` matches it.

## Parameters

| Parameter          | Type                        | Description                          |
| ------------------ | --------------------------- | ------------------------------------ |
| `inputPath`        | `string`                    | File or directory                    |
| `options?`         | \{ `baseDir?`: `string`; \} | -                                    |
| `options.baseDir?` | `string`                    | Sources and ids are relative to this |

## Returns

`Promise`\<`object`[]\>

## Example

```ts
const docs = await loadDocuments("./docs");
const embedder = new LocalEmbedder();
embedder.train(docs.map((d) => d.content));
await retriever.store(docs);
```

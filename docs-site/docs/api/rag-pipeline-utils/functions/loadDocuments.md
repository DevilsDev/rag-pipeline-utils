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

| Parameter               | Type                                                                                                                                                                                | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `inputPath`             | `string`                                                                                                                                                                            | File or directory                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `options?`              | \{ `baseDir?`: `string`; `keepPages?`: \{ \[`x`: `string`\]: ( \| `number` \| \{ `page`: `number`; `reason?`: `string`; `text?`: `string`; \})[]; \}; `minPageChars?`: `number`; \} | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `options.baseDir?`      | `string`                                                                                                                                                                            | Sources and ids are relative to this                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `options.keepPages?`    | \{ \[`x`: `string`\]: ( \| `number` \| \{ `page`: `number`; `reason?`: `string`; `text?`: `string`; \})[]; \}                                                                       | PDF pages to load although they are under `minPageChars`, because they are short but complete: `{ "docs/handbook.pdf": [2] }`, or `[{ page: 2, reason: "..." }]` to say why. Add `text`, the page's text when you checked it, and the page is kept only while it still says that: after a change a `RAG_KEEP_PAGES_CHANGED` warning shows the old and the new text. Without it, a `RAG_KEEP_PAGES_NO_TEXT` warning gives the entry to use. Files are named as in `metadata.source`, pages counted from 1. Their chunks have `metadata.kept`, and the reason as `metadata.keptReason`. Listing a page also stops its `RAG_PAGES_LIKELY_SCAN` warning (an image covers much of the page, and its only text is in the header or footer) |
| `options.minPageChars?` | `number`                                                                                                                                                                            | PDF pages with fewer characters are left out, with a `RAG_PAGES_LOW_TEXT` warning that gives each page's count: run OCR on the file, then load it again. 0 leaves out only pages with no text (`RAG_PAGES_WITHOUT_TEXT`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Returns

`Promise`\<`object`[]\>

## Example

```ts
const docs = await loadDocuments("./docs");
const embedder = new LocalEmbedder();
embedder.train(docs.map((d) => d.content));
await retriever.store(docs);
```

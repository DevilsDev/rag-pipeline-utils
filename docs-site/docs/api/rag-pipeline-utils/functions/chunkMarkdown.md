---
mdx:
  format: md
---

# Function: chunkMarkdown()

```ts
function chunkMarkdown(markdown, options?): object[];
```

Chunk Markdown along its headings and return each chunk with the headings
it sits under.

A chunk never spans two sections. Each chunk starts with the headings
above it (for example `# Leave policy` then `## Vacation`), so a chunk
read on its own still says what it is about. Fenced code blocks and
tables are kept whole when they fit; a table that does not fit is cut
between rows and each piece repeats the header row, the row that names
its group ("Premium policy" with no other cells) and a short line above
the table. A list that does not fit repeats the line that introduces it
("The Premium policy covers:"). A code block that
does not fit is cut between lines and each piece keeps its fences. Text
that does not fit is cut at paragraph, line, sentence and word breaks.
YAML front matter is dropped.

## Parameters

| Parameter                  | Type                                                                                       | Description                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `markdown`                 | `string`                                                                                   | The Markdown text.                                                |
| `options?`                 | \{ `chunkSize?`: `number`; `decodeEntities?`: `boolean`; `includeHeadings?`: `boolean`; \} | -                                                                 |
| `options.chunkSize?`       | `number`                                                                                   | Maximum chunk length in characters, headings included.            |
| `options.decodeEntities?`  | `boolean`                                                                                  | Turn HTML entities such as `&amp;` into characters, outside code. |
| `options.includeHeadings?` | `boolean`                                                                                  | Start each chunk with the headings above it.                      |

## Returns

`object`[]

The chunks in document order; `headings` lists the heading texts above each chunk, outermost first.

## Example

```ts
// A retriever stores { id, content }: map each chunk to a document.
// (loadDocuments(path) reads files and does this for you.)
const docs = chunkMarkdown(markdown).map((chunk, i) => ({
  id: `handbook.md#${i}`,
  content: chunk.text,
  metadata: { source: "handbook.md", headings: chunk.headings },
}));
```

---
mdx:
  format: md
---

# Class: CrossEncoderReranker

Reranks documents with a cross-encoder run on this machine (by default
Xenova/ms-marco-MiniLM-L-6-v2, about 23 MB as q8, downloaded once and
cached). Implements the reranker contract: rerank(query, documents,
options). Create one and reuse it: the model loads on the first rerank.

Rerank more candidates than you keep: retrieve 20 to 50 passages and ask
for the top 3 to 5, so passages the retriever ranked low can move up.

## Example

```ts
const reranker = new CrossEncoderReranker();
const candidates = await retriever.retrieve({ query, topK: 30 });
const top = await reranker.rerank(query, candidates, { topK: 5 });
top[0].relevanceScore; // 0..1
```

## Extends

- `EventEmitter`

## Constructors

### Constructor

```ts
new CrossEncoderReranker(options?): CrossEncoderReranker;
```

#### Parameters

| Parameter                     | Type                                                                                                                                                                                                                             | Description                                                                                                                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `options?`                    | \{ `batchSize?`: `number`; `cacheDir?`: `string`; `dtype?`: `string`; `importTransformers?`: (`name`) => `Promise`\<`any`\>; `localFilesOnly?`: `boolean`; `maxLength?`: `number`; `minScore?`: `number`; `model?`: `string`; \} | -                                                                                                                                                                                                      |
| `options.batchSize?`          | `number`                                                                                                                                                                                                                         | Query and passage pairs per model call                                                                                                                                                                 |
| `options.cacheDir?`           | `string`                                                                                                                                                                                                                         | Where downloaded models are kept. By default transformers.js uses `node_modules/@huggingface/transformers/.cache`, one copy per project; point it outside `node_modules` to share it or cache it in CI |
| `options.dtype?`              | `string`                                                                                                                                                                                                                         | Weights to load: 'fp32', 'fp16', 'q8', 'q4'                                                                                                                                                            |
| `options.importTransformers?` | (`name`) => `Promise`\<`any`\>                                                                                                                                                                                                   | Loads the library; for tests                                                                                                                                                                           |
| `options.localFilesOnly?`     | `boolean`                                                                                                                                                                                                                        | Never download; use only models already in the cache or at a local path                                                                                                                                |
| `options.maxLength?`          | `number`                                                                                                                                                                                                                         | Tokens per pair; a longer passage is cut at the end                                                                                                                                                    |
| `options.minScore?`           | `number`                                                                                                                                                                                                                         | Leave out documents scoring below this, 0..1                                                                                                                                                           |
| `options.model?`              | `string`                                                                                                                                                                                                                         | A cross-encoder (text-classification model scoring query and passage pairs) on the Hugging Face Hub with ONNX weights, or a local path                                                                 |

#### Returns

`CrossEncoderReranker`

#### Overrides

`EventEmitter.constructor`

## Properties

| Property                              | Type  |
| ------------------------------------- | ----- |
| <a id="property-config"></a> `config` | `any` |

## Accessors

### model

#### Get Signature

```ts
get model(): string;
```

##### Returns

`string`

The model name

## Methods

### dispose()

```ts
dispose(): Promise<void>;
```

Free the model. The next rerank loads it again.

#### Returns

`Promise`\<`void`\>

---

### load()

```ts
load(): Promise<void>;
```

Load the model (downloading it the first time). Called by the first
rerank; call it yourself to download ahead of time.

#### Returns

`Promise`\<`void`\>

---

### rerank()

```ts
rerank<T>(
   query,
   documents,
   options?
): Promise<(T & object)[]>;
```

Rerank documents by the cross-encoder's relevance score.

#### Type Parameters

| Type Parameter                                        | Description |
| ----------------------------------------------------- | ----------- |
| <a id="type-parameter-t"></a> `T` _extends_ `unknown` |             |

#### Parameters

| Parameter         | Type                                               | Description                                       |
| ----------------- | -------------------------------------------------- | ------------------------------------------------- |
| `query`           | `string`                                           | The search query                                  |
| `documents`       | (`string` \| `T`)[]                                | Documents to rerank (a string becomes `{ text }`) |
| `options?`        | \{ `signal?`: `AbortSignal`; `topK?`: `number`; \} | -                                                 |
| `options.signal?` | `AbortSignal`                                      | Checked before each batch                         |
| `options.topK?`   | `number`                                           | Maximum number of results to return               |

#### Returns

`Promise`\<(`T` & `object`)[]\>

Reranked
documents, best first, with .relevanceScore (0..1)

---

### score()

```ts
score(
   query,
   passages,
   options?
): Promise<number[]>;
```

Relevance of each passage to the query.

#### Parameters

| Parameter         | Type                            | Description               |
| ----------------- | ------------------------------- | ------------------------- |
| `query`           | `string`                        | The search query          |
| `passages`        | `string`[]                      | Passage texts             |
| `options?`        | \{ `signal?`: `AbortSignal`; \} | -                         |
| `options.signal?` | `AbortSignal`                   | Checked before each batch |

#### Returns

`Promise`\<`number`[]\>

One score, 0..1, per passage

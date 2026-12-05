---
mdx:
  format: md
---

# Class: TransformersEmbedder

Sentence embeddings computed on this machine with transformers.js: no API
key, and nothing leaves the machine once the model is downloaded (about
23 MB for the default, cached after the first run). Unlike the TF-IDF
LocalEmbedder it matches meaning, not only shared words, and needs no
training on your documents, so it works with any vector store.

## Extends

- [`BaseConnector`](BaseConnector.md)

## Constructors

### Constructor

```ts
new TransformersEmbedder(options?): TransformersEmbedder;
```

#### Parameters

| Parameter                     | Type                                                                                                                                                                                                                                                                                   | Description                                                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `options?`                    | \{ `cacheDir?`: `string`; `documentPrefix?`: `string`; `dtype?`: `string`; `importTransformers?`: (`name`) => `Promise`\<`any`\>; `localFilesOnly?`: `boolean`; `model?`: `string`; `normalize?`: `boolean`; `pooling?`: `"mean"` \| `"cls"` \| `"none"`; `queryPrefix?`: `string`; \} | -                                                                                                                                      |
| `options.cacheDir?`           | `string`                                                                                                                                                                                                                                                                               | Where downloaded models are kept                                                                                                       |
| `options.documentPrefix?`     | `string`                                                                                                                                                                                                                                                                               | Text put before documents (e5: 'passage: ')                                                                                            |
| `options.dtype?`              | `string`                                                                                                                                                                                                                                                                               | Weights to load: 'fp32', 'fp16', 'q8', 'q4'                                                                                            |
| `options.importTransformers?` | (`name`) => `Promise`\<`any`\>                                                                                                                                                                                                                                                         | Loads the library; for tests                                                                                                           |
| `options.localFilesOnly?`     | `boolean`                                                                                                                                                                                                                                                                              | Never download; use only models already in the cache or at a local path                                                                |
| `options.model?`              | `string`                                                                                                                                                                                                                                                                               | A feature-extraction model on the Hugging Face Hub with ONNX weights, or a local path                                                  |
| `options.normalize?`          | `boolean`                                                                                                                                                                                                                                                                              | L2-normalize the vectors                                                                                                               |
| `options.pooling?`            | `"mean"` \| `"cls"` \| `"none"`                                                                                                                                                                                                                                                        | How token vectors become one                                                                                                           |
| `options.queryPrefix?`        | `string`                                                                                                                                                                                                                                                                               | Text put before queries, for models trained with one (e5: 'query: ', bge: 'Represent this sentence for searching relevant passages: ') |

#### Returns

`TransformersEmbedder`

#### Overrides

[`BaseConnector`](BaseConnector.md).[`constructor`](BaseConnector.md#constructor)

## Properties

| Property                                    | Type      | Inherited from                                                                         |
| ------------------------------------------- | --------- | -------------------------------------------------------------------------------------- |
| <a id="property-connected"></a> `connected` | `boolean` | [`BaseConnector`](BaseConnector.md).[`connected`](BaseConnector.md#property-connected) |
| <a id="property-name"></a> `name`           | `string`  | [`BaseConnector`](BaseConnector.md).[`name`](BaseConnector.md#property-name)           |

## Accessors

### config

#### Get Signature

```ts
get config(): object;
```

Connector settings. Secret fields such as `apiKey` are readable here but
not enumerable, so they don't appear when the connector is logged.

##### Returns

`object`

#### Set Signature

```ts
set config(value): void;
```

##### Parameters

| Parameter | Type     |
| --------- | -------- |
| `value`   | `object` |

##### Returns

`void`

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`config`](BaseConnector.md#config)

---

### dimensions

#### Get Signature

```ts
get dimensions(): number;
```

##### Returns

`number`

Vector length, once the model has run

## Methods

### \[custom\]()

```ts
[custom](): string;
```

What console.log and util.inspect show: no settings, no credentials.

#### Returns

`string`

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`[custom]`](BaseConnector.md#custom)

---

### connect()

```ts
connect(): Promise<void>;
```

Establish the connection.
Override in subclass for custom connection logic.

#### Returns

`Promise`\<`void`\>

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`connect`](BaseConnector.md#connect)

---

### disconnect()

```ts
disconnect(): Promise<void>;
```

Tear down the connection.
Override in subclass for custom disconnection logic.

#### Returns

`Promise`\<`void`\>

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`disconnect`](BaseConnector.md#disconnect)

---

### dispose()

```ts
dispose(): Promise<void>;
```

Free the model. The next embed loads it again.

#### Returns

`Promise`\<`void`\>

---

### embed()

```ts
embed(text, options?): Promise<number[]>;
```

Embed a document.

#### Parameters

| Parameter         | Type                            | Description         |
| ----------------- | ------------------------------- | ------------------- |
| `text`            | `string`                        | -                   |
| `options?`        | \{ `signal?`: `AbortSignal`; \} | -                   |
| `options.signal?` | `AbortSignal`                   | Cancellation signal |

#### Returns

`Promise`\<`number`[]\>

---

### embedBatch()

```ts
embedBatch(texts, options?): Promise<number[][]>;
```

Embed many documents in one model call.

#### Parameters

| Parameter         | Type                            | Description         |
| ----------------- | ------------------------------- | ------------------- |
| `texts`           | `string`[]                      | -                   |
| `options?`        | \{ `signal?`: `AbortSignal`; \} | -                   |
| `options.signal?` | `AbortSignal`                   | Cancellation signal |

#### Returns

`Promise`\<`number`[][]\>

---

### embedQuery()

```ts
embedQuery(query, options?): Promise<number[]>;
```

Embed a query (with `queryPrefix`, when set).

#### Parameters

| Parameter         | Type                            | Description         |
| ----------------- | ------------------------------- | ------------------- |
| `query`           | `string`                        | -                   |
| `options?`        | \{ `signal?`: `AbortSignal`; \} | -                   |
| `options.signal?` | `AbortSignal`                   | Cancellation signal |

#### Returns

`Promise`\<`number`[]\>

---

### getCacheKey()

```ts
getCacheKey(role): string;
```

Cache identity for createRagPipeline({ cache }).

#### Parameters

| Parameter | Type                    | Description |
| --------- | ----------------------- | ----------- |
| `role`    | `"embedder"` \| `"llm"` | -           |

#### Returns

`string`

---

### getInfo()

```ts
getInfo(): object;
```

Return basic information about the connector.

#### Returns

`object`

##### connected

```ts
connected: boolean;
```

##### name

```ts
name: string;
```

##### type

```ts
type: string;
```

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`getInfo`](BaseConnector.md#getinfo)

---

### isHealthy()

```ts
isHealthy(): Promise<boolean>;
```

Check whether the connector is healthy and operational.
Override in subclass for custom health checks.

#### Returns

`Promise`\<`boolean`\>

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`isHealthy`](BaseConnector.md#ishealthy)

---

### load()

```ts
load(): Promise<void>;
```

Load the model (downloading it the first time). Called by the first
embed; call it yourself to download ahead of time.

#### Returns

`Promise`\<`void`\>

---

### toJSON()

```ts
toJSON(): object;
```

What JSON.stringify sees: no settings, no credentials.

#### Returns

`object`

##### connected

```ts
connected: boolean;
```

##### name

```ts
name: string;
```

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`toJSON`](BaseConnector.md#tojson)

---

### withRetry()

```ts
withRetry(
   fn,
   retries?,
   delay?,
   opts?
): Promise<any>;
```

Retry wrapper for transient failures.

Only retryable errors are retried: network errors and HTTP
408/409/425/429/5xx (see isRetryableError). Other errors
(400, 401, 403, 404, aborts, errors with no status or network code) are
thrown immediately. Backoff is exponential with full jitter, starting at
`delay` and capped at `opts.maxDelay`; a Retry-After header on the error
is honoured (capped at `opts.maxDelay`). Emits a 'retry' event before
each retry.

#### Parameters

| Parameter           | Type                                                                                         | Description                                            |
| ------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `fn`                | `Function`                                                                                   | Async function to execute; receives the attempt number |
| `retries?`          | `number`                                                                                     | Maximum number of retry attempts                       |
| `delay?`            | `number`                                                                                     | Base backoff delay in ms                               |
| `opts?`             | \{ `maxDelay?`: `number`; `shouldRetry?`: (`err`) => `boolean`; `signal?`: `AbortSignal`; \} | -                                                      |
| `opts.maxDelay?`    | `number`                                                                                     | Upper bound for a single backoff delay                 |
| `opts.shouldRetry?` | (`err`) => `boolean`                                                                         | Override retry classification                          |
| `opts.signal?`      | `AbortSignal`                                                                                | Aborts the call and any pending backoff                |

#### Returns

`Promise`\<`any`\>

Result of the function

#### Throws

The first non-retryable error, or the last error once retries are exhausted

#### Inherited from

[`BaseConnector`](BaseConnector.md).[`withRetry`](BaseConnector.md#withretry)

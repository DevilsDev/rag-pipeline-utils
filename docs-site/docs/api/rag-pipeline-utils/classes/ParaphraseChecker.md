---
mdx:
  format: md
---

# Class: ParaphraseChecker

Local paraphrase check for checkAnswer: an NLI cross-encoder (by default
Xenova/nli-deberta-v3-xsmall: about 96 MB as q8 with its tokenizer,
downloaded once and cached) that scores whether a source passage entails an answer sentence.
Create one and reuse it: the model loads on the first check.

## Example

```ts
const paraphrase = new ParaphraseChecker();
const check = await checkAnswer({ answer, sources, paraphrase });
check.paraphrase.verdicts; // which sentences the model supported
```

## Constructors

### Constructor

```ts
new ParaphraseChecker(options?): ParaphraseChecker;
```

#### Parameters

| Parameter                     | Type                                                                                                                                                                                                      | Description                                                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `options?`                    | \{ `batchSize?`: `number`; `cacheDir?`: `string`; `dtype?`: `string`; `importTransformers?`: (`name`) => `Promise`\<`any`\>; `localFilesOnly?`: `boolean`; `model?`: `string`; `threshold?`: `number`; \} | -                                                                                                                                                                                                      |
| `options.batchSize?`          | `number`                                                                                                                                                                                                  | Pairs per model call                                                                                                                                                                                   |
| `options.cacheDir?`           | `string`                                                                                                                                                                                                  | Where downloaded models are kept. By default transformers.js uses `node_modules/@huggingface/transformers/.cache`, one copy per project; point it outside `node_modules` to share it or cache it in CI |
| `options.dtype?`              | `string`                                                                                                                                                                                                  | Weights to load: 'fp32', 'fp16', 'q8', 'q4'                                                                                                                                                            |
| `options.importTransformers?` | (`name`) => `Promise`\<`any`\>                                                                                                                                                                            | Loads the library; for tests                                                                                                                                                                           |
| `options.localFilesOnly?`     | `boolean`                                                                                                                                                                                                 | Never download; use only models already in the cache or at a local path                                                                                                                                |
| `options.model?`              | `string`                                                                                                                                                                                                  | A text-classification NLI model on the Hugging Face Hub with ONNX weights and an "entailment" label, or a local path                                                                                   |
| `options.threshold?`          | `number`                                                                                                                                                                                                  | Entailment probability, 0..1, from which a sentence counts as supported                                                                                                                                |

#### Returns

`ParaphraseChecker`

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

---

### threshold

#### Get Signature

```ts
get threshold(): number;
```

##### Returns

`number`

The entailment probability a sentence needs

## Methods

### dispose()

```ts
dispose(): Promise<void>;
```

Free the model. The next check loads it again.

#### Returns

`Promise`\<`void`\>

---

### entailment()

```ts
entailment(pairs): Promise<number[]>;
```

The probability that each premise entails its hypothesis.

#### Parameters

| Parameter | Type                     | Description                                              |
| --------- | ------------------------ | -------------------------------------------------------- |
| `pairs`   | \[`string`, `string`\][] | [premise (source passage), hypothesis (answer sentence)] |

#### Returns

`Promise`\<`number`[]\>

One probability, 0..1, per pair

---

### inference()

```ts
inference(pairs): Promise<object[]>;
```

The same with the probability that the premise contradicts the
hypothesis: 0 for a model without a "contradiction" label.

#### Parameters

| Parameter | Type                     | Description |
| --------- | ------------------------ | ----------- |
| `pairs`   | \[`string`, `string`\][] | -           |

#### Returns

`Promise`\<`object`[]\>

---

### load()

```ts
load(): Promise<void>;
```

Load the model (downloading it the first time). Called by the first
check; call it yourself to download ahead of time.

#### Returns

`Promise`\<`void`\>

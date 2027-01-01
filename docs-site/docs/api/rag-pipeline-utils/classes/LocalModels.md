---
mdx:
  format: md
---

# Class: LocalModels

Two small local models for checkAnswer's `localModels` option: about
180 MB together as q8, downloaded once and cached. Create one and reuse it:
the models load on the first check that needs them.

## Example

```ts
const localModels = new LocalModels();
const check = await checkAnswer({ question, answer, sources, localModels });
check.localModels.verdicts; // what the models changed, and why
```

## Constructors

### Constructor

```ts
new LocalModels(options?): LocalModels;
```

#### Parameters

| Parameter                     | Type                                                                                                                                                                                           | Description                                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `options?`                    | \{ `cacheDir?`: `string`; `dtype?`: `string`; `importTransformers?`: (`name`) => `Promise`\<`any`\>; `inferenceModel?`: `string`; `localFilesOnly?`: `boolean`; `questionModel?`: `string`; \} | -                                                                                                                                      |
| `options.cacheDir?`           | `string`                                                                                                                                                                                       | Where downloaded models are kept, as for ParaphraseChecker                                                                             |
| `options.dtype?`              | `string`                                                                                                                                                                                       | Weights to load: 'fp32', 'fp16', 'q8', 'q4'                                                                                            |
| `options.importTransformers?` | (`name`) => `Promise`\<`any`\>                                                                                                                                                                 | Loads the library; for tests                                                                                                           |
| `options.inferenceModel?`     | `string`                                                                                                                                                                                       | A text-classification NLI model on the Hugging Face Hub with ONNX weights and "entailment" and "contradiction" labels, or a local path |
| `options.localFilesOnly?`     | `boolean`                                                                                                                                                                                      | Never download; use only models already in the cache or at a local path                                                                |
| `options.questionModel?`      | `string`                                                                                                                                                                                       | A question-answering model trained on questions without an answer too (SQuAD 2), with ONNX weights, or a local path                    |

#### Returns

`LocalModels`

## Properties

| Property                              | Type  |
| ------------------------------------- | ----- |
| <a id="property-config"></a> `config` | `any` |

## Accessors

### models

#### Get Signature

```ts
get models(): string[];
```

##### Returns

`string`[]

The names of both models

## Methods

### answers()

```ts
answers(pairs): Promise<object[]>;
```

The best answer to each question in its passage. A `margin` above 0 says
that the model prefers it to "no answer".

#### Parameters

| Parameter | Type                     | Description         |
| --------- | ------------------------ | ------------------- |
| `pairs`   | \[`string`, `string`\][] | [question, passage] |

#### Returns

`Promise`\<`object`[]\>

---

### dispose()

```ts
dispose(): Promise<void>;
```

Free both models. The next check loads them again.

#### Returns

`Promise`\<`void`\>

---

### inference()

```ts
inference(pairs): Promise<object[]>;
```

How likely each premise is to entail and to contradict its hypothesis.

#### Parameters

| Parameter | Type                     | Description                                              |
| --------- | ------------------------ | -------------------------------------------------------- |
| `pairs`   | \[`string`, `string`\][] | [premise (source passage), hypothesis (answer sentence)] |

#### Returns

`Promise`\<`object`[]\>

---

### load()

```ts
load(): Promise<void>;
```

Load both models (downloading them the first time). Checks load what they
need; call it yourself to download ahead of time.

#### Returns

`Promise`\<`void`\>

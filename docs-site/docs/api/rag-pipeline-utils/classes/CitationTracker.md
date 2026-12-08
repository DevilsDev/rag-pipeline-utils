---
mdx:
  format: md
---

# Class: CitationTracker

Tracks citations between an LLM-generated answer and retrieved source documents.
Emits a 'tracked' event when citation analysis completes.

## Extends

- `EventEmitter`

## Constructors

### Constructor

```ts
new CitationTracker(options?): CitationTracker;
```

#### Parameters

| Parameter                          | Type                                                                                                                                                                                                  | Description                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `options?`                         | \{ `allowAbstention?`: `boolean`; `allowFraming?`: `boolean`; `conditionCheck?`: `boolean`; `maxCitationsPerSentence?`: `number`; `similarityThreshold?`: `number`; `useIDFWeighting?`: `boolean`; \} | Override default configuration                                                                                                                                                                                                                                                                                                                                              |
| `options.allowAbstention?`         | `boolean`                                                                                                                                                                                             | true: a sentence that says the sources don't hold the answer ("The documents don't say how this applies to part-time staff") makes no claim, so it is classified `abstention` and left out of groundednessScore and hallucinationRate, as with checkAnswer's allowAbstention. An answer that only abstains then has groundednessScore 1                                     |
| `options.allowFraming?`            | `boolean`                                                                                                                                                                                             | true: a sentence that frames or refers rather than makes a claim (a lead-in such as "A few related points:", a bare "Yes, with some conditions.", or "I'd suggest checking with your manager or HR.") is classified `framing` and left out of groundednessScore and hallucinationRate, as with checkAnswer's allowFraming. A sentence with a number never counts as framing |
| `options.conditionCheck?`          | `boolean`                                                                                                                                                                                             | false: a sentence that leaves out a restricting condition of its source is no longer marked down (the 3.9 condition check), for scores comparable with a baseline saved on 3.8 or earlier                                                                                                                                                                                   |
| `options.maxCitationsPerSentence?` | `number`                                                                                                                                                                                              | Max citations per sentence                                                                                                                                                                                                                                                                                                                                                  |
| `options.similarityThreshold?`     | `number`                                                                                                                                                                                              | Minimum similarity for a citation match                                                                                                                                                                                                                                                                                                                                     |
| `options.useIDFWeighting?`         | `boolean`                                                                                                                                                                                             | Whether to apply IDF weighting                                                                                                                                                                                                                                                                                                                                              |

#### Returns

`CitationTracker`

#### Overrides

`EventEmitter.constructor`

## Properties

| Property                              | Type  |
| ------------------------------------- | ----- |
| <a id="property-config"></a> `config` | `any` |

## Methods

### track()

```ts
track(answer, retrievedDocs): object;
```

Track citations for an answer against retrieved documents.

#### Parameters

| Parameter       | Type       | Description                                                             |
| --------------- | ---------- | ----------------------------------------------------------------------- |
| `answer`        | `string`   | The LLM-generated answer text                                           |
| `retrievedDocs` | `object`[] | Array of source documents (each should have .content, .text, or .chunk) |

#### Returns

`object`

##### citations

```ts
citations: object[];
```

##### groundednessScore

```ts
groundednessScore: number;
```

##### hallucinationReport

```ts
hallucinationReport: object;
```

##### metadata

```ts
metadata: object;
```

###### metadata.config

```ts
config: object;
```

###### metadata.docCount

```ts
docCount: number;
```

###### metadata.sentenceCount

```ts
sentenceCount: number;
```

#### Fires

CitationTracker#tracked

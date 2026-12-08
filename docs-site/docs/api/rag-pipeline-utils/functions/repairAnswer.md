---
mdx:
  format: md
---

# Function: repairAnswer()

```ts
function repairAnswer(params?): Promise<RepairResult>;
```

Check an answer against its sources and repair it: drop (or rewrite from
the sources) every sentence they don't support, and check the result
again. Formatting between the kept sentences (paragraphs, list items) is
kept.

Takes the same options as checkAnswer (`judge`, `conditionCheck`, and
any added later), which are handed to each check. With a judge, each
check is a judge call: the original answer and the repaired one, so
usually two.

## Parameters

| Parameter                 | Type                                                                                                                                                                                                                                                                                                                             | Description                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `params?`                 | \{ `allowAbstention?`: `boolean`; `answer`: `string`; `check?`: `Function`; `conditionCheck?`: `boolean`; `fallback?`: `string`; `judge?`: `JudgeLLM`; `llm?`: `any`; `maxPasses?`: `number`; `mode?`: `"drop"` \| `"rewrite"`; `question?`: `string`; `signal?`: `AbortSignal`; `sources`: `any`[]; `toolResults?`: `any`[]; \} | -                                                                                                                                              |
| `params.allowAbstention?` | `boolean`                                                                                                                                                                                                                                                                                                                        | See RepairOptions                                                                                                                              |
| `params.answer`           | `string`                                                                                                                                                                                                                                                                                                                         | The generated answer                                                                                                                           |
| `params.check?`           | `Function`                                                                                                                                                                                                                                                                                                                       | See RepairOptions                                                                                                                              |
| `params.conditionCheck?`  | `boolean`                                                                                                                                                                                                                                                                                                                        | As in checkAnswer. Other checkAnswer options are passed on too                                                                                 |
| `params.fallback?`        | `string`                                                                                                                                                                                                                                                                                                                         | See RepairOptions                                                                                                                              |
| `params.judge?`           | `JudgeLLM`                                                                                                                                                                                                                                                                                                                       | checkAnswer's judge for paraphrases                                                                                                            |
| `params.llm?`             | `any`                                                                                                                                                                                                                                                                                                                            | See RepairOptions                                                                                                                              |
| `params.maxPasses?`       | `number`                                                                                                                                                                                                                                                                                                                         | Checks of the repaired answer (dropping a sentence can remove a condition another sentence relied on; each pass drops what the last one found) |
| `params.mode?`            | `"drop"` \| `"rewrite"`                                                                                                                                                                                                                                                                                                          | See RepairOptions                                                                                                                              |
| `params.question?`        | `string`                                                                                                                                                                                                                                                                                                                         | -                                                                                                                                              |
| `params.signal?`          | `AbortSignal`                                                                                                                                                                                                                                                                                                                    | See RepairOptions                                                                                                                              |
| `params.sources`          | `any`[]                                                                                                                                                                                                                                                                                                                          | Documents the answer was generated from (see normalizeSources)                                                                                 |
| `params.toolResults?`     | `any`[]                                                                                                                                                                                                                                                                                                                          | What an agent's tools returned, checked as sources as in checkAnswer (see normalizeToolResults). With it, `sources` may be an empty array      |

## Returns

`Promise`\<`RepairResult`\>

## Examples

```ts
const { answer, removed } = await repairAnswer({
  answer: result.text,
  sources: result.context,
});
```

```ts
// Restate unsupported sentences from the sources instead
const repaired = await repairAnswer({
  answer,
  sources,
  question,
  mode: "rewrite",
  llm: createAiSdkAdapter({ ai, languageModel }).llm,
});
```

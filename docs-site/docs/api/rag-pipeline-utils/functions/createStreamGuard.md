---
mdx:
  format: md
---

# Function: createStreamGuard()

```ts
function createStreamGuard(params?): StreamGuard;
```

Guard a text stream sentence by sentence: each sentence is held back
until the next one starts (or the stream ends), checked against the
sources together with what was already passed on, and passed on only
when the check supports it. In mode 'rewrite' an unsupported sentence is
restated from the sources (one LLM call), and the rewrite is passed on
only when it passes the check.

Works with any stream of text chunks: the AI SDK, LangChain's
`.stream()`, an OpenAI or Anthropic SDK stream. groundingMiddleware uses
it for `streamText` with the `repair` option.

Earlier sentences can't be taken back, so a sentence is checked only
against the ones before it: a sentence whose condition is only stated
in a later sentence is dropped. With a judge, the lexical check runs
first and only a sentence it fails goes to the judge, alone.

## Parameters

| Parameter                 | Type                                                                                                                                                                                                                                                                                 | Description                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `params?`                 | \{ `allowAbstention?`: `boolean`; `check?`: `Function`; `conditionCheck?`: `boolean`; `fallback?`: `string`; `judge?`: `JudgeLLM`; `llm?`: `any`; `mode?`: `"drop"` \| `"rewrite"`; `question?`: `string`; `signal?`: `AbortSignal`; `sources`: `any`[]; `toolResults?`: `any`[]; \} | -                                                                                                                                         |
| `params.allowAbstention?` | `boolean`                                                                                                                                                                                                                                                                            | See RepairOptions                                                                                                                         |
| `params.check?`           | `Function`                                                                                                                                                                                                                                                                           | See RepairOptions                                                                                                                         |
| `params.conditionCheck?`  | `boolean`                                                                                                                                                                                                                                                                            | As in checkAnswer                                                                                                                         |
| `params.fallback?`        | `string`                                                                                                                                                                                                                                                                             | Sent when no sentence passes                                                                                                              |
| `params.judge?`           | `JudgeLLM`                                                                                                                                                                                                                                                                           | checkAnswer's judge, asked about a sentence the lexical check fails                                                                       |
| `params.llm?`             | `any`                                                                                                                                                                                                                                                                                | See RepairOptions                                                                                                                         |
| `params.mode?`            | `"drop"` \| `"rewrite"`                                                                                                                                                                                                                                                              | See RepairOptions                                                                                                                         |
| `params.question?`        | `string`                                                                                                                                                                                                                                                                             | -                                                                                                                                         |
| `params.signal?`          | `AbortSignal`                                                                                                                                                                                                                                                                        | See RepairOptions                                                                                                                         |
| `params.sources`          | `any`[]                                                                                                                                                                                                                                                                              | Documents the answer is generated from (see normalizeSources)                                                                             |
| `params.toolResults?`     | `any`[]                                                                                                                                                                                                                                                                              | What an agent's tools returned, checked as sources as in checkAnswer (see normalizeToolResults). With it, `sources` may be an empty array |

## Returns

`StreamGuard`

## Example

```ts
const guard = createStreamGuard({ sources: docs, question });
for await (const chunk of stream) process.stdout.write(await guard.push(chunk));
process.stdout.write(await guard.end());
guard.result().removed; // the sentences that were held back
```

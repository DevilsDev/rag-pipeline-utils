---
mdx:
  format: md
---

# Function: toBeGroundedIn()

```ts
function toBeGroundedIn(received, sources?, options?): object;
```

Passes when every sentence of the answer is supported by the sources: its
content words, numbers and negation match a source (see checkAnswer).

## Parameters

| Parameter                  | Type                                                                                                                   | Description                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `received`                 | \| `string` \| \{ `answer`: `string`; `results?`: `any`[]; \}                                                          | An answer, or a run() result                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `sources?`                 | `any`[]                                                                                                                | Defaults to the run() result's `results`                                                                                                                                                                                                                                                                                                                                                                                                              |
| `options?`                 | \{ `allowAbstention?`: `boolean`; `allowFraming?`: `boolean`; `conditionCheck?`: `boolean`; `threshold?`: `number`; \} | Support threshold per sentence (default 0.5); `conditionCheck: false` skips the 3.9 condition check, as in checkAnswer; `allowAbstention: true` leaves out sentences that say the sources don't hold the answer, so an answer that only abstains passes, as in checkAnswer; `allowFraming: true` leaves out lead-ins, bare verdicts and referrals ("A few related points:", "Yes, with some conditions.", "Please check with HR."), as in checkAnswer |
| `options.allowAbstention?` | `boolean`                                                                                                              | -                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `options.allowFraming?`    | `boolean`                                                                                                              | -                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `options.conditionCheck?`  | `boolean`                                                                                                              | -                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `options.threshold?`       | `number`                                                                                                               | -                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Returns

`object`

### message

```ts
message: () => string;
```

#### Returns

`string`

### pass

```ts
pass: boolean;
```

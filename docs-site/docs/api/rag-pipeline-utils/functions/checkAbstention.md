---
mdx:
  format: md
---

# Function: checkAbstention()

```ts
function checkAbstention(params): AbstentionCheck;
```

Check whether an answer abstains, and whether it should have.

## Parameters

| Parameter             | Type                                                                                            | Description                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `params`              | \{ `answer`: `string`; `minCoverage?`: `number`; `question?`: `string`; `sources?`: `any`[]; \} | -                                                            |
| `params.answer`       | `string`                                                                                        | -                                                            |
| `params.minCoverage?` | `number`                                                                                        | Coverage at which the sources count as covering the question |
| `params.question?`    | `string`                                                                                        | -                                                            |
| `params.sources?`     | `any`[]                                                                                         | -                                                            |

## Returns

`AbstentionCheck`

## Example

```ts
checkAbstention({
  question: "How long is parental leave?",
  answer: "The handbook doesn't say how long parental leave is.",
  sources: ["Full-time employees receive twenty days of paid vacation."],
}).verdict; // "correct_abstention"
```

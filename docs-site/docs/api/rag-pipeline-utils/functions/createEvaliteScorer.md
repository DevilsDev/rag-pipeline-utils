---
mdx:
  format: md
---

# Function: createEvaliteScorer()

```ts
function createEvaliteScorer(options?): object;
```

An Evalite scorer. Put the sources in each data item's `input`
(`{ question, sources }`), in `expected` (`{ sources }`), or pass
`sources` or `getSources`.

## Parameters

| Parameter  | Type                               | Description |
| ---------- | ---------------------------------- | ----------- |
| `options?` | `EvalToolScorerOptions` & `object` | -           |

## Returns

`object`

### description

```ts
description: string;
```

### name

```ts
name: string;
```

### scorer

```ts
scorer: (args) =>
  Promise<{
    metadata: any;
    score: number;
  }>;
```

#### Parameters

| Parameter        | Type                                                       |
| ---------------- | ---------------------------------------------------------- |
| `args`           | \{ `expected?`: `any`; `input`: `any`; `output`: `any`; \} |
| `args.expected?` | `any`                                                      |
| `args.input`     | `any`                                                      |
| `args.output`    | `any`                                                      |

#### Returns

`Promise`\<\{
`metadata`: `any`;
`score`: `number`;
\}\>

## Example

```ts
import { evalite } from "evalite";
import { createEvaliteScorer } from "@devilsdev/rag-pipeline-utils";

evalite("Support bot", {
  data: [{ input: { question: "How many vacation days?", sources: handbook } }],
  task: (input) => answer(input.question),
  scorers: [createEvaliteScorer()],
});
```

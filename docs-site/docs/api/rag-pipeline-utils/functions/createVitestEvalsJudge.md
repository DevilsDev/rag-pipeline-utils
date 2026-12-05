---
mdx:
  format: md
---

# Function: createVitestEvalsJudge()

```ts
function createVitestEvalsJudge(options?): object;
```

A vitest-evals judge. The sources are, in order: `getSources(ctx)`, a
`sources` or `context` param passed to the judge, the input's `sources`
or `context`, the results of the run's tool calls, then `sources`.

## Parameters

| Parameter  | Type                    | Description |
| ---------- | ----------------------- | ----------- |
| `options?` | `EvalToolScorerOptions` | -           |

## Returns

`object`

### assess

```ts
assess: (ctx) =>
  Promise<{
    metadata: any;
    score: number;
  }>;
```

#### Parameters

| Parameter | Type  |
| --------- | ----- |
| `ctx`     | `any` |

#### Returns

`Promise`\<\{
`metadata`: `any`;
`score`: `number`;
\}\>

### name

```ts
name: string;
```

## Example

```ts
import { describeEval } from "vitest-evals";
import { createVitestEvalsJudge } from "@devilsdev/rag-pipeline-utils";

describeEval("support bot", {
  harness,
  judges: [createVitestEvalsJudge()],
  judgeThreshold: 1,
}, (it) => { ... });
```

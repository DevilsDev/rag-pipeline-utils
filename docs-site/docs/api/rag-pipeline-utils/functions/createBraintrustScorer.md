---
mdx:
  format: md
---

# Function: createBraintrustScorer()

```ts
function createBraintrustScorer(options?): (args) => Promise<{
  metadata: any;
  name: string;
  score: number;
}>;
```

A Braintrust scorer, in the shape of the autoevals scorers: it takes
`{ input, output, expected, context, metadata }` and returns
`{ name, score, metadata }`. The sources are `context` (as for
autoevals' Faithfulness), then `metadata.sources`, then the input's
`sources` or `context`.

## Parameters

| Parameter  | Type                    | Description |
| ---------- | ----------------------- | ----------- |
| `options?` | `EvalToolScorerOptions` | -           |

## Returns

(`args`) => `Promise`\<\{
`metadata`: `any`;
`name`: `string`;
`score`: `number`;
\}\>

## Example

```ts
import { Eval } from "braintrust";
import { createBraintrustScorer } from "@devilsdev/rag-pipeline-utils";

Eval("Support bot", {
  data: () => cases,
  task: (input) => answer(input),
  scores: [
    createBraintrustScorer({ getSources: ({ metadata }) => metadata.sources }),
  ],
});
```

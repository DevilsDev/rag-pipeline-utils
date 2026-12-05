---
mdx:
  format: md
---

# Function: createPromptfooAssertion()

```ts
function createPromptfooAssertion(options?): (
  output,
  context?,
) => Promise<{
  namedScores: {
    [x: string]: number;
  };
  pass: boolean;
  reason: string;
  score: number;
}>;
```

A promptfoo assertion that checks the output against its sources.

The sources come from the test's `vars.context` (or `vars.sources`): an
array, a JSON array, or one passage. The question comes from
`vars.query` or `vars.question`. The assertion passes when every
sentence is supported; to accept a share, set `minGroundedness` here or
in the assertion's `config`.

## Parameters

| Parameter  | Type                               | Description |
| ---------- | ---------------------------------- | ----------- |
| `options?` | `EvalToolScorerOptions` & `object` | -           |

## Returns

(`output`, `context?`) => `Promise`\<\{
`namedScores`: \{
\[`x`: `string`\]: `number`;
\};
`pass`: `boolean`;
`reason`: `string`;
`score`: `number`;
\}\>

## Example

```ts
// groundedness.js
const { createPromptfooAssertion } = require("@devilsdev/rag-pipeline-utils");
module.exports = createPromptfooAssertion();

// promptfooconfig.yaml
// assert:
//   - type: javascript
//     value: file://groundedness.js
```

---
mdx:
  format: md
---

# Function: renderToolResult()

```ts
function renderToolResult(value): string;
```

The text of a structured tool result. An object's fields are one
sentence, a clause per field (`order id: A-1042; status: shipped.`):
nested keys are joined with spaces (`shipping address city: Lyon`),
camelCase and snake_case keys are split into words, ISO dates are
written out (`2026-12-10` -> `December 10, 2026`, so the 12 of the month
doesn't support "December 12"), and a false flag is written as a negation (`not in stock`), so that the negation check
doesn't let it support "The lamp is in stock." Each object in an array is
a sentence of its own, in a paragraph of its own. A string is returned as
it is.

## Parameters

| Parameter | Type  | Description         |
| --------- | ----- | ------------------- |
| `value`   | `any` | Any JSON-like value |

## Returns

`string`

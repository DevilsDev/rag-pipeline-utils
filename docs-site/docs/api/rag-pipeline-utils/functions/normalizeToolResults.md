---
mdx:
  format: md
---

# Function: normalizeToolResults()

```ts
function normalizeToolResults(toolResults): object[];
```

Normalize tool results to sources, `{ id, content, metadata }`, with the
tool's name and call id in `metadata.toolName` and `metadata.toolCallId`.

Accepts, mixed freely:

- AI SDK `toolResults` (`{ toolCallId, toolName, output }`, or `result`
  on AI SDK 4), and the tool-result parts of its prompt messages
  (`output: { type: 'json' | 'text' | 'content', value }`)
- messages: `{ role: 'tool', ... }` (AI SDK, OpenAI's `{ tool_call_id,
content }`, LangChain `ToolMessage`), Anthropic `tool_result` blocks
  inside user messages; other messages are skipped, so a whole
  conversation can be passed
- Mastra tool invocations and vitest-evals tool calls (`{ toolName |
name, result }`), MCP `CallToolResult`s (`{ content: [{ type: 'text',
text }] }`), LlamaIndex `ToolOutput`s, OpenAI Responses
  `function_call_output` items
- a plain value: a string, a list of passages, or any object

A JSON string is parsed first. A result that is a list of passages
(strings, `{ id, content }`, LangChain Documents, LlamaIndex nodes), or
holds one under relevantContext, results, sources, documents or context,
gives one source per passage. Any other result gives one source whose
content states its fields (see renderToolResult). Results that report an
error (`isError`, `is_error`, `status: 'error'`, the AI SDK's error and
denied outputs) are skipped.

Ids: the tool call id (`call_1`), else `<toolName>-<n>`, else `tool-<n>`,
with n the result's position among all results, from 1; passages of a retrieval tool keep their
own id when they have one, else get `<that id>:<n>`.

## Parameters

| Parameter     | Type    | Description |
| ------------- | ------- | ----------- |
| `toolResults` | `any`[] | -           |

## Returns

`object`[]

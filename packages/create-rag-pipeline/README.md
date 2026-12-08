# create-rag-pipeline

Starter projects for [`@devilsdev/rag-pipeline-utils`](https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils): an app that answers questions from a folder of documents, cites the passages it used and checks every sentence of the answer against them.

```bash
npm create rag-pipeline@latest my-app -- --template next
cd my-app
npm install
npm run dev
```

| Template  | What you get                                                                                                 | Try it                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `next`    | Next.js and the AI SDK: a question page and `POST /api/ask`, with the model wrapped in `groundingMiddleware` | `npm run dev`, then open http://localhost:3000                                         |
| `mastra`  | A Mastra agent with a `search_documents` tool, a groundedness scorer and guardrails                          | `npm run ask -- "How many vacation days do I get?"`; `npm run dev` opens Mastra Studio |
| `workers` | A Cloudflare Worker: `GET /ask` as JSON or a token stream, with citations and a groundedness score           | `npm run dev`, then `curl "http://localhost:8787/ask?q=vacation+days"`                 |

Without `--template`, it asks. Each starter runs before you add an API key, returning the matching passages with their text; copy its `.env.example` (`.dev.vars.example` for Workers) and set `ANTHROPIC_API_KEY` to get answers from Claude.

The starters ask for the library version this package was released with. Node.js 22 or later; the Mastra starter needs 22.22 or later (or 24.11 or later), as its Mastra dependencies do.

[Documentation](https://devilsdev.github.io/rag-pipeline-utils/docs/Starter-Templates) · [Source](https://github.com/DevilsDev/rag-pipeline-utils/tree/main/packages/create-rag-pipeline) · MIT

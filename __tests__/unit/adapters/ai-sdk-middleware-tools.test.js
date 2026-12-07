"use strict";

/**
 * groundingMiddleware({ toolResults: true }) against the real AI SDK (v6):
 * an agent loop where the model calls a tool, then answers from its result.
 */

const ai = require("ai");
const { MockLanguageModelV3 } = require("ai/test");
const {
  groundingMiddleware,
} = require("../../../src/adapters/ai-sdk-middleware");
const { BM25Search } = require("../../../src/index");

const usage = {
  inputTokens: { total: 3, noCache: 3 },
  outputTokens: { total: 2, text: 2 },
};
const stop = { unified: "stop", raw: "stop" };
const toolCallsFinish = { unified: "tool-calls", raw: "tool_calls" };

const ORDER = {
  orderId: "A-1042",
  status: "shipped",
  carrier: "UPS",
  estimatedDelivery: "2026-12-10",
};

const tools = () => ({
  getOrder: ai.tool({
    description: "Look up an order",
    inputSchema: ai.jsonSchema({
      type: "object",
      properties: { orderId: { type: "string" } },
      required: ["orderId"],
    }),
    execute: async () => ORDER,
  }),
});

const TOOL_CALL = {
  type: "tool-call",
  toolCallId: "call_1",
  toolName: "getOrder",
  input: JSON.stringify({ orderId: "A-1042" }),
};

/**
 * A model that first calls getOrder (after a preamble), then answers
 * `answer`, streamed in `chunks`.
 */
function agentModel(answer, chunks = [answer]) {
  const calls = [];
  const model = new MockLanguageModelV3({
    doGenerate: async (options) => {
      calls.push(options);
      if (calls.length === 1) {
        return {
          content: [{ type: "text", text: "Let me look that up." }, TOOL_CALL],
          finishReason: toolCallsFinish,
          usage,
          warnings: [],
        };
      }
      return {
        content: [{ type: "text", text: answer }],
        finishReason: stop,
        usage,
        warnings: [],
      };
    },
    doStream: async (options) => {
      calls.push(options);
      const first = calls.length === 1;
      return {
        stream: ai.simulateReadableStream({
          chunks: first
            ? [
                { type: "text-start", id: "t" },
                { type: "text-delta", id: "t", delta: "Let me look that up." },
                { type: "text-end", id: "t" },
                TOOL_CALL,
                { type: "finish", finishReason: toolCallsFinish, usage },
              ]
            : [
                { type: "text-start", id: "t" },
                ...chunks.map((delta) => ({
                  type: "text-delta",
                  id: "t",
                  delta,
                })),
                { type: "text-end", id: "t" },
                { type: "finish", finishReason: stop, usage },
              ],
        }),
      };
    },
  });
  return { model, calls };
}

const GOOD = "Order A-1042 has shipped with UPS.";
const WRONG_DATE = "Order A-1042 should arrive on December 12, 2026.";

async function run(middlewareOptions, answer, generate = ai.generateText) {
  const { model, calls } = agentModel(answer);
  const reports = [];
  const wrapped = ai.wrapLanguageModel({
    model,
    middleware: groundingMiddleware({
      ...middlewareOptions,
      onResult: (report) => reports.push(report),
    }),
  });
  const result = generate({
    model: wrapped,
    prompt: "Where is order A-1042?",
    tools: tools(),
    stopWhen: ai.stepCountIs(3),
  });
  return { result, reports, calls };
}

describe("groundingMiddleware({ toolResults: true }) with generateText", () => {
  test("checks the final answer against the tool's result, with no retriever", async () => {
    const { result, reports, calls } = await run({ toolResults: true }, GOOD);
    const { text, providerMetadata, sources } = await result;
    expect(text).toBe(GOOD);
    const report = providerMetadata.ragPipeline;
    expect(report.grounded).toBe(true);
    expect(report.toolResults).toEqual([
      { id: "call_1", toolName: "getOrder" },
    ]);
    expect(report.toolCalls).toBe(0);
    expect(report.sources).toEqual([]);
    expect(report.citations[0].sources[0].docId).toBe("call_1");
    // Nothing is retrieved or added to the prompt
    expect(calls[0].prompt.some((m) => m.role === "system")).toBe(false);
    expect(sources).toEqual([]);
    // The first step's preamble is reported, and marked as a tool-calling step
    expect(reports[0].toolCalls).toBe(1);
    expect(reports[0].toolResults).toEqual([]);
  });

  test("a wrong date in the answer is unsupported", async () => {
    const { result } = await run({ toolResults: true }, WRONG_DATE);
    const report = (await result).providerMetadata.ragPipeline;
    expect(report.grounded).toBe(false);
    expect(report.unsupported).toEqual([WRONG_DATE]);
  });

  test("with a retriever, the answer is checked against passages and tool results together", async () => {
    const search = new BM25Search();
    search.index([
      {
        id: "returns",
        content: "Orders can be returned within 30 days of delivery.",
      },
    ]);
    const retriever = {
      retrieve: async ({ query, topK }) => search.search(query, { k: topK }),
    };
    const answer = `${GOOD} Orders can be returned within 30 days of delivery.`;
    const { model } = agentModel(answer);
    const wrapped = ai.wrapLanguageModel({
      model,
      middleware: groundingMiddleware({ retriever, toolResults: true }),
    });
    const { providerMetadata } = await ai.generateText({
      model: wrapped,
      prompt: "Where is order A-1042 and can I return it after delivery?",
      tools: tools(),
      stopWhen: ai.stepCountIs(3),
    });
    const report = providerMetadata.ragPipeline;
    expect(report.grounded).toBe(true);
    expect(report.sources.map((s) => s.id)).toEqual(["returns"]);
    expect(report.toolResults.map((t) => t.id)).toEqual(["call_1"]);
  });

  test("without toolResults, tool results are not evidence", async () => {
    const search = new BM25Search();
    search.index([{ id: "returns", content: "Orders can be returned." }]);
    const retriever = {
      retrieve: async ({ query, topK }) => search.search(query, { k: topK }),
    };
    const { result } = await run({ retriever }, GOOD);
    const report = (await result).providerMetadata.ragPipeline;
    expect(report.grounded).toBe(false);
    expect(report.toolResults).toBeUndefined();
    expect(report.toolCalls).toBeUndefined();
  });

  test("repair drops what the tool result doesn't support, but leaves a tool-calling step alone", async () => {
    const { result, calls } = await run(
      { toolResults: true, repair: true },
      `${GOOD} ${WRONG_DATE}`,
    );
    const { text, providerMetadata } = await result;
    expect(text).toBe(GOOD);
    expect(providerMetadata.ragPipeline.repair.removed).toEqual([WRONG_DATE]);
    // The preamble reached the second call as the model wrote it
    const assistant = calls[1].prompt.find((m) => m.role === "assistant");
    expect(assistant.content[0].text).toBe("Let me look that up.");
  });

  test("rejects a call with no retriever, pipeline or toolResults", () => {
    expect(() => groundingMiddleware({})).toThrow(/toolResults: true/);
    expect(() =>
      groundingMiddleware({ toolResults: true, retriever: {} }),
    ).toThrow(TypeError);
  });
});

describe("groundingMiddleware({ toolResults: true }) with streamText", () => {
  test("streams the answer and reports against the tool's result", async () => {
    const { result, reports } = await run(
      { toolResults: true },
      GOOD,
      ai.streamText,
    );
    let text = "";
    for await (const delta of result.textStream) text += delta;
    expect(text).toBe(`Let me look that up.${GOOD}`);
    const report = (await result.providerMetadata).ragPipeline;
    expect(report.grounded).toBe(true);
    expect(report.toolResults).toEqual([
      { id: "call_1", toolName: "getOrder" },
    ]);
    expect(reports[0].toolCalls).toBe(1);
    expect(reports[1].toolCalls).toBe(0);
  });
});

"use strict";

/**
 * checkAnswer({ toolResults }): an agent's answer checked against what its
 * tool calls returned, in each framework's shape.
 */

const { checkAnswer } = require("../../../src/grounding/check-answer");
const {
  normalizeToolResults,
  renderToolResult,
} = require("../../../src/grounding/tool-results");
const index = require("../../../src/index");
const edge = require("../../../src/edge");

const ORDER = {
  orderId: "A-1042",
  status: "shipped",
  carrier: "UPS",
  estimatedDelivery: "2026-12-10",
  giftWrapped: false,
  trackingNumber: null,
  items: [
    { sku: "LAMP-1", name: "Desk lamp", quantity: 2 },
    { sku: "CHAIR-9", name: "Office chair", quantity: 1 },
  ],
};

/** What generateText's steps[].toolResults hold on AI SDK 5 and later. */
const AI_SDK_RESULT = {
  type: "tool-result",
  toolCallId: "call_1",
  toolName: "getOrder",
  input: { orderId: "A-1042", note: "customer says it costs $99" },
  output: ORDER,
};

const check = (answer, toolResults, extra = {}) =>
  checkAnswer({ answer, toolResults, evaluate: false, ...extra });

describe("renderToolResult", () => {
  test("one clause per field, keys split into words", () => {
    expect(
      renderToolResult({ orderId: "A-1042", shipping_carrier: "UPS" }),
    ).toBe("order id: A-1042; shipping carrier: UPS.");
  });

  test("nested keys are joined, and array items become sentences without index numbers", () => {
    const text = renderToolResult({
      shippingAddress: { city: "Lyon" },
      items: [{ name: "Desk lamp" }, { name: "Office chair" }],
      tags: ["gift", "express"],
    });
    expect(text).toBe(
      "shipping address city: Lyon; tags: gift, express.\n\nitems name: Desk lamp.\n\nitems name: Office chair.",
    );
    expect(text).not.toMatch(/\b[01]\b/);
  });

  test("a false flag is a negation, a true one a yes, and null is left out", () => {
    expect(
      renderToolResult({ inStock: false, isRefundable: true, note: null }),
    ).toBe("not in stock; is refundable: yes.");
  });

  test("ISO dates are written out, so the month's number doesn't stand for a day", () => {
    expect(
      renderToolResult({
        due: "2026-12-10",
        at: "2026-12-10T15:30:00Z",
        code: "2026-13-01",
      }),
    ).toBe(
      "due: December 10, 2026; at: December 10, 2026 15:30 UTC; code: 2026-13-01.",
    );
  });

  test("strings pass through; dates, numbers and cycles are safe", () => {
    expect(renderToolResult("Sunny in Lyon")).toBe("Sunny in Lyon");
    expect(renderToolResult(21)).toBe("21.");
    expect(renderToolResult({ at: new Date("2026-12-10T00:00:00Z") })).toBe(
      "at: December 10, 2026 00:00 UTC.",
    );
    const cyclic = { name: "loop" };
    cyclic.self = cyclic;
    expect(renderToolResult(cyclic)).toBe("name: loop.");
  });
});

describe("normalizeToolResults", () => {
  test("AI SDK toolResults: one source per call, with the tool's name and call id", () => {
    const [source] = normalizeToolResults([AI_SDK_RESULT]);
    expect(source.id).toBe("call_1");
    expect(source.metadata).toEqual({
      toolName: "getOrder",
      toolCallId: "call_1",
    });
    expect(source.content).toContain("status: shipped;");
    // The input is the model's own words, not evidence
    expect(source.content).not.toContain("99");
  });

  test("AI SDK prompt messages: tool-result parts with typed outputs; other messages are skipped", () => {
    const sources = normalizeToolResults([
      { role: "user", content: [{ type: "text", text: "Where is it?" }] },
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "getOrder",
            input: {},
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "c1",
            toolName: "getOrder",
            output: { type: "json", value: { status: "shipped" } },
          },
          {
            type: "tool-result",
            toolCallId: "c2",
            toolName: "weather",
            output: { type: "text", value: "Sunny, 21 degrees in Lyon." },
          },
          {
            type: "tool-result",
            toolCallId: "c3",
            toolName: "search",
            output: {
              type: "content",
              value: [{ type: "text", text: "Lyon is in France." }],
            },
          },
          {
            type: "tool-result",
            toolCallId: "c4",
            toolName: "getOrder",
            output: { type: "error-text", value: "Order service timed out" },
          },
          {
            type: "tool-result",
            toolCallId: "c5",
            toolName: "refund",
            output: { type: "execution-denied", reason: "not approved" },
          },
        ],
      },
    ]);
    expect(sources.map((s) => [s.id, s.content])).toEqual([
      ["c1", "status: shipped."],
      ["c2", "Sunny, 21 degrees in Lyon."],
      ["c3", "Lyon is in France."],
    ]);
  });

  test("OpenAI, Anthropic and LangChain tool messages", () => {
    const toolMessage = {
      tool_call_id: "lc_1",
      name: "getOrder",
      content: '{"status":"shipped"}',
      _getType: () => "tool",
    };
    const aiMessage = {
      content: "Let me check.",
      tool_calls: [{ id: "lc_1", name: "getOrder", args: {} }],
      _getType: () => "ai",
    };
    const sources = normalizeToolResults([
      { role: "tool", tool_call_id: "oa_1", content: '{"temp": 21}' },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "an_1",
            content: [{ type: "text", text: "Sunny in Lyon." }],
          },
          {
            type: "tool_result",
            tool_use_id: "an_2",
            content: "Database unreachable",
            is_error: true,
          },
        ],
      },
      aiMessage,
      toolMessage,
    ]);
    expect(sources.map((s) => [s.id, s.content, s.metadata.toolName])).toEqual([
      ["oa_1", "temp: 21.", undefined],
      ["an_1", "Sunny in Lyon.", undefined],
      ["lc_1", "status: shipped.", "getOrder"],
    ]);
  });

  test("Mastra, vitest-evals, MCP and LlamaIndex shapes", () => {
    const sources = normalizeToolResults([
      { state: "call", toolCallId: "m0", toolName: "search", args: {} },
      {
        state: "result",
        toolCallId: "m1",
        toolName: "vectorQuery",
        result: {
          relevantContext: [
            { text: "Lyon is in France." },
            { id: "doc-7", text: "Lyon has two rivers." },
          ],
        },
      },
      { name: "weather", arguments: {}, result: "Rain", status: "error" },
      { content: [{ type: "text", text: "MCP says hello." }], isError: false },
      { content: [], structuredContent: { temperature: 21 } },
      {
        content: "LlamaIndex output",
        tool: { metadata: { name: "lookup" } },
        isError: false,
      },
    ]);
    expect(sources.map((s) => [s.id, s.content, s.metadata.toolName])).toEqual([
      ["m1:1", "Lyon is in France.", "vectorQuery"],
      ["doc-7", "Lyon has two rivers.", "vectorQuery"],
      ["tool-4", "MCP says hello.", undefined],
      ["tool-5", "temperature: 21.", undefined],
      ["lookup-6", "LlamaIndex output", "lookup"],
    ]);
  });

  test("plain values: strings, JSON strings, passage lists, passages and records", () => {
    const sources = normalizeToolResults([
      "Plain text result.",
      '{"temp": 21}',
      ["First passage.", { pageContent: "Second passage." }],
      { id: "kb-1", content: "A lone passage." },
      // A record with a `text` field keeps its other fields
      { text: "Sunny", temperature: 21 },
      // and a `state` field is data here, not an invocation state
      { city: "Austin", state: "TX" },
    ]);
    expect(sources.map((s) => [s.id, s.content])).toEqual([
      ["tool-1", "Plain text result."],
      ["tool-2", "temp: 21."],
      ["tool-3:1", "First passage."],
      ["tool-3:2", "Second passage."],
      ["kb-1", "A lone passage."],
      ["tool-5", "text: Sunny; temperature: 21."],
      ["tool-6", "city: Austin; state: TX."],
    ]);
  });

  test("rejects anything but an array", () => {
    expect(() => normalizeToolResults({})).toThrow(TypeError);
  });
});

describe("checkAnswer({ toolResults })", () => {
  test("supports what the tool returned, cites the call, and reads dates", async () => {
    const result = await check(
      "Order A-1042 has shipped with UPS and should arrive on December 10, 2026.",
      [AI_SDK_RESULT],
    );
    expect(result.grounded).toBe(true);
    expect(result.citations[0].sources[0].docId).toBe("call_1");
    expect(result.sources[0].metadata.toolName).toBe("getOrder");
  });

  test("a wrong number or date is unsupported", async () => {
    const result = await check(
      "Your order contains 3 desk lamps. Order A-1042 should arrive on December 12, 2026.",
      [AI_SDK_RESULT],
    );
    expect(result.grounded).toBe(false);
    expect(result.unsupported).toHaveLength(2);
  });

  test("a false flag does not support the claim that it is true", async () => {
    const results = [
      {
        toolName: "stock",
        result: { product: "desk lamp", inStock: false, price: 12 },
      },
    ];
    expect((await check("The desk lamp is in stock.", results)).grounded).toBe(
      false,
    );
    expect((await check("The desk lamp costs 12.", results)).grounded).toBe(
      true,
    );
  });

  test("a negation on one field doesn't reach the next", async () => {
    const result = await check(
      "Order A-1042 should arrive on December 10, 2026.",
      [AI_SDK_RESULT],
    );
    expect(result.grounded).toBe(true);
  });

  test("the tool's input and its errors are not evidence", async () => {
    const result = await check("The order costs $99.", [
      AI_SDK_RESULT,
      {
        type: "tool-error",
        toolCallId: "call_2",
        toolName: "getPrice",
        error: "The order costs $99.",
      },
    ]);
    expect(result.grounded).toBe(false);
    expect(result.sources.map((s) => s.id)).toEqual(["call_1"]);
  });

  test("with sources too, both are checked, tool results last", async () => {
    const result = await check(
      "Order A-1042 has shipped with UPS. Returns are accepted within 30 days.",
      [AI_SDK_RESULT],
      {
        sources: [
          { id: "returns", content: "Returns are accepted within 30 days." },
        ],
      },
    );
    expect(result.grounded).toBe(true);
    expect(result.sources.map((s) => s.id)).toEqual(["returns", "call_1"]);
  });

  test("no tool results: nothing supports the answer", async () => {
    const result = await check("Order A-1042 has shipped.", []);
    expect(result.grounded).toBe(false);
    expect(result.sources).toEqual([]);
  });

  test("rejects toolResults that aren't an array, and a call with neither input", async () => {
    await expect(check("x", { output: "y" })).rejects.toThrow(
      "toolResults must be an array",
    );
    await expect(checkAnswer({ answer: "x" })).rejects.toThrow(
      "sources must be an array",
    );
  });

  test("works with the judge, which sees the rendered tool result", async () => {
    const prompts = [];
    const judge = {
      generate: async (prompt) => {
        prompts.push(prompt);
        return JSON.stringify([
          { index: 0, verdict: "supported", sourceId: "call_1", reason: "ok" },
        ]);
      },
    };
    const result = await check("The parcel is on its way.", [AI_SDK_RESULT], {
      judge,
    });
    expect(prompts[0]).toContain("status: shipped;");
    expect(result.judge.calls).toBe(1);
  });

  test("exported from the main and edge entries", () => {
    expect(index.normalizeToolResults).toBe(normalizeToolResults);
    expect(edge.normalizeToolResults).toBe(normalizeToolResults);
  });
});

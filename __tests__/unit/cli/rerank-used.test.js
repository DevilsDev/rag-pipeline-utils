"use strict";

// The query output names the reranker for a configured reranker stage too,
// not only for --rerank (4.2.1 new-user test run, F-018).
const { rerankUsed } = require("../../../src/cli/handlers/query-handler");

const config = (stage) => ({
  pipeline: [
    { stage: "retriever", name: "file-store" },
    ...(stage ? [stage] : []),
  ],
});

test("--rerank wins", () => {
  expect(
    rerankUsed({ model: "Xenova/ms-marco-TinyBERT-L-2-v2" }, config(null)),
  ).toEqual({ model: "Xenova/ms-marco-TinyBERT-L-2-v2" });
});

test("a configured cross-encoder stage, with and without a model", () => {
  expect(
    rerankUsed(null, config({ stage: "reranker", name: "cross-encoder" })),
  ).toEqual({ model: "Xenova/ms-marco-MiniLM-L-6-v2" });
  expect(
    rerankUsed(
      null,
      config({
        stage: "reranker",
        name: "cross-encoder",
        config: { model: "Xenova/ms-marco-TinyBERT-L-2-v2" },
      }),
    ),
  ).toEqual({ model: "Xenova/ms-marco-TinyBERT-L-2-v2" });
});

test("another reranker is named; none gives undefined", () => {
  expect(
    rerankUsed(null, config({ stage: "reranker", name: "scoring" })),
  ).toEqual({ name: "scoring" });
  expect(rerankUsed(null, config(null))).toBeUndefined();
});

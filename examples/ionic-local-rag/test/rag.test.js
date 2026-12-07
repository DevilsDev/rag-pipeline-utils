// Retrieval and the answer check, in Node, with a stand-in for the phone's
// model: the same code the app runs in its web view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { documents } from "../src/documents.js";
import {
  INSTRUCTIONS,
  NO_ANSWER,
  ask,
  createIndex,
  retrieve,
} from "../src/rag.js";

const index = createIndex(documents);
const answering = (text) => async () => text;

test("chunks the documents along their headings", () => {
  assert.ok(index.chunks.length > documents.length);
  assert.ok(index.chunks.every((c) => c.metadata.source && c.content));
});

test("retrieves the passage that answers, first", () => {
  const [top] = retrieve(index, "Can I work from another country?");
  assert.match(top.content, /another country/);
});

test("passes the passages and instructions to the model", async () => {
  let seen;
  await ask(
    index,
    "How many vacation days do I get?",
    async (prompt, instructions) => {
      seen = { prompt, instructions };
      return "Full-time employees get twenty days of paid vacation per year.";
    },
  );
  assert.match(seen.prompt, /twenty days of paid vacation/);
  assert.match(seen.prompt, /Question: How many vacation days do I get\?$/);
  assert.equal(seen.instructions, INSTRUCTIONS);
});

test("a faithful answer is grounded", async () => {
  const { check } = await ask(
    index,
    "How many vacation days do I get?",
    answering("Full-time employees get twenty days of paid vacation per year."),
  );
  assert.equal(check.grounded, true);
});

test("a changed number is flagged", async () => {
  const { check } = await ask(
    index,
    "How many vacation days do I get?",
    answering(
      "Full-time employees get twenty-five days of paid vacation per year.",
    ),
  );
  assert.equal(check.grounded, false);
  assert.deepEqual(check.unsupported, [
    "Full-time employees get twenty-five days of paid vacation per year.",
  ]);
});

test("a dropped condition is flagged", async () => {
  const { check } = await ask(
    index,
    "Can I work from another country?",
    answering("You can work from another country for up to four weeks a year."),
  );
  assert.equal(check.grounded, false);
});

test("a flipped negation is flagged", async () => {
  const { check } = await ask(
    index,
    "Is alcohol reimbursed?",
    answering("Alcohol is reimbursed."),
  );
  assert.equal(check.grounded, false);
});

test("saying the documents don't answer is an abstention, not a claim", async () => {
  const { check } = await ask(
    index,
    "Is my gym membership covered?",
    answering(NO_ANSWER),
  );
  assert.equal(check.abstention.abstained, true);
  assert.deepEqual(check.unsupported, []);
});

test("no matching passage skips the model", async () => {
  const result = await ask(index, "zzz qqq", () => assert.fail("model called"));
  assert.equal(result.answer, NO_ANSWER);
  assert.equal(result.check, null);
});

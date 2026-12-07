/**
 * Retrieval and checking, with no network and no native code: this file runs
 * the same in the app's web view, in a desktop browser and in Node, which is
 * how test/rag.test.js tests it. The model call is passed in (see llm.js).
 */
import {
  BM25Search,
  chunkMarkdown,
  checkAnswer,
  packContext,
} from "@devilsdev/rag-pipeline-utils/edge";

/** What the model is told to say when the passages don't answer. */
export const NO_ANSWER = "The documents don't say.";

/**
 * The system instructions. On-device models are small, so they are told
 * plainly to stay inside the passages, and checkAnswer verifies they did.
 */
export const INSTRUCTIONS = [
  "You answer questions using only the numbered passages in the prompt.",
  "Answer in one to three short sentences, and keep every condition the passage states.",
  `If the passages don't contain the answer, reply exactly: ${NO_ANSWER}`,
].join(" ");

/**
 * Split Markdown documents along their headings and index the chunks for
 * keyword search (BM25). For a few hundred pages this takes milliseconds,
 * so the app builds the index at startup instead of shipping one.
 *
 * @param {Array<{id: string, markdown: string}>} docs
 * @param {{chunkSize?: number}} [options]
 */
export function createIndex(docs, { chunkSize = 600 } = {}) {
  const chunks = docs.flatMap((doc) =>
    chunkMarkdown(doc.markdown, { chunkSize }).map((chunk, i) => ({
      id: `${doc.id}#${i + 1}`,
      content: chunk.text,
      metadata: { source: doc.id, headings: chunk.headings },
    })),
  );
  const search = new BM25Search();
  search.index(chunks);
  return { search, chunks };
}

/**
 * The passages for a question, best first, cut to a token budget. The
 * budget leaves room in the model's context for the instructions, the
 * question and the answer: Apple's on-device model has 4096 tokens in all.
 *
 * @param {{search: BM25Search}} index
 * @param {string} question
 * @param {{topK?: number, maxTokens?: number}} [options]
 */
export function retrieve(index, question, { topK = 4, maxTokens = 1500 } = {}) {
  const hits = index.search.search(question, { k: topK });
  return packContext(hits, { maxTokens }).documents;
}

/** The prompt the model sees: numbered passages, then the question. */
export function buildPrompt(question, passages) {
  const numbered = passages
    .map((p, i) => `[${i + 1}] (${p.metadata.source})\n${p.content}`)
    .join("\n\n");
  return `Passages:\n\n${numbered}\n\nQuestion: ${question}`;
}

/**
 * Check an answer against the passages it was written from: which
 * sentences they support and which they don't, including a number that
 * changed or a condition that was dropped. "The documents don't say" is
 * judged as an abstention, not as an unsupported claim.
 */
export function check(question, answer, passages) {
  return checkAnswer({
    question,
    answer,
    sources: passages,
    allowAbstention: true,
    evaluate: false,
  });
}

/**
 * Retrieve, generate and check, all on the device.
 *
 * @param {{search: BM25Search}} index
 * @param {string} question
 * @param {(prompt: string, instructions: string) => Promise<string>} generate
 *   - The model call: the phone's own model in the app (llm.js), any
 *   function in tests
 */
export async function ask(index, question, generate) {
  const passages = retrieve(index, question);
  if (passages.length === 0) {
    return { question, passages, answer: NO_ANSWER, check: null };
  }
  const answer = (
    await generate(buildPrompt(question, passages), INSTRUCTIONS)
  ).trim();
  return {
    question,
    passages,
    answer,
    check: await check(question, answer, passages),
  };
}

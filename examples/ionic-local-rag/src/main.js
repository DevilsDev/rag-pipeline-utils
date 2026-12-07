import "@ionic/core/css/ionic.bundle.css";
import "./style.css";
import { defineCustomElements } from "@ionic/core/loader";
import { documents } from "./documents.js";
import { ask, check, createIndex, retrieve } from "./rag.js";
import * as model from "./llm.js";

defineCustomElements();

const $ = (id) => document.getElementById(id);
const index = createIndex(documents);
let modelReady = false;

const EXAMPLES = [
  "How many vacation days do I get?",
  "Can I work from another country?",
  "Is alcohol reimbursed?",
  "Is my gym membership covered?",
];

for (const text of EXAMPLES) {
  const chip = document.createElement("ion-chip");
  chip.textContent = text;
  chip.addEventListener("click", () => {
    $("question").value = text;
  });
  $("examples").append(chip);
}

async function refreshStatus() {
  const { status, message } = await model.status();
  modelReady = status === "available";
  $("model-status").textContent = message;
  $("download").hidden = status !== "downloadable";
  $("typed-answer-item").hidden = modelReady;
  $("ask").textContent = modelReady ? "Ask" : "Check answer";
}

$("download").addEventListener("click", async () => {
  $("download").disabled = true;
  $("model-status").textContent = "Downloading the on-device model…";
  try {
    await model.download((state) => {
      $("model-status").textContent = `Model: ${state}`;
    });
  } catch (error) {
    $("model-status").textContent = model.describeError(error);
  }
  $("download").disabled = false;
  await refreshStatus();
});

$("ask").addEventListener("click", async () => {
  const question = String($("question").value ?? "").trim();
  if (!question) return;
  $("ask").disabled = true;
  try {
    let result;
    if (modelReady) {
      $("verdict").textContent = "Answering on the device…";
      $("answer").textContent = "";
      $("result").hidden = false;
      result = await ask(index, question, model.generate);
    } else {
      const answer = String($("typed-answer").value ?? "").trim();
      const passages = retrieve(index, question);
      result = {
        question,
        passages,
        answer,
        check:
          answer && passages.length
            ? await check(question, answer, passages)
            : null,
      };
    }
    render(result);
  } catch (error) {
    $("verdict").textContent = "Something went wrong";
    $("answer").textContent = model.describeError(error);
    $("result").hidden = false;
  } finally {
    $("ask").disabled = false;
  }
});

/** The answer sentence by sentence, each marked supported or not. */
function render({ answer, passages, check }) {
  $("result").hidden = false;
  const out = $("answer");
  out.replaceChildren();

  if (!check) {
    $("verdict").textContent = passages.length
      ? "Nothing to check yet: type an answer."
      : "No passage matches this question.";
    out.textContent = answer || "";
  } else {
    const unsupported = new Set(check.unsupported);
    const abstaining = new Set(
      (check.abstention?.sentences ?? []).map((s) => s.trim()),
    );
    for (const { sentence, sources } of check.citations) {
      const span = document.createElement("span");
      span.textContent = sentence + " ";
      if (abstaining.has(sentence.trim())) {
        span.className = "abstains";
        span.title = "Says the documents don't answer";
      } else if (unsupported.has(sentence)) {
        span.className = "unsupported";
        span.title = "The passages don't support this sentence";
      } else {
        span.className = "supported";
        span.title = `Supported by ${sources.map((s) => s.metadata?.source ?? s.id).join(", ")}`;
      }
      out.append(span);
    }
    const claims = check.citations.length - abstaining.size;
    $("verdict").textContent =
      check.abstention?.abstained && check.unsupported.length === 0
        ? "Checked: the documents don't answer this"
        : check.grounded
          ? `Checked: all ${claims} sentence${claims === 1 ? "" : "s"} supported`
          : `Checked: ${check.unsupported.length} of ${claims} sentence${claims === 1 ? "" : "s"} not supported by the passages`;
  }

  $("passages-group").hidden = passages.length === 0;
  $("passages-label").textContent =
    `${passages.length} passage${passages.length === 1 ? "" : "s"} used`;
  $("passages").replaceChildren(
    ...passages.map((p) => {
      const block = document.createElement("blockquote");
      const cite = document.createElement("cite");
      cite.textContent = p.metadata.source;
      const text = document.createElement("p");
      text.textContent = p.content;
      block.append(cite, text);
      return block;
    }),
  );
}

refreshStatus();

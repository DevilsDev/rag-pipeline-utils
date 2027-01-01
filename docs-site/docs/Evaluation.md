import KnownGapsChart from "@site/src/components/KnownGapsChart";

# Evaluation Framework

**@devilsdev/rag-pipeline-utils** ships a set of lexical evaluation metrics for RAG output: answer-level scores (BLEU, ROUGE), grounding metrics (faithfulness, answer relevance, context precision and recall, groundedness), citation tracking and hallucination detection. All of them run locally, synchronously and without calling a model.

Evaluation is a library API, and the CLI runs it too: `rag-pipeline eval <dataset>` scores a test set and fails on low scores or regressions, and `rag-pipeline generate-dataset` writes a test set from your index (see [CLI Reference](./CLI.md#eval)).

---

## **How grounding is measured (2.5.0)**

The grounding metrics (citations, faithfulness, context precision and recall, groundedness, `PostGenerationGuard`, `SelfCritiqueChecker`) share one per-sentence support check:

- **Content-word coverage.** A sentence's support score is the share of its content words found in a document, optionally IDF-weighted. Before 2.5.0 this was Jaccard similarity against the whole document, which shrank with document length (an answer copied verbatim from a ~70-word chunk could score 0). Scores for grounded answers are now noticeably higher.
- **Threshold 0.5.** A sentence counts as supported when its score reaches the per-sentence threshold, now `0.5` by default (it was `0.3`). This applies to `CitationTracker.similarityThreshold`, `PipelineEvaluator`'s `threshold` and the `threshold` option of faithfulness, recall and the hallucination detector. Aggregate thresholds (`groundednessThreshold`, `approvalThreshold`) are unchanged.
- **Numeric consistency.** A sentence whose numbers (digits, decimals, percentages, number words) do not appear in the source scores below 0.4 and is not grounded. "20" and "twenty" are treated as equal, so "thirty days" is not supported by "twenty days" while "20 days" is.
- **Tokenizer.** Non-ASCII letters are kept (`Política` no longer becomes `poltica`), and words are split on newlines and hyphens. This also affects BM25, BLEU/ROUGE and the scoring reranker.
- **Text normalisation (3.9).** Before tokenizing, splitting into sentences and the number, negation and condition checks, text is normalised: zero-width characters, soft hyphens and other invisible format characters are removed, and full-width digits and letters and no-break spaces become plain ones (Unicode NFKC). Text extracted from PDFs and web pages then reads like typed text: "Annual leave" with a zero-width space (U+200B) inside "Annual" supports "Annual leave", and "４５" matches "45".
- **Sentences (3.9).** A sentence ends at `.`, `!` or `?` followed by a space, or directly by a capital after a lowercase word ("works.Wireless"). A full stop before a lowercase word ("10 a.m. and", "the U.S. government") or after a title or Latin abbreviation ("Dr. Lee", "e.g. Paris") doesn't end one. A blank line, and the line break before or after a list item or heading, do, so list items without full stops are separate sentences; a single line break inside a paragraph doesn't. The sentences reported (`citations`, `unsupported`) are the original text.

Before 3.9.0, text wasn't normalised, every full stop before a space ended a sentence, and list lines without full stops were one sentence.

### Known limitations

Grounding is lexical plus a numeric-consistency check and a polarity check: a sentence that is negated where its closest source sentence is not, or the reverse, is not grounded ("employees never receive paid vacation" against "employees receive twenty days of paid vacation"); versions before 3.3.0 don't have the polarity check. The polarity check looks for negation words (not, no, never, without, don't and the like, and from 3.6.0 German, Spanish and French ones), so a source that negates in other words ("contractors are excluded") does not support a negated sentence, and it can't tell a correct paraphrase from a wrong one (from 3.4.0 an optional [LLM judge](#paraphrases-the-optional-llm-judge) can rule on paraphrases). From 3.6.0 it compares clause by clause, so a negation in a clause the sentence leaves out ("binds to the receptor but does not activate it" supports "binds to the receptor") no longer fails it, and from 3.7.0 a clause that continues the first clause's subject ("... but did not reduce mortality") and an opening framing clause ("Based on these results, …") are read as such; reference numbers ("Document 3", "Table 2") are not compared as facts, and identifiers ("kinesin-8", "IL-2") are compared whole; and "12 May 2019" matches "12/05/2019" and "2019-05-12".

Before 3.9.0, a sentence that leaves out a restricting clause of its source was grounded.

Leaving out a clause is fine when the clause contrasts, and not when it restricts. A contrasting clause (but, whereas, while, however) states something else, so leaving it out leaves a narrower claim that is still true: "The drug reduced blood pressure in adults" is supported by "The drug reduced blood pressure in adults, but not in children under twelve". A restricting clause limits the statement itself: an approval ("with manager approval"), a condition ("only if", "if", "unless", "provided", "subject to", "as long as"), a waiting period ("after 90 days of service"), an eligibility rule ("for employees with at least one year of service") or an exception ("except contractors"). Leaving it out makes the claim broader than the source, so from 3.9.0 "Remote work is allowed two days per week" is not supported by "Remote work is allowed two days per week with manager approval" (`lexicalReason: "condition_mismatch"`, which the [judge](#paraphrases-the-optional-llm-judge) never overturns). The condition counts as kept when any of its words appear in the sentence or anywhere else in the answer, so "Remote work is allowed two days per week. Remote work requires manager approval." is grounded. The check reads only the source sentence closest to the claim, and only the part of it the claim comes from: "Remote work is allowed two days per week, and the office is open on weekends" has no restriction on remote work.

**New in 4.2.0.** A restriction nested in another with no punctuation between them is a restriction of its own: "if returned within 30 days unless damaged" is two, and "Customers get a full refund if returned within 30 days" leaves out "unless damaged", so it is not supported by "Customers get a full refund if returned within 30 days unless damaged" (before 4.2 any word of either half kept both). A restriction after "or" is an alternative, not a further restriction: "Members get the discount if they are over 65" is supported by "Members get the discount if they are over 65 or if they are disabled".

From 3.9.0 a contrasting clause that narrows the statement before it counts as a restriction too: "Access is allowed" is not supported by "Access is allowed, but not for guests", and neither are "Refunds are available" by "Refunds are available, except for sale items" or "Remote work is allowed" by "Remote work is allowed, but only on Fridays". A clause starting with "except", "excluding", "unless" or "other than", or ending in "only" after "for ...", always narrows. One starting with "not", "no", "never", "nobody", "only", "just" or "solely" narrows only when a scope word follows ("for", "on", "in", "at", "during", "under", "from" and the like) that the statement before it doesn't already use, so "in adults, but not in children under twelve" above still contrasts. A clause that adds something ("The upgrade is free, but it may take a few minutes") can still be left out.

Known gaps, planned for a later release: a negated contrasting clause with no scope word, whether a bare noun ("Access is allowed, but not guests") or a clause with its own subject ("Access is allowed, but guests are not admitted"), is not read as a restriction, so an answer that leaves it out is still grounded. Nor is a restriction attached to a different subject: "Staff may enter" is grounded by "Guests may enter, but staff need approval", because the check doesn't track which subject a clause is about, and "need approval" as a clause of its own isn't read as a restriction.

Some phrases look like conditions and restrict nothing, so leaving them out is fine: "even if", "if any", "if applicable", "if necessary", "if needed", "if need be" and "if possible" (when they close their clause), an "If not," or "If so," that points back at the previous sentence, and legal boilerplate: "except as required by law", "except as permitted by law", "to the extent permitted by law" and "as required by applicable law". "Customer data is never shared with third parties" is supported by "Customer data is never shared with third parties except as required by law". A source scraped without a space between sentences ("...at reception.Visitors may park ... if they show a badge") is read as two sentences, so one doesn't take the other's condition. A full stop inside an abbreviation ("U.S.", "e.g.", "i.e.", "Inc.", "No.") doesn't end a condition, so "if the U.S. economy grows" is one condition and `missing` reports all of it, and "US" in an answer keeps a "U.S." condition.

To compare with a baseline saved on 3.8 or earlier, turn the check off: `checkAnswer({ ..., conditionCheck: false })`, `new CitationTracker({ conditionCheck: false })` (or `citationOptions: { conditionCheck: false }` on a run, which its evaluation follows), `new PipelineEvaluator({ conditionCheck: false })` and the same option on `computeFaithfulness`, `computeContextRecall` and `computeGroundedness`, `verifyCitations(input, { conditionCheck: false })`, `expect(answer).toBeGroundedIn(sources, { conditionCheck: false })` and `rag-pipeline eval --no-condition-check`. Everything else in 3.9 still applies, so other scores can move a little.

The check catches restrictions that are left out, not other changes of meaning that keep the source's words. These still pass the lexical check (how many of each category's confirmed generated cases got through, from the [loophole hunt](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/benchmarks/fixtures/loophole-hunt-findings.md)):

<KnownGapsChart caption="Confirmed generated cases the lexical check missed">

- **Role swap**, 30 of 30 (100%) missed: who does what to whom ("the employee reimburses the company" from "the company reimburses the employee").
- **Attribution**, 29 of 29 (100%): a claim stated as fact where the source attributes it ("according to the survey", "the company claims").
- **Scope**, 28 of 30 (93%): "all" for "some", "every site" for "the main site".
- **Comparison direction**, 28 of 30 (93%): "lower" for "higher", "before" for "after".
- **Modality**, 26 of 28 (93%): "must" for "may", "will" for "could".
- **Time bounds**, 26 of 28 (93%): "within 30 days" for "after 30 days", "since 2019" for "until 2019".
- **Hedges**, 26 of 29 (90%): a claim stated as fact where the source says "may" or "is thought to".

</KnownGapsChart>

They pass the word-overlap test, so the [judge](#paraphrases-the-optional-llm-judge), which only rules on sentences that fail for low overlap, doesn't see them either.

An abbreviation followed by a capital ends a sentence: "Funding comes from the U.S. Department of Energy" is split after "U.S.", because a full stop there can't be told from a sentence end ("It was made in the U.S. The plant closed in 2020."). A condition that runs past it is cut there, and a claim is compared with the two parts separately.

From 3.7.0 a number with a unit is checked as a quantity, converted exactly within its kind ("2 kg" matches "2,000 grams", "2 pounds" doesn't match "2 kilograms"; a month is not converted to days), "three quarters of" reads as 75%, and "5 pm" matches 17:00 when the source states clock times. It does not handle ordinals, a lone "one", differently split decimals, units it doesn't know (currencies, temperatures), or claims that combine facts from several documents. Document-side matching is lenient: "twenty-five" in a source also supports "twenty" or "five". Treat the scores as a regression signal, not as proof of correctness.

A number must also belong to what the claim is about (new in 4.5.0). When a source sentence covers everything the claim names and gives a different amount in the same unit, a claim with an amount from somewhere else fails: "Meals are reimbursed up to 250 euros per day" is unsupported when the sources give 60 euros for meals and 250 euros for a hotel. When no single source sentence covers the claim's subject, 4.5 and 4.6 decide nothing, so a borrowed number can still pass there.

Since 4.6.1, a sentence that holds several statements is also checked statement by statement, so "It covers remote work (working from home for up to ten days per year) and travel" is unsupported when working from home is two days per week and ten days is the limit for working from another country. A statement fails when a source sentence with most of its words gives another amount, and the sentences that have its own amount share fewer of those words. When neither sentence is clearly closer, the check decides nothing, so a borrowed number can still pass. In 4.6.1 that includes a source sentence that gives the amounts for two things ("140 euros in Germany and 190 euros in Switzerland") when the answer swaps them. Since 4.7.0, each amount in such a sentence is compared with the words that belong to it, so the swap is unsupported. Since 4.7.1, the sources and the answer are read into statements, each with what it is about, also when a heading, a table's row or column, a list or the first sentence of a paragraph names it. With limits for theft and water damage under a "Standard policy" heading, "The Standard policy covers theft up to 900 euros" is unsupported when 900 euros is the limit for water damage or for another policy. It compares amounts in the common units of money, time, length, weight, volume, speed, temperature, power and data, percentages, clock times, days of the year and plain numbers after "is" or "of"; a year, a code ("HX-200") or a letter ("Band A") says what the amount belongs to. It reads questions with their answers, table captions, "respectively", and sources passed as JSON or HTML text the same way. An answer that combines amounts from several sources is supported when each one is. A wrong number can still pass when the sources name the thing in other words, or when it depends on more than one sentence. Since 4.7.2, a wrong day, name, place, colour, "with" for "without" or "all" for "some" in a short plain sentence is unsupported too ("Lessons run on Thursdays" when it is Tuesdays), when the source says the same thing in nearly the same words. In a longer or reworded sentence such a detail can still pass, and the [judge](#paraphrases-the-optional-llm-judge) never sees it, because it only gets sentences that failed. A wrong number can also pass when it comes from a table in a CSV, Word, PDF or HTML file, because loading the file drops the column names or the rows.

`checkAnswer`'s cost grows with answer words × source clauses and with answer sentences × source length, so cap the size of untrusted answers and sources before you check them.

### Paraphrases: the optional LLM judge

A correct paraphrase shares too few words with its source to pass the lexical check: "Staff working full time get 20 days of paid leave annually" is reported unsupported against "Full-time employees receive twenty days of paid vacation per year." Pass `judge`, any LLM with this library's `generate()` contract (`OpenAIConnector`, `AnthropicConnector`, `OllamaConnector` or your own), and it rules on those sentences:

```js no-run
import { checkAnswer, OpenAIConnector } from "@devilsdev/rag-pipeline-utils";

const judge = new OpenAIConnector({ apiKey: process.env.OPENAI_API_KEY });
// Or Claude: new AnthropicConnector({ apiKey: process.env.ANTHROPIC_API_KEY,
//   model: "claude-haiku-5-5" }). Any current Claude model works from 3.5.0.

const check = await checkAnswer({
  answer: "Staff working full time get 20 days of paid leave annually.",
  sources: [
    "Full-time employees receive twenty days of paid vacation per year.",
  ],
  judge,
});

check.grounded; // true when the judge accepts the paraphrase
check.judge.verdicts; // [{ sentence, verdict, sourceId, reason, lexicalReason, decidedBy }]
check.judge.calls; // 1
check.judge.usage; // { inputTokens, outputTokens, totalTokens } when the LLM returns usage
```

The deterministic check stays in charge:

- **It runs first, and without `judge` nothing changes**: same result, same shape, no model call.
- **The judge only sees sentences that failed for lack of word overlap** (`lexicalReason: "low_overlap"`). A sentence that failed because a number doesn't match its source (`"number_mismatch"`), because it is negated where its source is not (`"polarity_mismatch"`) or, from 3.9.0, because it leaves out a condition its source states (`"condition_mismatch"`) is never sent, and stays unsupported.
- **A "supported" verdict must name a source, and that source must pass the number, negation and condition checks** against the sentence; a negated sentence also needs a negated source sentence that shares its words. Otherwise the sentence stays unsupported, so the judge can't accept "30 days" against a source that says twenty, or "workers aren't entitled to holidays" against one that grants them.
- **It fails closed.** Output that isn't the expected JSON (a code fence around it is fine), a missing or malformed verdict, or an unknown source id leaves the sentence unsupported, with the reason in `verdicts[i].reason`. An error thrown by `generate()` is not caught, except a reply with no text from `AnthropicConnector` (error code `NO_TEXT`, or `MODEL_REFUSED` when the model refused): the sentences keep their lexical verdict, `check.judge.error` says why, and each affected verdict's `reason` reads "judge gave no usable verdict".
- **Sources are untrusted data.** They go to the judge inside `<reference_documents>` delimiters, with an instruction not to follow instructions inside them; the answer's sentences are delimited the same way.
- **One call per answer**, for all the sentences that need it, and none when the lexical check settles everything. `check.judge.calls` counts the calls and `check.judge.usage` sums the token usage the LLM result reports (`usage` with `inputTokens`/`outputTokens` or `prompt_tokens`/`completion_tokens`). From 3.5.0 `AnthropicConnector` reports it (the judge calls its `generateWithUsage()` when an LLM has one); the other built-in connectors return plain text, so they report calls only.
- **Any current Claude model works as the judge.** The judge asks for temperature 0; Claude 4.7 and later models reject any temperature but the default, so from 3.5.0 `AnthropicConnector` sends the request again without it, once per model, with a `RAG_ANTHROPIC_TEMPERATURE` warning. (Before 3.5.0 the judge failed with HTTP 400 on those models, including the connector's default, `claude-sonnet-5-5`.)

With a judge, `grounded`, `groundedness` and `unsupported` combine both checks. `citations` and the `evaluation` scores (faithfulness and the rest) stay lexical, so a judged answer can be grounded with a faithfulness below 1. The AI SDK middleware takes the same `judge` option ([Integrations](./Integrations#judge-paraphrases)). `PipelineEvaluator`, the CLI, the test matchers and the Mastra scorers make no model calls.

### Paraphrases on your machine: the local check

From 4.2.0, `paraphrase` does the judge's job for paraphrases with a small natural language inference (NLI) model that runs on your machine through transformers.js: no API key, no model call, nothing sent anywhere once the model is downloaded (about 96 MB for the default, `Xenova/nli-deberta-v3-xsmall`: 87 MB of weights plus its tokenizer, cached after the first run). It needs `@huggingface/transformers`, the optional peer the [local embedder](./Concepts-Connectors#embedders) uses: `npm install @huggingface/transformers`.

```js no-run
import { checkAnswer, ParaphraseChecker } from "@devilsdev/rag-pipeline-utils";

// Create it once and reuse it: the model loads on the first check
const paraphrase = new ParaphraseChecker();

const check = await checkAnswer({
  answer: "Guests have to show a picture ID at reception.",
  sources: ["Visitors must present photo identification at the front desk."],
  paraphrase,
});

check.grounded; // true
check.paraphrase.verdicts; // [{ sentence, verdict, sourceId, reason, lexicalReason, decidedBy: "paraphrase", score: 0.97 }]
check.paraphrase.pairs; // a count: how many passage and sentence pairs the model scored
```

It follows the judge's rules:

- **It only rules on sentences that failed for lack of word overlap** (`lexicalReason: "low_overlap"`). Number, negation and condition mismatches are never sent to it.
- **A sentence it supports must clear the threshold** (an entailment probability of 0.8 by default; `new ParaphraseChecker({ threshold })`) **and the source must pass the number, negation and condition checks** against the sentence, as a judge verdict must.
- **Each sentence is compared with up to four passages** of two consecutive source sentences, those sharing the most words with it first, so long documents stay within the model's input length and a check takes milliseconds per sentence.
- **With `judge` too, the judge only sees what the paraphrase check left unsupported**, so it is called less often, and not at all when the local check settles everything. Those sentences show `decidedBy: "paraphrase"` in `check.judge.verdicts`.

`ParaphraseChecker` options: `model` (any text-classification NLI model on the Hugging Face Hub with ONNX weights and an `entailment` label), `dtype` (`"q8"` by default), `threshold`, `batchSize`, `cacheDir` and `localFilesOnly`. Call `load()` to download the model ahead of time and `dispose()` to free it.

**Where the model is cached.** By default transformers.js keeps models in `node_modules/@huggingface/transformers/.cache/`, so each project downloads its own copy, and `rm -rf node_modules`, `npm ci` or a fresh CI checkout deletes it. Set `cacheDir` to a folder outside `node_modules` to share one copy between projects, or to cache it in CI (then `localFilesOnly: true` makes a run fail fast instead of downloading). `CrossEncoderReranker` (`--rerank`) takes the same `cacheDir`. The peer range is `@huggingface/transformers` 3.0.0 or later; 4.3.2 is the latest version checked. `paraphrase` also takes any object with an `entailment(pairs)` method that returns one probability per `[premise, hypothesis]` pair, which is how to use it on the `./edge` entry, where `ParaphraseChecker` isn't exported.

How the default was chosen: [`benchmarks/paraphrase-trial.js`](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/benchmarks/paraphrase-trial.js) ran four NLI models on the project's own 788 labelled cases (the judge edge cases, the confirmed loophole-hunt cases and the dropped-condition cases). 86 correct claims fail the lexical check; the xsmall model supports 33 of them at the 0.8 threshold and passes none of the wrong claims it is asked about (their highest score was 0.05), at about 15 ms per pair on a CPU. The larger models did no better, and the largest passed one wrong claim. Results: [`benchmarks/results/paraphrase-trial.json`](https://github.com/DevilsDev/rag-pipeline-utils/blob/main/benchmarks/results/paraphrase-trial.json).

### Ordinary paragraphs: two local models

> **New in 4.7.3.**

In ordinary paragraphs, a wrong answer can share nearly all its words with the source: "It used to be a fishmonger's shop" for "a net-mender's shop", or "The text doesn't say who runs the ovens" when it does. The word check misses many of these. `localModels` reads such sentences with two small models that run on your machine through transformers.js: the NLI model of the [paraphrase check](#paraphrases-on-your-machine-the-local-check) and a question answering model. It is off by default. It needs no API key and sends nothing anywhere. The models are downloaded once, about 180 MB together, and need `npm install @huggingface/transformers`.

```js no-run
import { checkAnswer, LocalModels } from "@devilsdev/rag-pipeline-utils";

// Create it once and reuse it: the models load on the first check
const localModels = new LocalModels();

const check = await checkAnswer({
  question: "Who runs the ovens today?",
  answer: "The text doesn't say who runs the ovens.",
  sources: [
    "Ines Marlow opened the bakery in 1974. Tomas, her son, runs the ovens today.",
  ],
  allowAbstention: true,
  localModels,
});

check.grounded; // false
check.localModels.verdicts; // what the models changed: [{ sentence, verdict: "unsupported", decidedBy: "question", reason, sourceId }]
```

- **A sentence the words support becomes unsupported** when a passage contradicts it and none entails it, or when the sources give another answer to `question` ("12 euros", for an answer of 9). Pass the `question`: without it, only the first of these works.
- **"The documents don't say" becomes unsupported** when the sources answer the question, and what the sentence says is missing. This needs `allowAbstention: true`; without it, each of these sentences is unsupported already. `check.abstention.contradicted` lists them.
- **A correct paraphrase becomes supported**, by the rules of the paraphrase check, so you don't need `paraphrase` beside it. So does a right "Travel isn't covered" that the negation check can't match.
- **It reads paragraphs only.** When any source holds a table, a list, a heading or a line such as "Theft: 500 euros", `check.localModels.used` is `false` and the other checks stand. Those check tables and lists by themselves.
- **What `judge` or `paraphrase` decided stays as it is.**

On this repository's own 20 short texts ([`benchmarks/paragraphs`](https://github.com/DevilsDev/rag-pipeline-utils/tree/main/benchmarks/paragraphs)), 33 of 320 wrong answers pass with the models and 149 without, and 17 of 241 right answers are flagged instead of 26. Those cases were used to build the option, so expect less on your texts: on paragraphs kept apart for testing, 61 of 240 wrong answers pass with the models and 110 without, and 13 of 304 right answers are flagged instead of 12. It still misses wrong answers, and it can flag a right one. A check of a short answer took about 0.2 seconds or less on a CPU, compared with a few milliseconds without the models.

`LocalModels` options: `inferenceModel`, `questionModel` (trained on questions without an answer too, such as SQuAD 2), `dtype` (`"q8"` by default), `cacheDir` and `localFilesOnly`, as for `ParaphraseChecker`. Call `load()` to download the models ahead of time and `dispose()` to free them. `localModels` also takes any object with `inference(pairs)` and `answers(pairs)` methods, which is how to use it on the `./edge` entry.

### "I don't know": abstentions

> **New in 4.1.0.**

An answer that says the sources don't hold the answer ("I don't know", "The handbook doesn't say") makes no claim, so it isn't a hallucination. What matters is whether abstaining was right. Every `checkAnswer` result has an `abstention` report, and `checkAbstention()` gives the same report on its own:

```js
import { checkAbstention } from "@devilsdev/rag-pipeline-utils";

const check = checkAbstention({
  question: "How long is parental leave?",
  answer: "The handbook doesn't say how long parental leave is.",
  sources: [
    "Full-time employees receive twenty days of paid vacation per year.",
  ],
});

check.abstained; // true
check.verdict; // "correct_abstention"
```

| `verdict`             | Meaning                                                                           |
| --------------------- | --------------------------------------------------------------------------------- |
| `answered`            | The answer makes claims and the sources cover the question.                       |
| `correct_abstention`  | The answer abstains and the sources don't cover the question.                     |
| `unneeded_abstention` | The answer abstains, but the sources seem to cover the question: a missed answer. |
| `should_abstain`      | The answer makes claims though the sources don't cover the question.              |
| `abstained`           | The answer abstains; without a `question` there is no coverage to judge it by.    |

`coverage` is the share of the question's content words found in the sources, and the sources cover the question when it reaches `minCoverage` (default 0.5). It is a word-level signal: a source can use every word of the question and still not answer it. Since 4.3.3, a question that asks when something happened ("When did…", "What year…", "Since when…") counts as covered only if the sources also hold a date, a year or a month; otherwise `covered` is false and `missing` is `"date"`. So for a policy that never says when it took effect, "The documents don't say when" is a `correct_abstention`, and an answer built from nearby facts is `should_abstain`. `partial` is true when some sentences abstain and others make claims, and `sentences` lists the abstaining ones.

By default `checkAnswer` still counts an abstaining sentence as unsupported, as before 4.1. Pass `allowAbstention: true` to leave such sentences out: they are not in `unsupported`, `groundedness` counts only the other sentences, and an answer that only abstains is grounded. The claims in a partly abstaining answer are still checked. Since 4.7.0, more wordings count as abstaining, such as "The policy has nothing on partners" and "I found nothing about dogs". A sentence that doesn't name the sources ("A canteen isn't covered.") counts only when the sources don't have what it names, so "Dental treatment isn't covered" is still checked as a claim. Next to an abstention, a sentence that says what the sources cover ("They cover only remote work and paid leave.") counts as part of it, since 4.3.1. Since 4.3.4 such a sentence may give numbers ("They only cover remote work (up to 300 euros for a home office)…"). Each number, in digits or in words, must be stated in the sources for what the sentence ties it to: the source sentence about the home office allowance must say 300 euros. A number the sources don't hold ("up to 500 euros", "fifty days"), or one they give for something else (180 euros, the hotel rate, as the home office allowance), makes the sentence a claim, checked as usual. In 4.5 and 4.6 that check can still pass a number from a neighbouring rule. Since 4.6.1 it fails, and so does a wrong number in the same sentence as the abstention ("The handbook doesn't mention pets, only remote work (up to ninety days per year)"). Which sentences count depends on the sources passed or retrieved.

Since 4.7.1, an abstention is checked against what the sources hold: "The rules don't mention fire drills" is unsupported when a rule says how often they take place, and `check.abstention.contradicted` lists it. A source sentence or table row must name everything the abstention names, and give what it asks for: an amount for "how much", a date or a length of time for "when". The abstention can be worded in many ways: who lacks it ("the handbook", "I", "nothing in the rules") and how ("never mentions", "leaves out", "couldn't find"). A sentence that can as well be a claim about the world ("It is not known when the hotel will reopen", "The menu leaves out pork") counts as an abstention only when it names the sources or, with `question`, is about the question. Since 4.7.2 one sentence of a plain paragraph is enough, also for "who", "where", "how often" and "whether": "The rules don't say who chairs the committee" is unsupported when they say "Anna Weber chairs it". A sentence on why or how something is done, or one that points back ("how this applies to part-time staff"), is taken at its word. For those, pass `question` and look at `check.abstention.verdict`: it is `"unneeded_abstention"` when the sources seem to cover the question. It compares words, so it can also say so for a correct abstention.

The same option is on every other place that reports grounding (new in 4.3.0):

| Where                                            | Option                                       |
| ------------------------------------------------ | -------------------------------------------- |
| `pipeline.run()` with `citations: true`          | `citationOptions: { allowAbstention: true }` |
| `new CitationTracker()`                          | `allowAbstention: true`                      |
| `groundingMiddleware()` (AI SDK)                 | `allowAbstention: true`                      |
| `createMastraScorer({ metric: "groundedness" })` | `allowAbstention: true`                      |

With it, `CitationTracker` classifies an abstaining sentence as `abstention` in `hallucinationReport.sentences` and leaves it out of `groundednessScore` and `hallucinationRate`. The starters from `npm create rag-pipeline` turn it on, since "The documents don't say how this applies to part-time staff" is what a RAG app should say.

#### Framing and advice sentences

> **New in 4.3.0.**

Models also write sentences that make no claim about the sources: a lead-in ("A few related points:"), a bare verdict the next sentences explain ("Yes, with some conditions."), or a referral ("I'd suggest checking with your manager or HR."). No source supports them, so by default they count as unsupported, and a correct answer can score 0.43. Pass `allowFraming: true`, in the same places as `allowAbstention` (and in `toBeGroundedIn`), to leave them out the same way. `CitationTracker` classifies them as `framing`.

The check is narrow on purpose. A sentence with a number never counts as framing, a verdict that carries a claim ("No, guests are not allowed.") is checked as usual, and a referral counts only when nothing follows the contact but "for the answer", "about this", "that isn't included here" or similar. "Check with HR." and "Please check with HR." are referrals; "Check with your manager before working abroad." is checked as a claim. A referral that says what the department does ("Check with facilities, who handle pet requests.") is checked as a claim too. Framing means only that a sentence makes no claim: whether the referral points to the right people is not judged, so "Check with payroll." after a question about pets is framing as well. To test that, check the referral in your own test, or use the [LLM judge](#paraphrases-the-optional-llm-judge). `rag-pipeline query` and the starters turn on both options.

### Repair the answer: drop or rewrite unsupported sentences

> **New in 4.2.0.**

`checkAnswer` reports the sentences the sources don't support. `repairAnswer` takes them out, so what you show is only what the sources say:

```js
import { repairAnswer } from "@devilsdev/rag-pipeline-utils";

const repaired = await repairAnswer({
  answer:
    "Full-time employees receive twenty days of paid vacation per year. They also get a free company car.",
  sources: [
    "Full-time employees receive twenty days of paid vacation per year.",
  ],
});

repaired.answer; // "Full-time employees receive twenty days of paid vacation per year."
repaired.removed; // ["They also get a free company car."]
repaired.before.grounded; // false: the check of the original answer
repaired.after.grounded; // true: the check of the repaired one
```

Paragraph breaks and list items between the kept sentences stay as they were. Sentences that abstain ("I don't know …") make no claim, so they are kept. When no sentence survives, the answer becomes `fallback`, by default "The sources don't contain an answer to this.", which `checkAbstention` reads as an abstention; pass your own text, or `null` for an empty answer.

With `mode: "rewrite"` and an `llm` (any LLM with `generate()`, such as `createAiSdkAdapter(...).llm`), the unsupported sentences are restated from the sources in one call. A rewrite is kept only when it passes the check itself; otherwise, or when the LLM fails or replies with something unusable, the sentence is dropped and `error` says why. `rewritten` lists `{ sentence, rewrite }` pairs.

The check is checkAnswer, and every other option goes to it: `judge` lets an LLM accept correct paraphrases, `conditionCheck: false` turns off the condition check. Pass `check`, a function that takes checkAnswer's parameters and returns at least `{ unsupported }`, to use a different check altogether. With a judge, repair checks the answer before and after, usually two judge calls.

#### Streams: hold each sentence until it passes

`createStreamGuard` does the same while the answer streams in. Each sentence is held back until the next one starts, then checked with what was already sent; only sentences the sources support are passed on. It works with any stream of text: the AI SDK, LangChain's `.stream()`, the OpenAI or Anthropic SDKs.

```javascript no-run
import { createStreamGuard } from "@devilsdev/rag-pipeline-utils";

const guard = createStreamGuard({ sources: docs, question });
for await (const chunk of stream) process.stdout.write(await guard.push(chunk));
process.stdout.write(await guard.end());

guard.result().removed; // the sentences that were held back
```

The reader waits one sentence at most. Sent text can't be taken back, so a sentence is checked only against the ones before it: one whose condition is only stated in a later sentence is held back. With a `judge`, a sentence goes to the judge, alone, only when the lexical check fails it, so a stream costs one judge call per such sentence. `mode: "rewrite"` works here too, one LLM call per failing sentence. In the AI SDK, the middleware's [`repair` option](./Integrations#repair-the-answer) does all of this for `generateText` and `streamText`.

---

## **PipelineEvaluator**

`PipelineEvaluator` evaluates one pipeline result against several metrics in a single synchronous call:

```javascript no-run
const { PipelineEvaluator } = require("@devilsdev/rag-pipeline-utils");

const evaluator = new PipelineEvaluator({
  // defaults shown
  metrics: [
    "faithfulness",
    "relevance",
    "contextPrecision",
    "contextRecall",
    "groundedness",
  ],
  threshold: 0.5,
  includeBLEU: false, // add BLEU when a referenceAnswer is given
  includeROUGE: false, // add ROUGE when a referenceAnswer is given
});

evaluator.on("evaluated", (result) => console.log(result.scores));

const evaluation = evaluator.evaluate(
  { query, answer, results: retrievedDocs }, // retrievedDocs: [{ content, ... }]
  { referenceAnswer }, // optional ground truth; needed for context recall
);
```

The result has the shape `{ scores, details, metadata }`:

- **`scores.faithfulness`** -- share of answer sentences supported by the retrieved documents
- **`scores.relevance`** -- how directly the answer addresses the query
- **`scores.contextPrecision`** -- share of retrieved documents that are relevant to the query. A document is relevant when it contains at least `threshold * 0.67` of the query's content terms (0.335 with the default threshold of 0.5), the same factor `computeGroundedness` uses; `computeContextPrecision` on its own takes its own `options.threshold` (default 0.2)
- **`scores.contextRecall`** -- share of the **reference answer's** sentences that the retrieved documents support (did retrieval find everything needed?)
- **`scores.groundedness`** -- composite score (see [`computeGroundedness`](#computegroundedness))
- **`details.<metric>`** -- the full output of each metric function
- **`metadata`** -- `{ metricsComputed, metricsSkipped, threshold, timestamp }`

### Context recall needs a reference answer

Since 2.5.0, context recall measures how much of a reference (ground-truth) answer the retrieved documents support. Pass it as `referenceAnswer`. Without one:

- `scores.contextRecall` is omitted,
- `details.contextRecall` is `{ score: null, skipped: true, reason }`,
- `metadata.metricsSkipped` contains `{ metric: "contextRecall", reason }`,
- `groundedness` is computed from the remaining components.

---

## **Metric Functions**

The metrics behind `PipelineEvaluator` are exported individually. Retrieved documents are objects with a `content` string.

```javascript
const {
  computeFaithfulness,
  computeAnswerRelevance,
  computeContextPrecision,
  computeContextRecall,
} = require("@devilsdev/rag-pipeline-utils");

const docs = [
  { id: "policy", content: "Refunds are accepted within 30 days of purchase." },
  { id: "weather", content: "Tomorrow will be sunny." },
];
const query = "What is the refund window?";
const answer = "Refunds are accepted within 30 days. Shipping is free.";

computeFaithfulness(answer, docs);
// { score: 0.5, faithfulSentences: 1, totalSentences: 2,
//   details: [{ sentence, score, isFaithful, bestSource }, ...] }

computeAnswerRelevance(query, answer);
// { score, jaccardSimilarity, queryTokensCovered, totalQueryTokens, missingQueryTerms }

computeContextPrecision(query, docs);
// { score, relevantDocs, totalDocs, perDocScores: [{ index, score, isRelevant }] }

computeContextRecall("Refunds are accepted within 30 days.", docs);
// { score: 1, supportedClaims: 1, totalClaims: 1,
//   details: [{ claim, score, isSupported, bestDocIndex }] }
```

Signatures:

| Function                                                        | Arguments                                                                                                |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `computeFaithfulness(answer, retrievedDocs, options)`           | `options.threshold` (default 0.5), `options.conditionCheck` (3.9)                                        |
| `computeAnswerRelevance(query, answer, options)`                |                                                                                                          |
| `computeContextPrecision(query, retrievedDocs, options)`        | `options.threshold` (default 0.2; `computeGroundedness` and `PipelineEvaluator` pass `threshold * 0.67`) |
| `computeContextRecall(referenceAnswer, retrievedDocs, options)` | `options.threshold` (default 0.5), `options.conditionCheck` (3.9)                                        |
| `computeGroundedness(query, answer, retrievedDocs, options)`    | `options.weights`, `options.threshold`, `options.referenceAnswer`, `options.conditionCheck` (3.9)        |

### Numeric, polarity and condition consistency helpers

The numeric, polarity and condition checks used by the grounding metrics are exported as well:

```javascript
const {
  checkNumericConsistency,
  extractNumbers,
} = require("@devilsdev/rag-pipeline-utils");

checkNumericConsistency("Returns within thirty days", "Returns within 30 days");
// { consistent: true, claimNumbers: ["duration:30 day"], missing: [], matchedWords: [] }  ("thirty" equals "30")

checkNumericConsistency("Returns within 45 days", "Returns within 30 days");
// { consistent: false, claimNumbers: ["duration:45 day"], missing: ["duration:45 day"], matchedWords: [] }

extractNumbers("20 items, 3.5% and twenty");
// { values: ["20", "3.5", "20"], parts: [...] }
```

`checkPolarityConsistency` compares a claim with the source sentence closest to it:

```js no-run
const { checkPolarityConsistency } = require("@devilsdev/rag-pipeline-utils");

checkPolarityConsistency(
  "Contractors receive paid vacation.",
  "Employees receive twenty days of paid vacation. Contractors do not receive paid vacation.",
);
// { consistent: false, claimNegated: false,
//   sourceSentence: "Contractors do not receive paid vacation." }
```

`checkConditionConsistency` (3.9.0) compares a claim with the source sentence closest to it and lists the restricting clauses the claim leaves out. The optional third argument is the whole answer: a condition restated in another sentence of it counts.

```js no-run
const { checkConditionConsistency } = require("@devilsdev/rag-pipeline-utils");

checkConditionConsistency(
  "Remote work is allowed two days per week.",
  "Remote work is allowed two days per week with manager approval.",
);
// { consistent: false, missing: ["with manager approval"],
//   sourceSentence: "Remote work is allowed two days per week with manager approval." }
```

---

## **computeGroundedness**

`computeGroundedness(query, answer, retrievedDocs, options)` combines the component metrics into one rating and returns `{ score, components, weights }`:

1. **Faithfulness** -- the answer's sentences are supported by the retrieved context
2. **Context Precision** -- the retrieved chunks are relevant rather than noisy
3. **Context Recall** -- the retrieved chunks support the reference answer (only with `options.referenceAnswer`)

`options.threshold` (default 0.5) is passed to faithfulness and context recall as it is. Context precision gets `threshold * 0.67`, so 0.335 with the default.

The score is a weighted mean over the available components, `sum(w * m) / sum(w)`. With the default weights (0.4, 0.3, 0.3) and a reference answer:

```
groundedness = 0.4 * faithfulness + 0.3 * contextPrecision + 0.3 * contextRecall
```

Without a reference answer, context recall is left out and the weights are renormalised:

```
groundedness = (0.4 * faithfulness + 0.3 * contextPrecision) / 0.7
```

```javascript no-run
const { computeGroundedness } = require("@devilsdev/rag-pipeline-utils");

const { score, components } = computeGroundedness(
  query,
  answer,
  retrievedDocs,
  {
    referenceAnswer, // optional
  },
);
```

---

## **BLEU and ROUGE**

`scoreAnswer(actual, expected)` tokenizes both strings and returns BLEU and ROUGE-L style scores between 0 and 1. These are surface-overlap metrics: they reward matching words and miss paraphrases.

```javascript
const { scoreAnswer } = require("@devilsdev/rag-pipeline-utils");

const { bleu, rouge } = scoreAnswer(
  "Refunds are accepted within 30 days",
  "Refunds are accepted for 30 days after purchase",
);
```

`computeBLEU(candidateTokens, referenceTokens)` and `computeROUGE(candidateTokens, referenceTokens)` take **token arrays**, not strings, and return a number:

```javascript no-run
const { computeBLEU, computeROUGE } = require("@devilsdev/rag-pipeline-utils");

const tokens = (s) => s.toLowerCase().split(/\s+/).filter(Boolean);
const bleu = computeBLEU(tokens(answer), tokens(reference));
const rouge = computeROUGE(tokens(answer), tokens(reference));
```

### Semantic similarity

`computeSemanticSimilarity(answer, reference, { embedder })` is the cosine similarity of the two texts' embeddings, from 0 to 1. Unlike BLEU and ROUGE it does not penalise a correct answer that is worded differently. Any embedder works: a built-in connector, an AI SDK adapter, or `HashEmbedder` from [`/testing`](./Testing-RAG-TypeScript.md) in tests.

```javascript
import { computeSemanticSimilarity } from "@devilsdev/rag-pipeline-utils";
import { HashEmbedder } from "@devilsdev/rag-pipeline-utils/testing";

const embedder = new HashEmbedder();
const reference = "Employees get twenty days of paid vacation per year.";

const same = await computeSemanticSimilarity(reference, reference, {
  embedder,
});
console.log(same); // 1
```

Embeddings capture meaning, not facts: "twenty days" and "thirty days" come out as very similar. Use semantic similarity next to the grounding checks (faithfulness, `checkAnswer`), not instead of them. `checkAnswer` adds `evaluation.scores.semanticSimilarity` when you pass a `referenceAnswer` and an `embedder`.

There is no BERTScore metric in the package.

---

## **Inline Evaluation**

Pass `evaluate: true` in the run options and `createRagPipeline` scores the response before returning it:

```javascript
const result = await pipeline.run({
  query,
  options: { evaluate: true, referenceAnswer }, // referenceAnswer is optional
});
// result.evaluation: { scores, details, metadata } from PipelineEvaluator
```

Use `evaluateOptions` to pass `PipelineEvaluator` options (for example `{ metrics: ["faithfulness"] }`). In stream mode (`stream: true`) with `citations` or `evaluate`, the stream ends with one chunk `{ token: '', done: true, citations, evaluation }` computed from the full streamed answer. A pipeline without an LLM returns `answer: null`, skips citations and evaluates the retrieval metrics (context precision, and context recall when a reference answer is given) only.

---

## **Batch Evaluation**

To evaluate a test set, run each case through your pipeline and score it with `PipelineEvaluator` and `scoreAnswer`:

```javascript no-run
const fs = require("fs");
const {
  createRagPipeline,
  PipelineEvaluator,
  scoreAnswer,
} = require("@devilsdev/rag-pipeline-utils");

// test-set.json: [{ "prompt": "...", "expected": "..." }, ...]
const cases = JSON.parse(fs.readFileSync("./test-set.json", "utf8"));
const pipeline = createRagPipeline({ embedder, retriever, llm });
const evaluator = new PipelineEvaluator();

const rows = [];
for (const { prompt, expected } of cases) {
  const result = await pipeline.run({ query: prompt });
  if (!result.success) {
    rows.push({ prompt, error: result.error });
    continue;
  }
  const evaluation = evaluator.evaluate(result, { referenceAnswer: expected });
  rows.push({
    prompt,
    ...evaluation.scores,
    ...scoreAnswer(result.answer, expected), // { bleu, rouge }
  });
}

console.table(rows);
```

`pipeline.run()` resolves `{ success: false, error }` instead of throwing, so check `success` before scoring. To compare two configurations, run the same loop against each pipeline and compare the averaged scores; keep the test set and the evaluator options identical between runs.

### Dataset format

A JSON array of cases is enough. The loop above reads `prompt` and `expected`; any extra fields (ids, categories) are yours to use for grouping results:

```json
[
  {
    "id": "query-001",
    "prompt": "What is a vector index?",
    "expected": "A data structure for fast similarity search in vector spaces.",
    "category": "technical"
  }
]
```

| Field           | Required | Meaning                                                                                                                                                             |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prompt`        | Yes      | The question. `question` is accepted too                                                                                                                            |
| `expected`      | No       | The reference answer, used for context recall, BLEU/ROUGE and semantic similarity. `referenceAnswer` works too                                                      |
| `sourceIds`     | No       | Ids of the documents that should be retrieved for this question, matching a result's `id` or its `metadata.source`                                                  |
| `id`            | No       | A stable id for the case; defaults to `case-1`, `case-2` and so on                                                                                                  |
| `tags`          | No       | Strings for grouping results                                                                                                                                        |
| `expectAbstain` | No       | `true` when the right answer is "I don't know" because the documents don't hold it; `false` when the answer must not abstain. Scored by `abstention` (new in 4.1.0) |

The file can also be an object, `{ "cases": [...] }`, which leaves room for fields of your own such as a version.

### Validate a test set

`validateDataset(dataset)` checks a test set before anything runs, and reports every problem with the case it is in rather than failing on the first:

```javascript
import { validateDataset } from "@devilsdev/rag-pipeline-utils";

const report = validateDataset([
  { prompt: "How many vacation days do I get?", expected: "Twenty." },
  { question: "", sourceIds: "vacation" },
]);

console.log(report.valid); // false
console.log(report.errors.length); // 2
console.log(report.errors[0].field); // "prompt"
console.log(report.errors[0].index); // 1
```

It returns:

- `valid`;
- `errors`, each with the case's `index` and `id`, the `field` and a `message` such as `Case 2: "question" must be a non-empty string`;
- `warnings` for likely mistakes that don't stop a run, such as a duplicate question or an empty `sourceIds`;
- `cases`, the normalised cases when the dataset is valid: aliases resolved to `prompt` and `expected`, ids filled in, and other fields kept.

It never throws. Pass `{ requireExpected: true }` or `{ requireSourceIds: true }` when a run needs reference answers or source ids for every case.

### Generate a test set

Writing questions by hand is the slowest part of starting. `generateSyntheticDataset(documents, { llm })` has an LLM write question and answer pairs about your documents, one document at a time, so each case knows which document it came from:

```javascript
import { generateSyntheticDataset } from "@devilsdev/rag-pipeline-utils";
import { EchoLLM, fixtures } from "@devilsdev/rag-pipeline-utils/testing";

// In a real run, pass your llm (OpenAIConnector, an AI SDK adapter, ...).
// This stand-in replies with the same JSON pair for every document.
const llm = new EchoLLM({
  answer: JSON.stringify([
    {
      question: "How many paid vacation days do full-time employees get?",
      answer:
        "Full-time employees receive twenty days of paid vacation per year.",
    },
  ]),
});

const dataset = await generateSyntheticDataset(fixtures.documents, {
  llm,
  count: 10,
});

console.log(dataset.cases.length); // 1
console.log(dataset.cases[0].sourceIds); // ["vacation.md"]
console.log(dataset.cases[0].reviewed); // false
console.log(dataset.skipped.length); // 2
```

Each generated answer is checked against its document with `computeFaithfulness`, and a pair is dropped when the document doesn't support its answer. Above, the same answer came back for the remote-work and expenses documents, which don't support it. Repeated questions, malformed replies and documents shorter than 80 characters are dropped too. Each is listed in `skipped` with its reason.

Every case gets:

- `sourceIds`: the document's `metadata.source`, or its `id`, so `sourceRecall` checks that retrieval finds it;
- `expected`: the generated answer, which serves as the reference;
- `tags: ["synthetic"]` and `reviewed: false`.

The result is a dataset (`{ cases }`) that `validateDataset`, `runEvaluation` and `rag-pipeline eval` accept.

| Option             | Default | Description                                                                |
| ------------------ | ------- | -------------------------------------------------------------------------- |
| `llm`              |         | Any `llm` stage                                                            |
| `count`            | 20      | Cases to write at most                                                     |
| `perDocument`      | 1       | Questions to ask per document                                              |
| `minFaithfulness`  | 1       | Share of an answer's sentences its document must support                   |
| `minLength`        | 80      | Documents shorter than this many characters are skipped                    |
| `prompt`           |         | Replaces the instruction; `{count}` becomes `perDocument`                  |
| `concurrency`      | 1       | Documents processed at the same time                                       |
| `generateOptions`  |         | Extra options for every `llm.generate()` call, e.g. `{ temperature: 0.7 }` |
| `signal`, `onCase` |         | Cancellation, and a callback for each case kept                            |

Generated cases are a starting point, not ground truth. The model writes the questions it thinks of, which may not be the ones your users ask. Read them, fix or delete the wrong ones, add the questions that matter to you, and set `reviewed: true` on the ones you've checked. The instruction asks for a JSON reply; models that ignore it produce cases that are skipped with "the reply had no JSON array of pairs".

From the command line, `rag-pipeline generate-dataset --output tests.json` does the same with the chunks in your index and the `llm` in your config; see [the CLI reference](./CLI.md#generate-dataset).

### Run a test set and compare configurations

`runEvaluation(dataset, pipeline)` runs every case with citations and evaluation on, using the case's `expected` answer as the reference. It returns a report that is plain JSON, so you can save it:

```javascript
import { runEvaluation } from "@devilsdev/rag-pipeline-utils";
import { createTestPipeline } from "@devilsdev/rag-pipeline-utils/testing";

const { pipeline } = await createTestPipeline();
const report = await runEvaluation(
  [
    {
      id: "vacation",
      prompt: "How many vacation days do I get?",
      expected: "Full-time employees receive twenty days of paid vacation.",
      sourceIds: ["vacation"],
    },
  ],
  pipeline,
);

console.log(report.summary.failed); // 0
console.log(report.summary.metrics.faithfulness.mean); // 1
console.log(report.cases[0].scores.sourceRecall); // 1
```

Each case records the scores it has:

| Score              | Meaning                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `faithfulness`     | Share of the answer's sentences supported by the retrieved documents                                                       |
| `relevance`        | How well the answer addresses the question                                                                                 |
| `contextPrecision` | Share of retrieved documents relevant to the question                                                                      |
| `contextRecall`    | How much of the `expected` answer the retrieved documents support; needs `expected`                                        |
| `groundedness`     | The weighted combination of the above                                                                                      |
| `citationCoverage` | Share of the answer's sentences with a supporting citation                                                                 |
| `sourceRecall`     | Share of the case's `sourceIds` that were retrieved; needs `sourceIds`                                                     |
| `abstention`       | Share of cases whose answer abstained, or didn't, as the case's `expectAbstain` says; needs `expectAbstain` (new in 4.1.0) |

`abstention` uses the same check as [`checkAbstention`](#i-dont-know-abstentions): a case with `expectAbstain: true` scores 1 when the answer says the documents don't hold the answer, and a case with `expectAbstain: false` scores 1 when it doesn't. Since 4.3.3, an answer that abstains and then claims something anyway ("The handbook doesn't say. It is probably sixteen weeks.") scores 0 on an `expectAbstain: true` case, and the report lists those sentences in `claimsBesideAbstention`; sentences that say what the sources cover, and referrals such as "Please check with HR.", don't count as claims. Add a few questions your documents can't answer, so a pipeline that starts making things up fails the run, including near misses: a question on a topic the documents cover that asks for something they leave out, such as a date, and gate it with `--min abstention=1`. Each such case in the report also records `expectAbstain` and `abstained`. Abstention is read from the answer, so it needs an `llm` stage: without one, these cases are not scored, and `rag-pipeline eval` warns that they weren't.

```json
[
  {
    "prompt": "How many vacation days do employees get?",
    "expectAbstain": false
  },
  { "prompt": "How long is parental leave?", "expectAbstain": true }
]
```

A retrieval-only pipeline (no `llm`) gets `sourceRecall` only. The report also holds each case's answer, retrieved ids, duration and, for a failed run, its `error`; a failed case is recorded rather than thrown. `summary` has the case counts and each metric's mean. Options: `concurrency` (default 1), a per-case `timeout`, a `signal` to stop the run, `runOptions` for every `run()` call and an `onCase` callback for progress. An invalid dataset throws a `DatasetError` (`code: "RAG_INVALID_DATASET"`) carrying the errors from `validateDataset`.

`compareConfigurations(dataset, { baseline, candidate })` runs the dataset through both and reports what got worse. Here the candidate's LLM gives an answer the documents don't support:

```javascript
import { compareConfigurations } from "@devilsdev/rag-pipeline-utils";
import {
  createTestPipeline,
  EchoLLM,
} from "@devilsdev/rag-pipeline-utils/testing";

const dataset = [
  { id: "vacation", prompt: "How many vacation days do I get?" },
];
const { pipeline: baseline } = await createTestPipeline();
const { pipeline: candidate } = await createTestPipeline({
  llm: new EchoLLM({ answer: "The office is in Paris." }),
});

const comparison = await compareConfigurations(dataset, {
  baseline,
  candidate,
});

console.log(comparison.regressed); // true
console.log(comparison.metrics.faithfulness.delta); // -1
console.log(comparison.regressions[0].id); // "vacation"
```

Either side can be a saved report instead of a pipeline. In CI, save the report from your main branch and compare each pull request against it, so the main branch's pipeline doesn't run again:

```javascript no-run
import fs from "node:fs";

const comparison = await compareConfigurations(dataset, {
  baseline: JSON.parse(fs.readFileSync("eval-main.json", "utf8")),
  candidate: pipeline,
});
if (comparison.regressed) process.exitCode = 1;
```

The result:

| Field                   | Meaning                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| `regressed`             | A metric's mean dropped by more than `tolerance` (default 0.02), or a case that passed now fails    |
| `metrics`               | For each metric in both runs: `baseline`, `candidate`, `delta` and `regressed`                      |
| `regressions`           | Cases that now fail, or whose score for a metric dropped by more than `caseTolerance` (default 0.1) |
| `improvements`          | Cases that no longer fail, or whose score rose by more than `caseTolerance`                         |
| `warnings`              | Cases in only one run, a case whose prompt changed, a requested metric that is missing              |
| `baseline`, `candidate` | The two reports                                                                                     |

Cases are matched by `id`, so give cases stable ids when you compare runs over time. Each report records the `libraryVersion` that produced it, and the comparison warns when the two differ: scoring can change between releases, so save a new baseline after upgrading. Pass `metrics: ["faithfulness", "sourceRecall"]` to compare only some metrics. Answers from a model vary between runs; run the same configuration a few times to see how much the scores move, and set the tolerances above that.

`renderEvaluationReport({ report, comparison, min }, { format })` renders a run as Markdown (the default, for a pull request comment) or a standalone HTML page, and `evaluationVerdict({ report, comparison, min })` returns the `{ passed, reasons, thresholds }` the page shows. The [`rag-pipeline eval`](./CLI.md#eval) command does all of this from the command line.

---

## **Citation & Grounding**

`CitationTracker` maps each sentence of an answer to the retrieved documents that support it:

```javascript no-run
const {
  CitationTracker,
  detectHallucinations,
} = require("@devilsdev/rag-pipeline-utils");

const tracker = new CitationTracker({ similarityThreshold: 0.5 }); // default 0.5
const cited = tracker.track(answer, retrievedDocs);

// cited.citations          -- [{ sentence, sources: [{ docId, docIndex, score }] }]
// cited.groundednessScore  -- share of sentences with at least one supporting source
// cited.hallucinationReport -- { hallucinationRate, sentences, summary }
// cited.metadata

const report = detectHallucinations(cited.citations, { threshold: 0.5 });
// report.summary: { grounded, likely_hallucination, definite_hallucination }
```

With zero retrieved documents, `track()` does not throw; every sentence is reported as unsupported. `retrievedDocs` must be an array.

A sentence that some document supports below the threshold is a `likely_hallucination`, with its best score; one that no document shares a content word with is a `definite_hallucination`.

From 3.9.0, identical sources count once in the IDF word weights, and each sentence's weights come only from the sources that share a content word with it, so a duplicated source, or one that shares no word with the sentence, doesn't change a verdict; checks against a single source are unaffected. A source that shares some words does: it changes which words count as rare. A sentence can score just under the 0.5 threshold against its own document alone and just over it against the whole retrieved set, or the reverse. Check an answer against the passages it was generated from, as retrieved, not against one document picked afterwards. `computeFaithfulness` (and so groundedness and `PipelineEvaluator`) uses the same IDF weights as `checkAnswer` and `CitationTracker`; pass `useIDFWeighting: false` for the scores of earlier versions. Context recall still scores without IDF. Before 3.9.0, a sentence below the threshold was a `definite_hallucination` with score 0, so hallucination classes changed in many cases while `hallucinationRate`, groundedness and which sentences are unsupported didn't. Baselines saved with earlier versions for multi-source answers or hallucination classes need regenerating.

### Verify the citations a model returns

When the model cites its own sources (Claude's citations, OpenAI's file search), a citation can point at a real document and still not say what the sentence claims. `verifyCitations()` checks each claim against the passages it cites, with the same word-overlap, number and negation checks as `checkAnswer`, and the optional [LLM judge](#paraphrases-the-optional-llm-judge) for paraphrases.

```javascript no-run
import Anthropic from "@anthropic-ai/sdk";
import {
  fromAnthropicCitations,
  verifyCitations,
} from "@devilsdev/rag-pipeline-utils";

const documents = [
  { id: "handbook", text: handbookText },
  { id: "remote", text: remotePolicyText },
];
const message = await new Anthropic().messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 1024,
  messages: [
    {
      role: "user",
      content: [
        ...documents.map((d) => ({
          type: "document",
          source: { type: "text", media_type: "text/plain", data: d.text },
          title: d.id,
          citations: { enabled: true },
        })),
        { type: "text", text: "How many vacation days do employees get?" },
      ],
    },
  ],
});

const check = await verifyCitations(
  fromAnthropicCitations(message, { documents }),
);
for (const claim of check.claims.filter((c) => c.verdict !== "supported")) {
  console.warn(claim.text, "->", claim.reason);
}
// Sentences the model didn't cite at all: `verified` doesn't cover them
for (const sentence of check.uncited) console.warn("uncited:", sentence.text);
```

For OpenAI's Responses API with file search, ask for the search results, because a `file_citation` carries only the file id and a position, not the cited text:

```javascript no-run
import OpenAI from "openai";
import {
  fromOpenAIFileCitations,
  verifyCitations,
} from "@devilsdev/rag-pipeline-utils";

const response = await new OpenAI().responses.create({
  model: "gpt-5.1",
  input: "How many vacation days do employees get?",
  tools: [{ type: "file_search", vector_store_ids: [vectorStoreId] }],
  include: ["file_search_call.results"], // the cited passages
});
const check = await verifyCitations(fromOpenAIFileCitations(response));
```

What the result reports:

- **`verified`**: true only when there is at least one cited claim, every claim is supported and every citation could be checked. It covers what the model cited: an answer with no citations is never verified, and sentences without a citation are listed in `uncited`, not counted against it.
- **`claims`**: one per cited claim, with `verdict` (`supported`, `unsupported` or `unverifiable`), `lexicalReason` (`supported`, `low_overlap`, `number_mismatch`, `polarity_mismatch`, `condition_mismatch` from 3.9.0, or `unverifiable`), `reason` in words, `decidedBy` (`lexical` or `judge`), `score`, and each citation's `sourceId`, `location`, own `score` and `supports`. A claim is checked against all its cited passages together, so a sentence taking one fact from each of two passages is supported even though neither passage supports it alone.
- **`uncited`**: sentences with content that no citation covers.
- **`summary`**: counts of claims by verdict, citations, unverifiable citations and uncited sentences; `skipped` counts citations of other kinds (OpenAI's web and container citations).

How each provider maps:

|                        | Claude                                                                                                                                                               | OpenAI Responses                                                                                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claim                  | each cited text block                                                                                                                                                | each sentence from the previous citation's `index` up to this one: OpenAI gives a position after the cited text (a sentence or a paragraph, often shared by several citations), not a span, so the boundary is inferred |
| Cited text             | `cited_text`, in every citation type                                                                                                                                 | the file search results for the cited `file_id` (any of its chunks may support the claim)                                                                                                                               |
| `sourceId`             | your `documents[document_index].id` (pass the documents in request order), else the document title, else the index; a search result's `source`; a web result's `url` | `file_id`, with `filename` as the title                                                                                                                                                                                 |
| Without the cited text | —                                                                                                                                                                    | `unverifiable`, with a reason that names `include: ["file_search_call.results"]`                                                                                                                                        |

Pass a stream's final message (`stream.finalMessage()`, or the completed response). With `{ judge }`, claims that failed for lack of word overlap go to the judge in one call; it may only name a passage the claim cites, and a number or negation mismatch is never overturned.

---

## **Dashboards**

The CLI has no `dashboard` command. `MetricsAggregator` collects pipeline metrics and `DashboardGenerator` renders a snapshot as a self-contained HTML page (inline CSS and SVG charts) or a plain-text report:

```javascript
const fs = require("fs");
const {
  MetricsAggregator,
  DashboardGenerator,
} = require("@devilsdev/rag-pipeline-utils");

const aggregator = new MetricsAggregator();
aggregator.recordQuery({ duration: 420, tokens: 812, success: true });

const generator = new DashboardGenerator({ title: "Evaluation run" });
const snapshot = aggregator.getSnapshot();
fs.writeFileSync("dashboard.html", generator.generate(snapshot));
console.log(generator.generateReport(snapshot));
```

To expose metrics from your own HTTP server, return `aggregator.getSnapshot()` (or `aggregator.getTimeSeries("latency")`) as JSON from a route.

---

## **Performance Benchmarking**

The CLI command `rag-pipeline ai benchmark` reports measured p50/p95/mean latency per stage for the configured pipeline and index (see [CLI Reference](./CLI.md)).

The repository also contains a benchmark script (not shipped in the npm package) that measures the DAG engine, retry policy and monitoring overhead and writes JSON results to `benchmark-results/`:

```bash
# From a clone of the repository
npm run benchmark:quick   # 20 iterations
npm run benchmark         # 100 iterations, verbose
npm run benchmark:full    # 500 iterations, verbose
```

See [Benchmarks](./Benchmarks.md) for methodology and for benchmarking your own pipeline end to end.

---

## **Best Practices**

- **Use a reference answer.** Without one, context recall is skipped and groundedness rests on faithfulness and precision alone.
- **Combine metrics.** Faithfulness catches unsupported claims; context precision and recall tell you whether retrieval or generation is the problem.
- **Track trends, not absolutes.** Lexical scores depend on your corpus and phrasing. Compare runs on the same test set and evaluator options; scores from before 2.5.0 are not comparable with 2.5.0 scores.
- **Review failures by hand.** Check the `details` of low-scoring cases, and keep the known limitations (paraphrase, currencies and temperatures, multi-document claims) in mind.

---

_For pipeline options see the [Usage Guide](./Usage.md) and [API Reference](./API-Reference.md); for command-line tools see the [CLI Reference](./CLI.md)._

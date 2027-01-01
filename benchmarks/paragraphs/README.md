# Ordinary paragraphs, with and without the local models

Scores `checkAnswer` on answers about plain prose, without and with
`localModels` (two small models run on your machine). The gate in
[`../answer-check`](../answer-check/README.md) doesn't use the models.

- `paragraphs/`: 20 short texts, each with right facts, wrong facts, and "the
  documents don't say", right and wrong.
- `rules/`: six sets of rules on two things that are easy to mix up, such as an
  Active and a Total membership, in four layouts.

The thresholds in `src/grounding/prose-check.js` were chosen on the cases with
`"split": "dev"`. The held-out paragraphs, which are not in this repository,
say how well they work on texts that nobody tuned on.

```bash
npm install --no-save @huggingface/transformers
node benchmarks/paragraphs/run.js            # both sets, a few minutes
node benchmarks/paragraphs/run.js <folder>   # a set with sources.json and cases.jsonl
```

`--models <folder>` reads the models from a folder such as
`<folder>/Xenova/nli-deberta-v3-xsmall`, without downloading them.
`--only with` or `--only without` scores one side.

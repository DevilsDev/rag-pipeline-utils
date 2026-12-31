# Answer-check test set and release gate

Measures how often `checkAnswer` passes a wrong answer or flags a right one,
and blocks a release where any of those counts went up.

## The test set

`cases/` holds the open part: `sources.json` (the documents) and
`cases.jsonl` (one answer per line, with what is right or wrong about it).
`generate.js` writes both from:

- `worlds.js` and `layouts.js`: four sets of rules (insurance limits, leave,
  warranties, travel expenses), each written in 11 layouts, with every kind of
  mistake and right answers beside them;
- `near-rules.json`: rules that differ only in a small word or a number
  ("over 55", "one dog");
- `reported.json`: what users and earlier checks sent, and KolmoPDF's test
  with the same two amounts in reverse order under two policies.

What an answer should score comes from the rules it is about, not from what
the check does today. If you think a case is wrong, change it for that
reason only.

The **held-out part** has other rules and wordings, and is not in this
repository, so its score shows whether a fix works beyond the cases its author
saw. Only its totals are published. Whoever changes the check must not read it.

## What counts

- **A wrong answer is caught** when the sentence with the mistake is in
  `unsupported`.
- **A right answer is flagged** when the result isn't `grounded`.
- Every answer is checked with `allowAbstention` and `allowFraming` on, and
  again with both off. With them off, `checkAnswer` reports every "the
  documents don't say" sentence by design, so a right one isn't counted there.
- "The documents don't say", when they do, counts as a wrong answer that must
  be in `unsupported`. The `unneeded_abstention` verdict alone doesn't count:
  an app that reads `grounded` would show the answer.

## Commands

```bash
npm run answer-check -- score            # score src/ and print the tables
npm run answer-check -- score --errors   # and list every answer it got wrong
npm run answer-check:gate                # what CI runs
npm run answer-check -- record           # save the open part's results for this version
npm run answer-check -- report           # the saved error rates, as Markdown
```

`--package <folder>` scores an installed package instead of `src/`.

## Releasing a version

`benchmarks/results/answer-check/<version>.json` holds the results of each
release. The gate compares every count (layout, kind of answer, abstention on
or off) with the release before and with this version's own results, and
fails if one is higher, or if a reported case that worked is wrong now.

1. Raise the version, then run `npm run answer-check -- record --held-out <dir>`
   with the held-out part.
2. Run `node benchmarks/render.js`, which puts the error rates on the
   Benchmarks page, and commit both.

The release workflow runs the gate with `--release` on the built package. It
also refuses a version whose `src/` changed after its held-out part was scored.

After a release, add new held-out answers for what the next one targets, before
anyone scores a build of it. Score the last two releases again on the new set,
the latest with `--released`: from then on, pull requests are compared with
that release only. New answers can show that it was worse than the one before.
The Benchmarks page says so, but it no longer blocks work on the next version.
The release workflow ignores `--released`.

To add cases, edit the files above, run `generate.js`, and score the previous
release again with `--package`, so both versions are measured on the same set.

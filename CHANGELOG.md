# Changelog

All notable changes to this project are documented here.

This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
and the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

Older history (pre-2.4.0) is preserved in the
[GitHub releases](https://github.com/DevilsDev/rag-pipeline-utils/releases)
page.

> **Upgrading from 3.x?** 4.0.0 removes only what 3.x deprecated: see
> [4.0.0](#400---2026-12-03). **From 3.8.1 or earlier,** also re-ingest
> documents with top-level access restrictions in Qdrant, Pinecone,
> Weaviate or pgvector: see [3.8.2](#382---2026-11-09).

## [Unreleased]

### Added

- **Two local models for ordinary paragraphs, as an option.**
  `checkAnswer({ localModels: new LocalModels() })` finds wrong answers that
  share their words with the sources, such as a wrong name, or "the documents
  don't say" when they do. Off by default. The models run on your machine
  (about 180 MB, downloaded once) and need `@huggingface/transformers`. They
  read only sources without tables, lists and headings. See
  [Evaluation](https://devilsdev.github.io/rag-pipeline-utils/docs/Evaluation#ordinary-paragraphs-two-local-models).

### Fixed

- **A weekday price given as the weekend price is unsupported** in any wording.
  With the columns "Weekday price" and "Weekend price", "A student ticket costs
  15 euros at the weekend" passed with the weekday's 15 euros: "weekend" was
  read as another word before "price" than elsewhere. Right answers such as "On
  weekends, students pay 19 euros" are no longer flagged for the same reason.
- **An amount given for a policy, plan or tariff that no source names is
  unsupported** when the sources give it for another one: "The Standard policy
  has a storm limit of 3,000 euros", from a table under the heading "Premium
  policy". It passed when no other source mentioned the Standard policy.
- **More of a table's surroundings are read.** A long caption or sentence right
  above a table now says whose amounts it holds, and so does a row such as
  "Plus policy" on its own, so another policy's amount is unsupported.
- **An amount is tied to its column, also when the answer words it another
  way.** "Theft is covered up to 50 euros" is unsupported when 50 euros is the
  excess and the limit is 500, and so is "The Condor weighs 3.2 kg", its
  maximum load, or "The double room costs $25", its resort fee. This
  covers common kinds of columns, such as limits, prices, deposits, weights,
  times, budgets and results.
- **Rows that only a code, a group or a sign tells apart**: an amount of
  "AHU#2" for "AHU#1", of station 5 for station 4, of the "Morning" rows for
  the afternoon, or 65 where the table says -65, is unsupported.
- **Tables "in thousands" or "in millions"**: "$210,000" is no longer flagged
  when the table says 210 and its title "dollars in thousands", "($000)" or
  "(USD thousand)", and "4.3 million tons" when the title says "(1,000 tons)".
  The scale can also stand on a line of its own between the title and the table.
- **"The documents don't say" is unsupported when a table does say it**, also
  for a row with a size in its name ("a price for two weeks"), a year, or
  another word for the column ("how much it weighs").
- **A code column before the names of the rows** no longer hides the names, so
  an amount from another row is unsupported there too.
- **Rows named by a date or a time of day**: an amount measured at 14:15 is
  unsupported for 8:30, and so is one of another day. "August 14 at 8:30 am"
  finds the row "8/14/2003 | 0830".
- **Headers in two rows**, such as years that are each split into "Imports" and
  "Exports", are read together, so an amount from the other half is
  unsupported.
- **Two numbers with a hyphen can't be swapped**: the night desk's phone number
  given for reception, or order 4471-A given the contents of 4471-B.
- **"9kg" is read like "9 kg"**, with and without the space, in answers and
  sources, and so are other units such as m, cm, ml, GB and W. Another product's
  "9kg" passed for one of "14 kg", and the right "14kg" was flagged when the
  source had a space.
- **"A one-bedroom flat" is another thing than one with two bedrooms**, and a
  one-hour ticket another than a day ticket, so the price of one is unsupported
  for the other. "10h" is read as 10 hours, and "12EUR" as 12 EUR.
- **Columns whose names have a number in them**, such as "1999 Old | 1999 New"
  or "Total million bushels": the first row was read as data, so amounts from
  every other column passed. "9,915 million bushels" is no longer flagged for
  9,915 in such a column.
- **More codes are read as names**: "42-KD-9", "RC/12", "policy no. 77-A". A
  sentence no longer ends after "no." before such a code.
- **"IT" and "US" aren't "it" and "us"**, so the limit for HR is unsupported
  for IT.
- **The Free plan is a plan**: "The Free plan includes 50 GB of storage" passed
  when 50 GB was the Pro plan's, in tables, lists, headings and sentences,
  because "free" was skipped as an ordinary word. The same for a heading "PLUS"
  or "MAX" in capitals.
- **Columns named by a full date**, such as "March 31, 2003" in a balance
  sheet: right answers were flagged, and an amount of the other date could pass.
- **Another row's number in a table without units** no longer passes when a
  paragraph beside the table has a word of the answer that the table lacks.
- **The day of an amount in a sentence**: "On June 30, the fund insured 1,240
  banks" passed when that was on March 31 and June 30 was the day of something
  else. The right day after the amount ("on 31 March") could be flagged.
- **Rows named by a day and a time**: under a title with "June 2011", the row
  "14 / 1200" is 14 June at 12:00, so another row's number no longer passes.
  "6/9/2004 1430" in a table is at 14:30.
- **Readings under the name of a place with a number**, such as "Moss Lake
  (site 3)" or "Moss River 2.5 kilometers above mouth", belong to that place.
  "43 mg/L" is compared with a column "Dissolved solids".
- **"Pty. Ltd." and "Co. KG" no longer end a sentence**, so the amount after
  such a name is compared with the rest of its sentence.
- **Codes in a list belong to their row**: with "41071 | Brinford | QBRI", the
  answers "The code of Aldmoor is 41071" and "The unit of Aldmoor is QBRI"
  passed. Codes of letters, short codes and codes before the name count too.
- **Columns named by numbers or times**, such as "Model | 12 | 24 | 36" for
  hours ahead or "Plan | 12 months | 24 months": an amount of another column
  passed, or right answers were flagged.
- **Columns such as "Market Year Begin: Jan 2007"**: their numbers were read as
  years, so another column's number passed.
- **Right answers flagged with their own cell**: in a table counted in
  thousands, and for "AHU#2" beside "AHU#1".
- **Columns in metres, litres, grams and other units written out**: with
  "Depth (metres)", another row's or column's number passed.
- **Tables that only their titles tell apart**: an amount from "Total tobacco"
  given for "Flue-cured tobacco", or a morning reading for the afternoon, is
  unsupported. A heading
  above both tables no longer counts as the title of one.
- **A date in a title with years as columns**: "On March 31, 2003, total assets
  were $512 million" is no longer flagged when the title says "March 31" and
  the column "2003".
- **Ranges and concentrations**: "27-28 metres" is one amount, and "milligrams
  per liter" is the same unit as "mg/L".
- **"The documents don't mention how many people the tent sleeps" is
  unsupported** when they say that it "sleeps two".

## [4.7.2] - 2026-12-31

A patch release. No API is removed and no config needs to change. Some verdicts
of `checkAnswer` differ from 4.7.1.

- **Ingest CSV, HTML, Word and PDF files with tables again** after upgrading.
  An index built by an earlier version keeps the old chunks, so the fix below
  doesn't reach it. Markdown and text files, and files without tables, give
  the same chunks as before. The MCP server reads its folder at each start and
  needs nothing.
- **Add the page's text to your `keepPages` entries.** Without it, an entry
  still approves whatever page has that number.
- **4.7.1 was worse than 4.7.0 on ordinary paragraphs** with
  `allowAbstention`, and 4.7.2 only partly makes up for it: in our hidden test,
  wrong answers that pass went from 89 of 240 on 4.7.0 to 121, and are now 114. Right answers flagged there went from 206 of 304 to 12, and stay at 12.
- **How often `checkAnswer` is still wrong** in the whole hidden test, 4.7.1 →
  4.7.2, with `allowAbstention`: wrong answers that pass 16.6% → 14.9% (798 of
  5,344), right answers flagged 11.4% → 10.4% (518 of 4,959). Without it: 7.4%
  → 6.5% and 15.4% → 14.0%. The set is written to be hard, so your rates will
  differ.

### Added

- **A kept PDF page can be tied to its text.** Give the page's text with its
  number, `"docs/handbook.pdf": [{ "page": 2, "reason": "Section divider",
"text": "Part Two: Travel" }]`, and `keepPages` holds only while page 2 still
  says that. When it doesn't, the approval and its reason are not used, and
  `ingest` prints the old and the new text together, and the page that has the
  approved text now. `loadDocuments` gives a `RAG_KEEP_PAGES_CHANGED` warning.
  Until now the approval followed the number: after a page was inserted, the
  new page was indexed as `kept`, with the old page's reason. Found by
  [Kent Bodrov](https://dev.to/innokentyb).

### Changed

- **An approval by page number only is pointed out.** `keepPages` entries
  without `text` keep working, but they still follow the number. `ingest` now
  prints the entry to use in their place, with the page's current text, and
  `loadDocuments` gives a `RAG_KEEP_PAGES_NO_TEXT` warning. Check that the
  text is what you approved, then paste the entry.

### Fixed

- **A wrong number with a hyphen is unsupported again, a bug in 4.7.1.** It
  compared only the part before the hyphen, so "The phone number of Repairs is
  555-0187" passed for "555-0142". 4.7.0 flagged it. The fix covers phone,
  policy, order and account numbers, and ranges such as "10-12 weeks".
- **`checkAnswer` lets fewer wrong "the documents don't say" answers pass**,
  most of all for ordinary paragraphs. "The rules don't say who chairs the
  committee" is unsupported when a sentence names the chair.
- **"Not covered" answers are read in more wordings**, in the answer and in the
  sources: "comes without phone support", "isn't part of the Starter plan",
  "No car allowance", "none", "n/a" or "excluded" in a list or table. Right
  ones are flagged less often and wrong ones pass less often.
- **A wrong day, name, place or "with" for "without" in a short plain sentence
  is unsupported** when a source sentence says the same with another one:
  "Lessons run on Fridays" when it is Tuesdays.
- **Tables:** an amount from another column is caught when the columns have
  different units or one column's name is part of another's ("Sound level",
  "Night sound level"). Rows named after a percentage, cells with `\|` and
  table rows that arrive as separate sources are read correctly.
- **Two names wrongly said to share an amount** ("A and B both cost 12 euros"),
  and swapped prices in a one-line list ("Per day: 6 euros, Monthly: 25
  euros"), are unsupported.
- **Tables from CSV, HTML, Word and PDF files keep their rows and column
  names.** They are loaded as Markdown tables, so `checkAnswer` can tell which
  row and column an amount is from: with a weekday price of 15 euros and a
  weekend price of 19, "The weekend price of a student ticket is 15 euros" no
  longer passes. The MCP server reads these files the same way. **Behaviour
  change:** the chunks of these files have other text than before, so search
  scores and verdicts can change.
  - CSV: still one chunk per row, now with the column names. Columns keep the
    file's order, also when their names are numbers such as years, and two
    columns with one name are both kept. Files separated by semicolons or
    tabs are read too.
  - HTML and Word: merged cells, several header rows and HTML captions are
    read. A table that only lays out a page, or holds only sentences, is still
    read as text.
  - PDF: a PDF has no real tables, so they are found by how the text lines up.
    Tables with a clear header row and clear columns are read, also with cells
    on several lines and when they go on over the page.

### Known gaps

- **A wrong "the documents don't say" about an ordinary paragraph is the
  weakest spot** with `allowAbstention`: 70 of 160 in the hidden test still
  pass (71 on 4.7.1). Six that 4.7.1 caught now pass, and seven others are
  newly caught.
- **`checkAnswer` is slower again:** about 20% on average, more for long prose.
- **Some PDF tables are still read as plain text**, and swapped amounts from
  them can pass as before: tables with merged header cells, with cells centred
  in height next to cells of several lines, with rotated text, or with fewer
  than three rows. Scanned tables need OCR first.

## [4.7.1] - 2026-12-31

A patch release. No API is removed and no config needs to change.

- **`checkAnswer` can give another verdict than 4.7.0, in both directions.** If
  a build or an alert depends on it, on faithfulness or on citation scores,
  compare them first.
- **How often it is still wrong**, 4.7.0 → 4.7.1, with `allowAbstention`, on
  2,720 new answers that no earlier build was scored on: wrong answers that
  pass 44.8% → 22.8% (333 of 1,462), right answers flagged 38.2% → 6.8% (86 of
  1,258). On the full held-out set: 45.6% → 13.2% (568 of 4,288) and 30.9% →
  6.4% (219 of 3,397); without `allowAbstention`, 34.8% → 6.4% and 24.9% →
  6.6%. The set is written to be hard, so your rates will differ.

### Added

- **Error rates for `checkAnswer`, published with each release.** The
  [Benchmarks page](https://devilsdev.github.io/rag-pipeline-utils/docs/Benchmarks)
  shows how often it passes a wrong amount or a wrong "not covered" answer, and
  how often it flags a right one, for sentences, lists, headings and tables.
  Part of the test set is held out from whoever changes the check. The release
  gate fails when any of these counts goes up. The idea of two policies with
  the same amounts in reverse order is
  [KolmoPDF](https://bsky.app/profile/kolmopdf.bsky.social)'s.

### Fixed

- **An amount is tied to its policy and coverage.** `checkAnswer` now reads
  the sources and the answer into statements, each with what it is about,
  also when a heading, a table's row or column, or an earlier part of the
  sentence names it. With "The Standard policy covers theft up to 500 euros
  and water damage up to 900 euros", or the same limits under a "Standard
  policy" heading or in a table, "The Standard policy covers water damage up
  to 500 euros" is no longer grounded. **Behaviour change:** such an answer
  can go from grounded to not grounded, also in `CitationTracker`,
  `pipeline.run()` citations and the faithfulness score. Suggested by
  [KolmoPDF](https://bsky.app/profile/kolmopdf.bsky.social).
- **Correct answers from tables are grounded.** One "Not covered" cell made
  every positive answer from that table fail. An answer that combines amounts
  from two sources, such as the same coverage under two policies, is also
  grounded now, and cites both.
- **A wrong "not covered" no longer passes.** "The Premium policy doesn't
  cover theft" and, with `allowAbstention`, "The rules don't mention fire
  drills" are unsupported when the sources do. `abstention.contradicted`
  lists the sentences that say the sources lack something they have.
  Sentences on who, why, where or how, and those that point back ("how this
  applies to…"), are still taken at their word when that can't be told from
  the words.
- **Amounts in more units are tied to what they belong to:** mg, ml, mm, km/h,
  g/L, l/min, °C, kW, V, dB, yen and others, clock times, days of the year,
  "twice a day" and plain numbers. A year ("in 2024"), a code ("HX-200"), a
  letter ("Band A") or a number ("Tier 2") is part of what the amount belongs
  to, and "Nova 8 Max" is another product than "Nova 8", as "Business Basic
  Plus" is than "Business Basic".
- **More layouts are read:** questions with their answers, one bold label per
  line, tables with a caption above or below, "respectively", lists in
  brackets, and sources passed as JSON or HTML text.
- **Correct "the documents don't say" answers are grounded** with
  `allowAbstention` in many more wordings: "The rules never mention…", "I
  wasn't able to find anything on…", "… is outside the scope of the handbook",
  "It isn't stated whether…". A claim about something else, such as "There is
  no information desk" or "The menu leaves out pork", no longer counts as one.
- **A wrong amount beside "the documents don't say" is flagged** in more
  cases: "They only cover grants, such as 80 euros for clothing for foster
  carers" when 80 euros is for single parents, also in the same sentence as
  the abstention, and when the names are in headings.
- **Table columns named after a time are read.** In a price table with the
  columns "Day" and "Week", "30 euros a week" is unsupported when 30 euros is
  the price for a day.
- **"The most expensive" and "the cheapest" are checked** against the other
  amounts of the same table column, list or sentence.
- **One dose is told from the day's total.** With "5 mg twice a day" in the
  source, "10 mg a day in total" is grounded and "5 mg a day" isn't.
- **Something the sources rule out can't be granted.** "Electricity is
  included in the rent" is unsupported when a source says it isn't.
- **The MCP server keeps headings.** Passages from Markdown and Word files
  now follow the sections, each starting with the headings above it, as with
  `loadDocuments`. `check_answer` flags an amount from another section, which
  it passed before. Restart the server to rebuild its index.

### Known gaps

- **A false "the documents don't say" is the most common miss** with
  `allowAbstention`: 293 of 822 in the held-out set still pass. A wrong "not
  covered" passes in 71 of 410, and 29 of 102 correct ones are flagged.
- **`checkAnswer` is slower:** about 20 ms per answer instead of 6 ms in our
  benchmark, and about 2 seconds for a source of 20,000 lines.
- **Swapped amounts from tables in CSV, Word, PDF and HTML files can still
  pass**, as in 4.7.0. Loading such a file drops the CSV column names and the
  table's rows and columns, so the check can't see what an amount belongs to.
  Tables in Markdown files are read correctly.
- A wrong amount can still pass when it depends on several sentences or a sum,
  or when the sources name the thing in other words.
- So can an answer that wrongly says two names share one amount, and a wrong
  price from labels in one line ("Student. Per day: 6 euros, Monthly: 25
  euros").
- After a sentence that names another thing at its end ("The mill is owned by
  the Holm Trust. It has a height of 12 metres."), the check can't tell which
  of the two an amount belongs to, so a wrong one can pass.
- **Plain sentences are the weakest spot.** A wrong name, day or small count
  in an otherwise correct sentence can pass: "Lessons run on Thursdays" when it
  is Tuesdays, "Dr Osei leads the lung unit" when someone else does, "Changing
  the budget takes five votes" when it takes seven. The optional judge
  doesn't catch these, because it only sees sentences that failed the check.

## [4.7.0] - 2026-12-31

A minor release. No API is removed and no config needs to change. Two results
can differ from 4.6.1:

- **An answer that swaps amounts can now fail** where it passed.
- **With `allowAbstention`, more answers that say the sources don't cover
  something now pass,** including wrong ones: see the known gaps.

### Added

- **A scan hidden by its header is reported.** A scanned page with 50 or more
  characters of text, such as a long header and footer that a scanner or an
  archive stamped on it, was indexed as a normal page, and nothing said that
  its content was missing. `ingest` now lists a page when images cover a third
  of it or more and fewer than 50 characters are between its header and
  footer (the top and bottom 15%). `loadDocuments` gives a
  `RAG_PAGES_LIKELY_SCAN` warning. The page's text is still indexed, so no
  index changes. A cover or a photo page can be listed too: if nothing is
  missing from it, add it to `keepPages` and it is no longer reported.
  Suggested by [KolmoPDF](https://bsky.app/profile/kolmopdf.bsky.social).

### Changed

- **A page with only a page number no longer gets OCR advice.** A page under
  the character floor with nothing else on it (no image or drawing) is still
  left out, but `ingest` and the `RAG_PAGES_LOW_TEXT` warning say that OCR
  won't find more there.

### Fixed

- **Swapped amounts no longer pass `checkAnswer`.** With "140 euros per night
  in Germany and 190 euros per night in Switzerland" in the source, "Hotels in
  Switzerland are limited to 140 euros per night" was grounded, because one
  source sentence held every word and the number. Each amount in a source
  sentence is now compared with the words that belong to it. The check
  decides nothing when it can't tell which words those are. This also
  applies in `CitationTracker`, `pipeline.run()` citations and the
  faithfulness score. **Behaviour change:** such an answer can go from
  grounded to not grounded.
- **More correct "not covered" answers are grounded** with `allowAbstention`:
  "The staff rules don't mention…", "The policy has nothing on…", "There is
  nothing about…", "I found nothing on…" and "A canteen isn't covered."
  The last kind doesn't name the sources, so it counts only when they don't
  have what it names: "Dental treatment isn't covered" is still checked as a
  claim against an insurance policy that covers it. A wrong number in the
  same sentence is flagged, also after "and", a colon or a bracket.

### Known gaps

- A wrong number can still pass when the answer and the source differ by a
  number or a small word ("one dog", "over 55"), when the source puts the
  subject in another sentence, or when an answer is worded very differently.
- **A wrong "not covered" answer passes with `allowAbstention`.** "The rules
  don't mention fire drills" is grounded even when they do. This was so
  before, but 4.7.0 recognises more wordings, so more of them pass. Pass
  `question` and check for `abstention.verdict` `"unneeded_abstention"`. It
  compares words, so it can also mark a correct abstention.
- Some correct answers are still flagged: rarer "not covered" wordings ("The
  school rules make no reference to phones."), and some sentences that
  combine facts from two sources.
- A hidden scan is not reported when its image covers under a third of the
  page.

## [4.6.1] - 2026-12-31

Fixes the two serious problems found while testing 4.6.0: a wrong policy
number that `checkAnswer` passed, and a failed `DAG.resume()` that looked like
a success. No API is removed and no config needs to change, but two results
can differ from 4.6.0:

- **An answer that passed on 4.6.0 can now fail,** when it gives a rule the
  number of another rule. If a build or an alert depends on `checkAnswer`,
  faithfulness or citation scores, compare them before you upgrade.
- **`DAG.resume()` can now reject** where it used to resolve, so handle the
  error as for `execute()`. It also uses the options of the original run,
  such as `timeout`, unless you pass others.

### Fixed

- **A wrong policy number next to an abstention no longer passes
  `checkAnswer`.** "The handbook doesn't mention pets. It only covers remote
  work (working from home for up to ten days per year) and travel." was
  grounded when ten days is the limit for working from another country. Each
  statement in a sentence is now compared with the sources on its own, in
  brackets, lists and clauses too. It fails when a source sentence gives
  another amount for the same subject, and the sentence that has the claim's
  amount is about less of that subject. This applies in `checkAnswer`,
  `CitationTracker`, `pipeline.run()` citations and the faithfulness score,
  with or without an abstention. **Behaviour change:** such an answer can go
  from grounded to not grounded.
- **A number in the same sentence as an abstention is checked.** "The
  handbook doesn't mention pets, only remote work (up to ninety days per
  year)" passed with `allowAbstention` whatever the number was. The part that
  says what the sources hold is now checked; numbers in the part that
  abstains still make no claim.
- **`DAG.resume()` rejects when a node fails.** A failure during a resume was
  only logged: the nodes after it ran with `undefined` as their input, and
  `resume()` resolved as if the run had succeeded. It now treats a failure as
  `execute()` does, so the nodes after it don't run and the call rejects.
  Optional nodes can still fail without stopping the run.
- **A resume updates its checkpoint,** also when it fails, so resuming again
  doesn't repeat the steps that finished in the last resume.
- **A resume uses the options of the original run,** such as `timeout`,
  `concurrency` and `retryFailedNodes`, and each node's own `timeout`. Pass
  `resume(checkpoint, options)` to replace some of them.
- **Resuming a checkpoint that was never saved** rejects with "No checkpoint
  to resume" and what to do, not a `TypeError` about `null`.

### Known gaps

- **A DAG with several final nodes:** when only one of them fails, the failure
  is logged and neither `execute()` nor `resume()` throws. With checkpoints
  on, `loadCheckpoint(id).errors` has it.
- **A wrong number can still pass** when one source sentence gives the amounts
  for two things ("140 euros per night in Germany and 190 euros per night in
  Switzerland") and the answer swaps them, or when an answer is worded very
  differently from its source.

### Documentation

- The 4.5.0 entry said a scope sentence can't borrow a number from a
  neighbouring rule. That was wrong for `checkAnswer`, and is corrected.
- The API Reference shows how to save and resume a DAG checkpoint, and what
  `execute()` and `resume()` return. The `DAG` class page redirects to
  `DAGEngine`, where it is documented.

## [4.6.0] - 2026-12-30

A minor release with one behaviour change to know about: `DAG.resume()` skips
nodes that already have a result. No config needs to change. `ingest` and
`loadDocuments` index the same pages as 4.5.0; what changes is what they say
about kept and blank pages.

### Added

- **A chunk from a page kept by `keepPages` says so.** Its metadata has
  `kept: true` next to its original `page`, so a reviewer can tell it from a
  page that passed the length check. Give a reason in place of the page
  number, `"docs/handbook.pdf": [{ "page": 2, "reason": "Section divider" }]`,
  and the chunk carries it as `keptReason`; `ingest` prints it too. Plain
  page numbers work as before. Ingest a file again to mark chunks that are
  already in the index.

### Changed

- **A blank PDF page no longer gets OCR advice.** A page with no text was
  always reported as a likely scan. `ingest` now looks at what else is on it:
  a page with no text, image or drawing is `blank` in the per-page lines and
  the file's count, and is listed apart from the pages that need OCR.
  `loadDocuments` leaves it out of the `RAG_PAGES_WITHOUT_TEXT` warning,
  unless every page of the file is blank. A page that is white but not empty
  (a scan of an empty sheet, a white background) still counts as a scan. Only
  pages without text are checked, at about 2 ms each.

### Fixed

- **`DAG.resume()` no longer runs finished nodes again.** Resuming from
  `loadCheckpoint()` ignored the saved results and ran every node. It now runs
  only the nodes without a saved result, and gives source nodes the original
  seed. A run with `enableCheckpoints` and a `checkpointId` also saves its
  checkpoint when it fails or times out; before, most failed runs saved none.
  **Behaviour change:** data you build yourself with `results` but no
  `completed` list used to run every node, and now skips the nodes that have
  a result. Pass `completed: []` to run them all.
- The PDF loader closes PDF.js's document after each file again. unpdf 2.2.3
  no longer has the call it used, so the document was left open.

## [4.5.0] - 2026-12-30

A minor release with one new option and one behaviour change to know about:
the answer checks fail a claim whose number belongs to something else in the
sources, so an answer that was grounded on 4.4 can now be flagged. No code
needs to change.

### Added

- **Keep a short PDF page in the index with `ingest.keepPages`.** The
  50-character floor flags a scan that gives only its page number, and also a
  page that is short but complete. Until now the only way to index the second
  was to lower the floor for the whole run. List the page in `.ragrc.json`,
  by file and original page number, and every later `ingest` keeps it, while
  the other short pages stay flagged:
  `"ingest": { "keepPages": { "docs/handbook.pdf": [2] } }`. `loadDocuments`
  takes the same `keepPages`. `ingest` and `--dry-run` say which pages were
  kept, and report a listed page that the file no longer has (the library
  gives a `RAG_KEEP_PAGES_MISSING` warning). A page with no text can't be
  kept. Nothing changes unless `keepPages` is set, except that the low-text
  report now ends with a line that points to it.

### Changed

- **A claim that takes its number from something else in the sources is
  unsupported.** "Meals are reimbursed up to 250 euros per day" passed when
  the sources give 60 euros for meals and 250 euros for a hotel, because one
  source held both the words and the number. Now, when a source sentence
  covers everything the claim is about and gives a different amount in the
  same unit (or the same number in another unit: 300 euros, not 300 days),
  and no such sentence gives the claim's amount, the claim fails as a number
  mismatch. This applies in `checkAnswer`, `CitationTracker`,
  `pipeline.run()` citations and the faithfulness score. The check decides
  nothing when no single source sentence covers the claim's subject, so it
  can miss a borrowed number. **Behaviour change:** such an answer can go
  from grounded to not grounded.

### Fixed

- **`ingest` no longer says "no text on any page" when only some pages are
  empty.** With 4.4.0's page floor, a PDF whose other pages were all left out
  as low-text got that line. It now names the empty pages, and says "any
  page" only when every page is empty.
- **A scope sentence can't borrow a number from a neighbouring rule.** Next
  to an abstention, "working from home for up to ten days per year" counted
  as part of it when ten days is the limit for working from another country.
  **Correction:** this was only partly fixed. The sentence stopped counting
  as part of the abstention, but the claim check could then support it, so
  `checkAnswer` still returned `grounded: true` for this clause with some
  sources, in 4.5.0 and 4.6.0. Fixed in 4.6.1.
- **A number word is checked when its source has no such quantity.** "Ten
  days" passed against a source with no durations at all, where "10 days"
  failed. Both fail now.
- **`"minPageChars": null` in `.ragrc.json` uses the default floor,** and the
  report says 50 instead of "null".
- **A bad `--min-page-chars` or `--port` value is reported with the option's
  name,** and only digits are accepted (`1e2` was read as 100).
- `ingest` shows ⚠️ instead of ✅ when it indexed 0 chunks.
- The Usage page's `minPageChars` example shows its import, so it runs as
  printed.

## [4.4.0] - 2026-12-30

A minor release with one behaviour change to know about: PDF pages with
under 50 characters of text are left out of the index by default. No code
needs to change, and `minPageChars: 0` keeps the 4.3 behaviour.

### Changed

- **PDF pages with too little text are left out of the index** (#308).
  Since 4.3.3, `ingest` reported PDF pages that gave no text at all. A
  scanned page that carries a folio, a stamp or a header line gives a few
  characters, passed that check and went into the index as a chunk that
  holds little more than a page number. Now each page's character count is
  kept, and a page under a floor of 50 characters is flagged low-text, left
  out of the index and reported with the same advice as an empty page: run
  OCR on the file (for example with OCRmyPDF), then ingest it again. Set the
  floor with `--min-page-chars <n>`, `ingest.minPageChars` in
  `.ragrc.json`, or `minPageChars` in `loadDocuments`; `0` keeps the 4.3
  behaviour. The library gives one `RAG_PAGES_LOW_TEXT` warning per file,
  with each page's count. The idea and the threshold come from Kamal
  Mosadegh's [pdf-slice](https://github.com/kamalmosadegh/pdf-slice).
  **Behaviour change:** pages that were indexed as a short chunk (under 50
  characters) are now left out, so an index rebuilt after upgrading can have
  fewer chunks, and the chunk numbers in the ids of a PDF after such a page
  move down. `@devilsdev/rag-mcp-server` reads PDFs itself and still indexes
  short pages.
- **`ingest --dry-run` accounts for every PDF page.** It prints one line per
  page with its character count and what became of it (indexed, no text,
  low text or past the character limit), so that pages = pages indexed +
  pages flagged. `ingest --verbose` prints the same lines.

### Fixed

- **PDF pages past the 1,000,000-character limit are reported.** A file
  keeps at most 1,000,000 characters of text, and the pages after that point
  were dropped without a message. They are now flagged `truncated`, the dry
  run's file line says the file hit the limit, `ingest` ends with a line for
  the file, and the library gives a `RAG_PAGES_TRUNCATED` warning.

- **A scope sentence's numbers are checked with what they belong to, and
  number words count.** Since 4.3.4 a sentence next to an abstention that
  says what the sources cover could give numbers, and counted as part of
  the abstention when each number appeared anywhere in the sources. So
  "They only cover remote work (a one-time home office allowance of up to
  180 euros, …)" passed because 180 euros is the hotel rate, and number
  words were not read at all: "paid vacation of fifty days per year"
  passed with fifty in no source, and "2 days per week" failed against a
  source that says "two days". Now each number, in digits or in words, must
  be stated, with its unit, in the source sentence about the same thing as
  the clause that gives it. A number on another policy or in no source
  makes the sentence a claim, checked as usual. This applies in
  `checkAnswer`, `CitationTracker`, `pipeline.run()` citations and the
  `abstention` eval score. A scope sentence with a number word ("They cover
  two topics…") that counted before may now be checked as a claim. Thanks
  to KolmoPDF for the regression idea: assert the amount and its policy
  together.

## [4.3.4] - 2026-12-12

A patch release with no API changes. It fixes what the 4.3.3 verification
found.

### Fixed

- **A scope sentence may give numbers the sources hold.** With
  `allowAbstention`, a sentence next to an abstention that says what the
  sources cover counted as part of the abstention only without numbers. So
  Claude's correct answer to an out-of-scope question, "They only cover
  remote work (a one-time home office allowance of up to 300 euros, …) and
  paid vacation.", scored `hallucinationRate` 1 in `rag-pipeline query`.
  Such a sentence now counts when every number in it is in the sources, in
  `checkAnswer`, `CitationTracker`, `pipeline.run()` citations and the
  `abstention` eval score. A number the sources don't hold ("up to 500
  euros") is still a claim.

### Documentation

- The README's `toolResults` example imports `checkAnswer` and logs its
  result, so it runs as printed. The README examples test now runs it.
- The 4.3.3 entry below no longer names `readDocuments`, which is internal.
  The Usage page says `RAG_PAGES_WITHOUT_TEXT` is a Node process warning
  and shows how to catch it with `process.on("warning")`.
- The Evaluation page describes scope sentences next to an abstention.

## [4.3.3] - 2026-12-12

A patch release with no breaking API changes. It answers feedback from
users of 4.3.2: ingestion now says which file and page failed and which PDF
pages gave no text, and abstention checks catch near misses. Two scores can
change: `checkAbstention` on "When did…" questions, and the `abstention`
eval metric for an answer that abstains and then claims something.

### Fixed

- **Ingestion names the file it failed on.** A file that can't be read
  stopped `ingest` with the parser's message only ("Invalid PDF
  structure."). It now says `Could not read docs/handbook.pdf: Invalid PDF
structure.`, with the page when one PDF page fails (`…, page 3: …`). The
  error keeps its `code`, sets `file` and `page`, and has the original error
  as `cause`. pdf.js's "Indexing all PDF objects" notice is no longer
  printed. As before, nothing is stored when a file fails.
- **PDF pages with no text are reported.** Scanned pages without a text
  layer were dropped silently, so a scanned PDF looked ingested. `ingest`
  and `ingest --dry-run` now end with one line per such file
  (`docs/scan.pdf: no text on pages 2-3`, or `no text on any page`).
  `loadDocuments` emits one `RAG_PAGES_WITHOUT_TEXT` Node process warning
  per file (corrected in 4.3.4: an earlier version of this entry named the
  internal `readDocuments`, which the package doesn't export).
- **Near-miss abstentions.** A question that asks when something happened
  ("When did…", "What year…", "Since when…") counts as covered only when
  the sources hold a date, a year or a month. For a policy that never says
  when it took effect, "The documents don't say when" is now a
  `correct_abstention`, not `unneeded_abstention`, and an answer built from
  nearby facts is `should_abstain`. `checkAbstention` sets `missing: "date"`
  then.
- **An expected abstention must abstain only.** In `evaluate` and
  `rag-pipeline eval`, an `expectAbstain: true` case scored 1 when the
  answer abstained and then claimed something anyway. It now scores 0, and
  the case lists those sentences in `claimsBesideAbstention`. Scope
  sentences and referrals ("Please check with HR.") don't count.
- **Team and department referrals count as framing.** With `allowFraming`,
  "Ask the legal team." and "Check with the HR department." now make no
  claim, like "Check with legal." A referral that says what the department
  does ("Check with facilities, who handle pet requests.") is still a claim.

### Documentation

- The README says PDF and Word files need `npm install unpdf mammoth`, and
  that scanned PDFs need OCR first: the library doesn't run OCR.
- The Evaluation page says framing doesn't judge whether a referral points
  to the right people, and suggests near-miss questions for `expectAbstain`.

## [4.3.2] - 2026-12-08

A patch release with no API changes. A recheck of 4.3.1 found that
whether a referral after an abstention counted as framing depended on its
exact wording. 4.3.2 accepts the wordings Claude used.

### Fixed

- **More referrals count as framing.** With `allowFraming`, a bare
  imperative referral ("Check with HR.", "For those cases, check with
  IT.") and a referral that ends with a clause saying the sources lack it
  ("…or look for a separate pet policy that isn't included here") now make
  no claim, like "Please check with HR." already did. Three of Claude's
  live answers to an out-of-scope question in the 4.3.1 recheck go from
  `hallucinationRate` 1 to 0. A referral followed by anything else ("Check
  with your manager before working abroad.") is still checked as a claim.

### Documentation

- The site's Introduction gives the referral example as "Please check with
  HR.", as the README does.
- The site's Starter templates page gives the Node.js versions the starters
  need: 22 or later, and 22.22 or later (or 24.11 or later) for `mastra`, as
  the `create-rag-pipeline` README does.

## [4.3.1] - 2026-12-08

A patch release with no API changes. It fixes what was left after
rechecking the 4.2.1 new-user test run against 4.3.0. Re-ingest HTML
files with headings to get the new section chunks.

### Fixed

- **A correct abstention with a scope sentence or a longer referral is
  grounded.** With `allowAbstention`, "They cover only remote work and paid
  leave." next to "The documents don't say…" counts as part of the
  abstention (on its own, or with a number, it doesn't). With `allowFraming`,
  "I'd suggest checking with your manager or HR, or looking for a separate
  office policy that covers pets." counts as a referral. Claude's live
  answer to an out-of-scope question in the recheck goes from
  `hallucinationRate` 1 to 0 in `rag-pipeline query`.
- **`init` after a one-off `npx -p`.** In a folder without the package,
  `init` now prints `Next: npx -p @devilsdev/rag-pipeline-utils
rag-pipeline ingest …` instead of `npx rag-pipeline ingest`, which is an
  npm 404 there.
- **HTML pages with headings are chunked by section,** like Markdown and
  Word: one chunk per section, starting with its headings, without the
  page's scripts and styles. Re-ingest HTML files to get the new chunks.
  Pages without headings are unchanged.
- **`serve` reports the reranker.** With a reranker stage in `.ragrc.json`,
  `POST /query` returns `rerank`, as `query --json` does.
- **Mastra starter engines.** `^22.22.0 || >=24.11.0`, the range its
  dependencies (`posthog-node`) need, so Node 22.18 to 22.21 no longer
  gets an `EBADENGINE` warning the starter didn't mention.

### Documentation

- The README shows a `toolResults` example. The home page gives
  `rag-eval`'s size as about 4 MB, as the README does. The Integrations page
  gives the paraphrase model as about 96 MB. The Evaluation page says
  `check.paraphrase.pairs` is a count.

## [4.3.0] - 2026-12-08

A minor release with no breaking API changes. It fixes what a new-user
test run of 4.2.1 found: every documented step was followed on a clean
machine, learning only from the README and the docs site. Two behaviour
changes are worth knowing: `rag-pipeline eval` now fails when no
`sourceId` matches the index, and Word files with headings are chunked by
section (re-ingest them).

### Added

- **`loadDocuments(path, { baseDir })`.** Reads a file or a folder with the
  loaders `rag-pipeline ingest` uses (Markdown, text, CSV, and HTML, PDF and
  Word with their optional peers) and returns one document per chunk, ready
  for `store()`, with the CLI's ids (`docs/vacation.md#0`) and
  `metadata.source`, `chunk` and `page`, so eval `sourceIds` match them.
  Full package only.
- **`LocalEmbedder` in `@devilsdev/rag-core`.** `rag-core` alone now runs
  the README's pipeline. `rag-connectors` still exports it: the same class.
- **`allowAbstention` wherever grounding is reported.** `CitationTracker`
  (in `pipeline.run()` as `citationOptions: { allowAbstention: true }`),
  `groundingMiddleware` and `createMastraScorer` take the option
  `checkAnswer` already had: a sentence that says the sources don't hold the answer makes no claim, so it isn't
  counted against the answer. `CitationTracker` classifies it as
  `abstention`. Off by default, as before.
- **`allowFraming` for sentences that make no claim.** `checkAnswer`,
  `CitationTracker` (`citationOptions`), `toBeGroundedIn`,
  `groundingMiddleware` and `createMastraScorer` take `allowFraming: true`
  to leave out lead-ins ("A few related points:"), bare verdicts ("Yes,
  with some conditions.") and referrals ("I'd suggest checking with your
  manager or HR."). `CitationTracker` classifies them as `framing`. A
  sentence with a number never counts. Off by default.
- **`validateInput` in `@devilsdev/rag-guardrails`.** The Security Guide's
  input-validation example now imports from `rag-guardrails`.

### Fixed

- **The starters report correct answers as grounded.** The Next.js, Mastra
  and Workers starters turn on `allowAbstention` and `allowFraming`, so
  Claude's usual "The documents don't say how this applies to part-time
  employees." no longer drops a correct answer to groundedness 0.67, as
  their READMEs show.
- **`rag-pipeline query` doesn't count a correct "I don't know".** Its
  citations (`--json`, `--explain`, `serve`) use `allowAbstention` and
  `allowFraming`, so an answer that says the documents don't cover the
  question no longer has `hallucinationRate: 1`, and a correct answer that
  opens "Yes, with some conditions." and ends "check with IT" scores 1, not
  0.43. "They cover X, but nothing on pets" now counts as abstaining.
- **`toCite` accepts a file path.** `toCite("docs/vacation.md")` matches the
  chunk `docs/vacation.md#0` through its `metadata.source`, as `eval` does.
  `toBeGroundedIn` takes `allowAbstention` and `allowFraming`.
- **Word files with headings are chunked by section.** A `.docx` whose
  paragraphs use Word's Heading styles is now chunked like Markdown: one
  section per chunk, starting with its headings. Before, the whole file
  was one run of text with the headings run into the sentences. Re-ingest
  Word files to get the new chunks. Files without headings are unchanged.
- **`query` names a configured reranker.** With a `cross-encoder` (or any
  other) reranker stage in `.ragrc.json`, the output says `Reranked by:`
  and `--json` has `rerank`, as with `--rerank`.
- **Starters.** The Workers starter returns each passage's text in
  `sources`, so a run without a key shows what matched. The Mastra
  starter's `engines` asks for Node 22.18 or later, as Mastra's own
  dependencies do, instead of a wall of `EBADENGINE` warnings on 22.14.
  The `create-rag-pipeline` README gives each template's run command.
- **Clearer messages.** A sentence stopped by the number, negation or
  condition check now says "no model (judge or paraphrase check) is asked"
  instead of naming a judge that may not be configured. The `init` wizard
  says to set an llm's key "before query", not "before ingest/query",
  since `ingest` doesn't use the llm. `rag-mcp-server --paraphrase` without
  `@huggingface/transformers` also gives the `npx -p` command, since a
  server started with `npx` has no project to install into.
- **`eval` no longer passes while measuring nothing.** Each `sourceId` is
  checked against the index. One that matches no document gets a warning
  naming its cases and the likely id (`did you mean "docs/vacation.md"?`),
  and a run where none match fails, instead of reporting source recall
  0.000 and "Evaluation passed". With a retriever that can't list its
  documents, source ids no case retrieved are warned about. The warnings
  are in the console, `--json` (`warnings`), `--report` and `--output`
  (`sourceIdCheck`).
- **`eval` says when `expectAbstain` cases go unscored.** Without an `llm`
  stage there is no answer to check, and the run now prints a warning
  naming those cases.
- **`init` prints the next command the way you ran it.** Run through
  `npx`, it now says `Next: npx rag-pipeline ingest ...`; a bare
  `rag-pipeline` after a per-project install is "command not found".

### Documentation

- **Snippets type-check under `tsc --strict`.** The README, home page,
  Introduction, Testing and LlamaIndex migration snippets read
  `result.results?.[0]?.id`, since `results` is optional on
  `PipelineRunResult`. `npm run docs:validate` now flags
  `result.results[0]` in a `console.log`.
- **Reference fixes.** The API Reference's run result is
  `PipelineRunResult`, with `results` and `answer` optional, as the types
  say. The README shows a `toolResults` example. `createStreamGuard` and
  `repairAnswer` document `toolResults`. The Evaluation page explains how
  the other retrieved sources can move a sentence across the threshold.
  `/docs/` now redirects to the Introduction.
- **CLI page.** One list of the formats `ingest` reads and the peers each
  needs; `--top-k` is a maximum, and `bm25` and `hybrid` may return fewer;
  the CI example shows the retrieval-only command first, since
  `--min faithfulness` needs an `llm` stage.
- **Model cache and size.** The Evaluation page says where transformers.js
  caches models (inside `node_modules`, one copy per project) and how to
  share or cache them with `cacheDir`; the paraphrase model is "about 96
  MB" everywhere (87 MB of weights plus the tokenizer). The
  `chunkMarkdown` reference shows how to map chunks to documents.
- **Install sizes.** The full package is about 14 MB installed, not 34 MB
  (that was the MCP server's figure). Every size in the README, Packages
  and Comparison pages is now a clean `npm install` without optional
  peers, measured by the new `scripts/measure-install-size.js`.
- **CLI quick start uses `npx`.** The CLI page and Introduction install
  per project and run `npx rag-pipeline ...`, give
  `npx -p @devilsdev/rag-pipeline-utils rag-pipeline ...` for a one-off
  run, and explain why bare `npx rag-pipeline` outside a project is an npm 404.

## [4.2.1] - 2026-12-07

A patch release with no code changes: the npm page now lists every 4.2
feature and carries keywords for the new ones, so the package shows up in
searches like `ionic-rag`, `reranker` and `hybrid-search`.

### Changed

- **npm keywords.** Added ionic, ionic-rag, capacitor, on-device, local-llm,
  offline, reranker, cross-encoder, bm25, hybrid-search, ai-agents and
  tool-calling.
- **README.** "New in 4.2" and "Why people reach for it" now cover answer
  repair, agent tool-result checks, the local reranker and embeddings, PDF
  and Word loaders, the MCP server's `repair_answer` tool and the on-device
  Ionic example.

## [4.2.0] - 2026-12-07

A minor release with no breaking changes, about trusting answers and running
locally: unsupported sentences are dropped or rewritten (`repairAnswer`, a
streaming guard and `groundingMiddleware({ repair })`), paraphrases and
reranking run on your machine with no API key, agents' answers are checked
against what their tools returned, and the CLI and MCP server search by
keyword or both. The MCP server moves to the 2026-07-28 MCP specification,
and an Ionic example runs retrieval, generation and the check on the phone.
The condition check now reads nested restrictions, so an answer that drops
one ("unless damaged") fails where it passed before. The scoped packages,
`@devilsdev/rag-mcp-server` and `create-rag-pipeline` are released at 4.2.0
too.

### Added

- **Example: fully local, checked RAG in an Ionic app**
  (`examples/ionic-local-rag`). Retrieval (`chunkMarkdown`, `BM25Search`,
  `packContext`), generation with the phone's own model through Ionic's
  `@capacitor/local-llm` (Apple Intelligence on iOS 26+, Gemini Nano on
  Android) and `checkAnswer` all run on the device, from the `/edge` build
  in the app's web view. Each answer is shown sentence by sentence, with
  what the passages don't support underlined. In a browser, or on a phone
  without the model, it checks an answer you type.
- **`repairAnswer()`: drop or rewrite what the sources don't support.**
  It checks an answer with `checkAnswer` and removes every unsupported
  sentence, keeping paragraph breaks and list items, then checks the
  result again (`before` and `after`). Sentences that abstain are kept,
  and an answer with nothing left becomes a fallback abstention ("The
  sources don't contain an answer to this."). With `mode: "rewrite"` and
  an `llm`, unsupported sentences are restated from the sources in one
  call; a rewrite is kept only when it passes the check, and an LLM error
  or unusable reply drops the sentence. Every other option (`judge`,
  `conditionCheck`, ...) goes to `checkAnswer`, and `check` swaps in a
  check of your own.
- **`createStreamGuard()`: check a streamed answer sentence by sentence.**
  Each sentence is held back until the next one starts, checked with what
  was already sent, and passed on only when the sources support it (or
  rewritten, in `mode: "rewrite"`). It works with any stream of text
  chunks.
- **`groundingMiddleware({ repair })` for the AI SDK.** `repair: true`
  drops unsupported sentences from `generateText` answers and holds each
  `streamText` sentence until it passes; `repair: "rewrite"` restates them
  with the judge model or `repair.llm`. The report keeps describing what
  the model wrote, and its new `repair` entry lists what was removed or
  rewritten and whether the delivered answer is grounded.
- **Keyword and hybrid search in `rag-pipeline query`.** `--mode bm25`
  ranks the indexed chunks by keyword, with no embedder call, and
  `--mode hybrid` fuses the vector and BM25 rankings with weighted
  reciprocal rank fusion; `--vector-weight` and `--bm25-weight` (default
  1 each) set how much each counts. `--mode vector`, the default, is the
  search `query` ran before. Both new modes need a retriever that can list
  its chunks (`file-store`, `pgvector`, `qdrant`, `pinecone`). `--json`
  adds a `search` key. See
  [Search modes](https://devilsdev.github.io/rag-pipeline-utils/docs/CLI#search-modes).
- **Local reranking, no API key.** `CrossEncoderReranker` reranks
  retrieved passages with a cross-encoder run on your machine through
  transformers.js (`Xenova/ms-marco-MiniLM-L-6-v2` by default, about
  23 MB, downloaded once), so no text leaves the process. It implements
  the reranker contract, so it works in `createRagPipeline`,
  `CascadeReranker` and anywhere else a reranker goes; each result gets a
  `relevanceScore` from 0 to 1, and `minScore` drops weak passages. Any
  cross-encoder with ONNX weights can be named with `model`.
  `@huggingface/transformers` is the same optional peer as
  `TransformersEmbedder`, and the class is also in
  `@devilsdev/rag-connectors`. In `.ragrc.json` the reranker is
  `cross-encoder`, and `rag-pipeline query --rerank [model]` reranks any
  search mode from `--rerank-candidates` passages (default 30) down to
  `--top-k`. On BEIR SciFact, reranking BM25's top 30 with the default
  model moves nDCG@10 from 0.665 to 0.686 and MRR@10 from 0.633 to 0.659,
  at about 0.9 s per query on 4 CPU cores; BM25 is already strong on
  SciFact, so measure on your own data (`benchmarks/rerank-trial.js`). See
  [Reranking](https://devilsdev.github.io/rag-pipeline-utils/docs/CLI#reranking).
- **Paraphrases checked on your machine.** `checkAnswer({ paraphrase })`
  takes a `ParaphraseChecker`, a small natural language inference model
  (`Xenova/nli-deberta-v3-xsmall`, about 87 MB, downloaded once) run
  through transformers.js, and rules on the sentences that failed the
  lexical check for lack of word overlap, as the LLM judge does, with no
  API key and no model call. A sentence it supports must reach an
  entailment probability of 0.8 and pass the number, negation and
  condition checks against its source; `check.paraphrase` reports the
  verdicts and scores. With `judge` too, the judge only sees what the
  local check left unsupported. `@huggingface/transformers` is the same
  optional peer as `TransformersEmbedder`. On the project's 788 labelled
  cases the default model supports 33 of the 86 correct claims the lexical
  check fails, and none of the wrong ones it is asked about
  (`benchmarks/paraphrase-trial.js`).
- **`repair_answer` in the MCP server.** It takes the same inputs as
  `check_answer` and runs `repairAnswer`: the answer comes back with every
  unsupported sentence removed, with the `removed` sentences and the
  check `before` and `after`. It runs in the check worker, under the same
  input and time limits as `check_answer`.
- **Keyword and hybrid search in the MCP server.** `search_documents` takes
  `mode: "vector" | "bm25" | "hybrid"`, the same modes as
  `rag-pipeline query --mode`, and `--search-mode` (env
  `RAG_MCP_SEARCH_MODE`) sets the default, which `check_answer` and
  `repair_answer` also use to retrieve. The server builds a BM25 index next
  to the TF-IDF one when it starts.
- **`--paraphrase` for the MCP server.** It adds the local paraphrase check
  (`ParaphraseChecker`) to `check_answer` and `repair_answer`, whose
  results gain `paraphrased`: the sentences the model supported, with the
  source and score. The model loads once at startup (and downloads the
  first time), so a missing `@huggingface/transformers` stops the server
  with a clear error instead of failing each check. Off by default.
- **Check an agent's answer against what its tools returned.**
  `checkAnswer({ toolResults })` takes tool call results in the shapes the
  AI SDK, OpenAI, Anthropic, LangChain, Mastra, vitest-evals and MCP use
  (or a whole conversation, whose other messages are skipped), alone or
  with `sources`. A tool that returns passages gives one source per
  passage; any other result is read as one sentence with a clause per
  field (`order id: A-1042; status: shipped; not gift wrapped.`), with ISO
  dates written out and false flags as negations, so the number, negation
  and condition checks apply. Each source is cited by its tool call id and
  carries `metadata.toolName`. The tool's input and results that report an
  error are not evidence. `normalizeToolResults()` and `renderToolResult()`
  are exported on their own. See
  [Agents](https://devilsdev.github.io/rag-pipeline-utils/docs/Integrations#agents-check-against-what-the-tools-returned).
- **`groundingMiddleware({ toolResults: true })` for AI SDK agents.** The
  answer is also checked against the tool results in the prompt, and
  `retriever` becomes optional: without one, nothing is retrieved and the
  tool results alone are the sources. The report adds `toolResults` and
  `toolCalls` (the step's own tool calls, which mark a preamble rather
  than an answer); `repair` leaves a tool-calling step's text alone in
  `generateText`.

### Changed

- **`@devilsdev/rag-mcp-server` speaks the 2026-07-28 MCP specification.**
  It moves from `@modelcontextprotocol/sdk` 1.x to the v2 MCP TypeScript
  SDK (`@modelcontextprotocol/server` 2.4) and serves stdio through
  `serveStdio`, so a 2026-07-28 client connects with no handshake and a
  client that opens with the 2025 `initialize` handshake works as before.
  The tools' inputs and outputs are unchanged apart from the additions
  under Added. `search_documents`'s output gains `mode`, and its `score` is a
  BM25 or fused rank score in the new modes. Code that builds the server
  with `createServer()` and connects it to a transport keeps working.
- **The Mastra scorers and the vitest-evals judge read tool results like
  `checkAnswer`.** A structured result that isn't a list of passages was
  checked as its JSON text; it is now read field by field, with dates
  written out and false flags as negations, and results that report an
  error are skipped as before.
- **The condition check reads nested restrictions.** A restriction nested
  in another with no punctuation between them was read as part of it, so
  "if returned within 30 days unless damaged" was one condition and an
  answer keeping either half passed. Each is now a condition of its own:
  "Customers get a full refund if returned within 30 days" is
  `condition_mismatch` against that source, and `missing` lists
  "unless damaged". A restriction after "or" ("if over 65 or if disabled") is
  an alternative and stays part of the one before it, so keeping either
  alternative still passes. On the dropped-condition benchmark the lexical
  check now catches 3 more dropped waiting periods ("... if terminated
  without cause after 3 years of service"), all in the held-out test
  split, and flags nothing new among the 495 labelled cases of the
  condition, loophole-hunt and judge edge-case fixtures. Turn the check
  off with `conditionCheck: false` as before.

## [4.1.0] - 2026-12-05

A minor release with no breaking changes: PDF and Word files, Markdown
chunked along its headings, semantic embeddings with no API key, a check
for "I don't know" answers, and `checkAnswer` inside promptfoo, Evalite,
vitest-evals and Braintrust. The new file parsers and the embedding model
are optional peer dependencies, so installs that don't use them are no
larger. The scoped packages, `@devilsdev/rag-mcp-server` and
`create-rag-pipeline` are released at 4.1.0 too.

### Added

- **PDF and Word files in `rag-pipeline ingest`.** `.pdf` files are read
  one page at a time, and each chunk keeps its page: it is stored as
  `metadata.page` (from 1), and `query` shows it next to the file
  (`docs/handbook.pdf, page 2`). `.docx` files are read paragraph by
  paragraph; older `.doc` files are not. Both parsers are optional peer
  dependencies: run `npm install unpdf` for PDFs and `npm install mammoth`
  for Word files. Reading a folder without them skips those files with one
  warning per file type (`RAG_SKIPPED_MISSING_PEER`), as before 4.1 when
  they weren't read at all; ingesting one such file on its own fails with
  `MISSING_DEPENDENCY` and says what to install. Scanned pages without a
  text layer give no text: run OCR first. `PDFLoader` and `DOCXLoader` are
  in `src/loader`.
- **checkAnswer inside the eval tools you already run.**
  `createPromptfooAssertion` (a promptfoo JavaScript assertion; sources
  from `vars.context`), `createEvaliteScorer`, `createVitestEvalsJudge` and
  `createBraintrustScorer` (the autoevals shape; sources from `context`)
  score groundedness with no model calls and report the unsupported
  sentences. All four take `sources`, `getSources`, `name`, `judge` and
  `conditionCheck`, and are in `@devilsdev/rag-eval` too. See
  [Eval tools](https://devilsdev.github.io/rag-pipeline-utils/docs/Integrations#eval-tools-promptfoo-evalite-vitest-evals-and-braintrust).
- **`TransformersEmbedder`: semantic search with no API key.** Sentence
  embeddings computed on your machine with transformers.js; nothing leaves
  it once the model is downloaded (the default, `Xenova/all-MiniLM-L6-v2`,
  is about 23 MB and cached after the first run). Unlike the TF-IDF
  `LocalEmbedder` it matches meaning, not only shared words, and needs no
  training on your documents, so it works with any vector store. It has
  `embed()`, `embedQuery()` and `embedBatch()`, and takes `model`, `dtype`,
  `queryPrefix` / `documentPrefix` (for e5 and bge models), `cacheDir` and
  `localFilesOnly`. In `.ragrc.json` and `rag-pipeline init` its name is
  `transformers`. `@huggingface/transformers` is an optional peer
  dependency: `npm install @huggingface/transformers`. After changing the
  model, re-index with `rag-pipeline ingest --rebuild`: the index records
  the embedder's name, not its model.
- **Abstentions: "I don't know" is no longer just a failed answer.**
  `checkAnswer` results have an `abstention` report: whether the answer
  says the sources don't hold the answer ("I don't know", "The handbook
  doesn't say"), which sentences do, how much of the question the sources
  cover, and a verdict: `correct_abstention`, `unneeded_abstention` (the
  sources seem to cover the question), `should_abstain` (the answer makes
  claims the sources can't cover) or `answered`. `checkAbstention()` gives
  the same report on its own, also from `@devilsdev/rag-eval` and `/edge`.
  With `allowAbstention: true`, `checkAnswer` leaves abstaining sentences
  out of `unsupported` and `groundedness`, so an answer that only abstains
  is grounded; by default they still count as unsupported, as before. See
  [Abstentions](https://devilsdev.github.io/rag-pipeline-utils/docs/Evaluation#i-dont-know-abstentions).
- **Markdown chunked along its headings.** `chunkMarkdown()` splits
  Markdown at its headings and starts each chunk with the headings above
  it, so a chunk read on its own still says what it is about; each result
  also lists those headings. Code blocks and tables stay whole when they
  fit, and a longer table is cut between rows with its header row
  repeated. The same chunking is the `markdown` strategy of
  `ChunkingEngine`. Exported from the main entry, `@devilsdev/rag-core`
  and `/edge`. See
  [Chunking Markdown](https://devilsdev.github.io/rag-pipeline-utils/docs/Concepts-Core#chunking-markdown-along-its-headings).
- **PDF and Word files in `@devilsdev/rag-mcp-server`.** The MCP server
  reads `.pdf` and `.docx` files like `rag-pipeline ingest`, with no extra
  install: `unpdf` and `mammoth` are dependencies of the server.
  `search_documents` results give a PDF passage's `page` (from 1). A file
  that can't be read is skipped with a warning.
- **`expectAbstain` in evaluation datasets.** A case can say that the right
  answer is "I don't know" (`"expectAbstain": true`) or that the answer must
  not abstain (`false`). `runEvaluation`, `compareConfigurations`,
  `rag-pipeline eval` and the rag-eval Action score it as the `abstention`
  metric with the `checkAbstention` check, so `--min abstention=1` fails a run
  whose pipeline answers a question the documents can't answer. See
  [Run a test set](https://devilsdev.github.io/rag-pipeline-utils/docs/Evaluation#run-a-test-set-and-compare-configurations).

### Changed

- `rag-pipeline ingest` (and `MarkdownLoader`) chunk `.md` files along
  their headings, in chunks of up to 1000 characters, instead of
  rendering them to plain text and cutting at sentences in chunks of up
  to 500. Chunks keep their Markdown, so tables and code read as such.
  Files already in an index keep their old chunks until you ingest them
  again.
- `marked` is no longer a dependency of the main package: Markdown is
  chunked from its source.

## [4.0.0] - 2026-12-03

A major release that removes what 3.x deprecated and changes nothing
else: the pipeline API, answer checks, plugin contracts, configuration
files, CLI commands and Node.js requirement (22 or later) are the same. If
3.x printed none of the deprecation warnings below, nothing needs to
change. See
[Upgrading to v4.0.0](https://devilsdev.github.io/rag-pipeline-utils/docs/Migration#upgrading-to-v400).
The scoped packages, `@devilsdev/rag-mcp-server` and `create-rag-pipeline`
are released at 4.0.0 too. 3.10.x gets security fixes until 2027-01-02.
Unchanged from 4.0.0-rc.1, which was published under the `next` npm tag
for testing.

### Removed

- **Breaking: jsdom is an optional peer dependency.** It is no longer
  installed with the package, so installs that don't load HTML are about
  13 MB smaller. Loading a `.html` or `.htm` file (`rag-pipeline ingest`,
  `HTMLLoader`) needs `npm install jsdom` (any version from 20); without
  it, it fails with code `MISSING_DEPENDENCY` and says so. Deprecated in
  3.10 (`RAG_DEP_JSDOM_PEER`).
- **Breaking: `AuditLogger` requires `logDir`.** Without it, or with an
  empty or non-string value, the constructor throws a `TypeError`. The
  default `.rag-enterprise/audit-logs` folder in the working directory is
  gone; pass it as `logDir` to keep using existing logs. Deprecated in 3.9
  (`RAG_DEP_AUDIT_LOG_DIR`).
- **Breaking: `generateComplianceReport()` requires a tenant.** Pass
  `tenantId`, or `allTenants: true` to cover every tenant; a call with
  neither throws a `TypeError` instead of silently covering every tenant.
  Deprecated in 3.8.2 (`RAG_DEP_AUDIT_REPORT_NO_TENANT`).

### Changed

- **Release workflow: prereleases are published under the `next` npm
  tag,** so `npm install` keeps resolving to the latest stable release.
  Prereleases are not announced on the promotion channels and are not
  listed in the MCP Registry.

## [3.10.0] - 2026-12-03

A minor release that gives notice of the one 4.0 change most installs can
see: jsdom becomes an optional peer dependency. Nothing else changes in
behaviour, and nothing needs to change in your code unless you load HTML.

### Deprecated

- **jsdom installed with the package.** HTML loading (`.html` and `.htm`
  in `rag-pipeline ingest` and `HTMLLoader`) uses jsdom, which this package
  installs today. In 4.0 it becomes an optional peer dependency, so the
  install drops about 13 MB for projects that don't load HTML. Reading an
  HTML file now warns once per process (`RAG_DEP_JSDOM_PEER`) unless your
  project's `package.json` already lists jsdom: run `npm install jsdom` to
  keep loading HTML after you upgrade.

### Security

- **Dependencies:** the lockfile moves `ws` to 8.23.1 (GHSA-37g9-w4hg-h9qr,
  via jsdom and `openai`) and `cross-spawn` to 7.1.2
  (GHSA-ghv9-86vm-4v8m, via the MCP SDK in `@devilsdev/rag-mcp-server`).
  Both are within the ranges the packages already allow, so a fresh install
  gets them; an existing lockfile can run `npm update ws cross-spawn`.

## [3.9.1] - 2026-11-11

A patch release: `/edge` on Cloudflare Workers without `nodejs_compat` no
longer fails where the library warns, and the README has new images. No
new features or options.

### Fixed

- **`/edge` on Workers without `nodejs_compat` no longer throws
  "process.emitWarning is not a function"** for cached pipelines and cost
  estimates: a cached pipeline whose embedder, retriever or LLM has no
  cache key failed its run, and `CostCalculator.estimate()` for a model
  with no price threw. The `/edge` bundle's `process` stand-in now has an
  `emitWarning` that writes the warning with `console.warn` ("[CODE] Type:
  message"). Node's own `process` is used as it is, and a `process` without
  `emitWarning` (Vercel Edge) is wrapped, not changed. The same fix covers
  the other two warnings `/edge` can raise: `AnthropicConnector` sending a
  request again without a temperature the model rejects, and
  `GuardrailsPipeline` when its retrieval guard was skipped. The workerd
  edge test checks all four without `nodejs_compat`.

### Changed

- **The README's new images and badges:** a new banner, a "What
  checkAnswer catches" card and a feature strip, drawn in the docs site's
  fonts and colours, and badges in the same colours. npm shows them from
  this release, with the images pinned to its tag.

## [3.9.0] - 2026-11-10

A minor release. Answer checks now catch an answer that drops its source's
condition, and are much faster on long answers: a sentence that leaves out
a condition ("with manager approval", "but not for guests") is no longer
grounded, text from PDFs and web pages is normalised before it's compared,
and long answers are checked in linear time (a 1,000-sentence answer in
under half a second). It also fixes the chunkers, the vector stores,
streaming, cost budgets, the DAG engine and `AuditLogger`, which gains
`close()` and a working webhook. Some of these change behaviour; act on
these when you upgrade: re-tune a `minRelevanceScore` set against
`FileVectorStore`, re-ingest to pick up the chunker fixes, raise `timeout`
if you stream long answers, and regenerate saved baselines that compare
multi-source scores or hallucination classes.

### Added

- **The answer check catches a condition left out.** A sentence that keeps
  every noun and number of its source but drops a restricting clause
  claims more than the source does: "Remote work is allowed two days per
  week" against "Remote work is allowed two days per week with manager
  approval", the docs homepage's own example, was grounded. Thanks to the
  reader who reported it. `checkConditionConsistency()` (exported next to
  `checkPolarityConsistency()`) finds the restricting clauses of the closest
  source sentence (an approval, "only if", "if", "unless", "provided",
  "subject to", "as long as", "after 90 days", "for employees with ...",
  "except"), and a sentence that keeps none of a clause's words, in itself
  or anywhere else in the answer, is not grounded. `checkAnswer`,
  `CitationTracker`, faithfulness, context recall and `verifyCitations`
  apply it, with the new `lexicalReason` `condition_mismatch`, which the
  judge never overturns. Contrasting clauses ("..., but not in children")
  can still be left out, as since 3.6.0. Phrases that restrict nothing
  don't count as conditions: "even if", "if any", "if applicable", "if
  necessary", "if needed", "if need be", "if possible", an "If not," or
  "If so," that points back at the previous sentence, and legal boilerplate ("except as required by
  law", "to the extent permitted by law"); a source with no space between
  sentences is read as separate sentences for this check. On the
  condition-dropped benchmark's test split, with the code frozen before it
  ran, F1 is 84.9% lexical and 87.9% with a judge, up from 6.1% and 6.5%
  on 3.8.0. After the legal-boilerplate rule, which was decided on that
  split and so is not a held-out measure, it was 86.9% and 90.1%, measured
  before the text normalisation, sentence-splitting and abbreviation fixes
  below; on the released 3.9.0 code it is 85.9% lexical and 90.1% with a
  judge. Verdicts
  can change: re-save the report you pass to `rag-pipeline eval --baseline`,
  or turn the condition check off with the option below.
- **`conditionCheck: false` turns the condition check off**, for a
  baseline saved before 3.9: `checkAnswer` (its evaluation too),
  `CitationTracker` (and `citationOptions` on a run, which the run's
  evaluation follows), `PipelineEvaluator`, `computeFaithfulness`,
  `computeContextRecall`, `computeGroundedness`, `verifyCitations` and
  `toBeGroundedIn` take it, and `rag-pipeline eval` takes
  `--no-condition-check`. The other 3.9 changes (text normalisation and
  sentence splitting, below) still apply, so some scores can still move.
- **`splitSentences` and `splitClauses`** are exported from the main
  entry and `@devilsdev/rag-eval`: the sentence and clause splitters the
  grounding checks use.
- **`AuditLogger` delivers events to its webhook.** With `webhookUrl` set
  (https, or http for localhost; anything else throws when the logger is
  created), each written event is POSTed as `{ events: [...] }`.
  `webhookHeaders` adds headers such as `Authorization`,
  `webhookTimeoutMs` sets the request timeout (default 5,000) and
  `webhookRetryMs` the first retry delay (default 1,000, doubling up to
  60 s). Events that weren't delivered are kept, up to `memoryLimit`, and
  sent on a later flush, and each failure emits `webhook_failed`
  (`{ error, count }`). Delivery is at least once, so de-duplicate on
  `sequence`. 3.8.0 only logged that it would send, and 3.8.1 to 3.8.3
  ignored `webhookUrl` with a warning.
- **`AuditLogger.close()`** writes the buffered events and the chain state,
  tries a failed stage once more, and resolves with what is still pending,
  `{ pending: { events, chain, webhook } }`. Call it before the process
  exits, for example on SIGTERM.

### Changed

- **A contrast clause that narrows its statement is a restriction.**
  "Access is allowed" is no longer supported by "Access is allowed, but
  not for guests" (`condition_mismatch`), nor are "except for sale items"
  and "but only on Fridays" left out. A clause that adds something ("...,
  but it may take a few minutes") or contrasts a different case ("in
  adults, but not in children") may still be left out. Known gaps: a
  negated clause with no scope word ("but not guests", "but guests are
  not admitted") is still not read as a restriction, and neither is a
  restriction attached to a different subject ("Staff may enter" against
  "Guests may enter, but staff need approval").
- **Long answers and sources are checked in linear time.** Each source and
  answer is prepared once per check (sentences, clauses, numbers and an
  index of its quantities), so a 1,000-sentence answer that took about 9 s
  takes under half a second. Results don't change.
- **Faithfulness uses the same word weights as `checkAnswer`.**
  `computeFaithfulness` (and so groundedness and `PipelineEvaluator`'s
  faithfulness) weights words by IDF, like `checkAnswer` and
  `CitationTracker`; `useIDFWeighting: false` keeps the old scores.
  Context recall still scores without IDF. `checkAnswer` verdicts don't
  change.
- **Scores move for answers checked against several sources.** Identical
  sources count once in the word weights, and each sentence's weights
  come only from the sources that share a content word with it, so a
  duplicated or unrelated source no longer changes a verdict. Checks
  against a single source are unaffected. On the condition-dropped
  benchmark's test split, lexical F1 is now 85.9% (was 86.4%): one more
  false alarm. Dev F1 is unchanged at 88.5%.
- **Hallucination classes change in many cases; rates and verdicts
  don't.** A sentence that some source supports below the threshold is
  now a `likely_hallucination` with its best score; it was a
  `definite_hallucination` with score 0. On the golden set, classes
  changed in 577 of 2,010 cases. `hallucinationRate`, groundedness and
  which sentences are unsupported are unchanged. Re-save baselines that
  compare classes.
- **`FileVectorStore` scores are cosine similarity.** An identical vector
  scores 1, as in `MemoryRetriever`; scores used to grow with the query
  vector's length (an identical vector could score 2.236). If you set
  `minRelevanceScore` (or any other score cut-off) against
  `FileVectorStore` results, re-tune it.
- **`MemoryRetriever` and `FileVectorStore` check `topK` and the query
  vector the same way.** `topK: 0` returns no results (`MemoryRetriever`
  used to return the default number); a negative, fractional, NaN or
  non-numeric `topK` throws (a negative one used to return all but the
  last few results); and NaN or Infinity in the query vector throws.
  Leaving `topK` out still uses the default.
- **Reciprocal rank fusion scores rank 1 as `1/(k+1)`**, not `1/k` (1/61
  with the default `k` of 60), and an id repeated within one list counts
  once, at its first position. Fused scores change, and so can the order
  of results whose scores were close.
- **`CohereConnector.rerank` puts Cohere's score in `relevanceScore`**, like
  the other rerankers, and string documents come back as
  `{ content, relevanceScore }`. Object documents keep their own `score`,
  which `rerank` used to overwrite: read `relevanceScore` instead.
- **The `fixed-size` chunker rejects a `chunkOverlap` above half of
  `chunkSize`**, or a negative one; such an overlap used to produce about
  one chunk per character.
- **An audit daily file is named for the day of its events** (UTC), not
  the day of the flush, so events from just before midnight no longer land
  in the next day's file. An event older than the newest file goes in the
  newest file, so the files stay in sequence order.
- **A DAG node's `timeout` (or `RAG_NODE_TIMEOUT`) is enforced**: the node
  fails with "timed out" when it runs longer. It used to be ignored. The
  30 s default is still not applied to a node without one, and a timed-out
  node's work is abandoned, not cancelled. `concurrency` now really runs
  independent nodes in parallel.
- **A model router's answers are generation-cached only when the route
  that answers has `config.temperature` of 0.** A route with an unknown or
  higher temperature samples, so its answers are not cached; they used to
  be cached as if no route sampled. Queries sent to a temperature-0 route
  are still cached when another route samples. The router has a new
  `routeTemperature(model?)`.
- **The AI SDK adapter no longer sends the run's `topK`** (the number of
  passages to retrieve) to the model as a sampling setting. Put a sampling
  topK in `settings.topK`.
- `AuditLogger.queryLogs()` counts every match in `total`, so `hasMore`
  works, and the compliance report counts `apiAccessEvents` and
  `otherEvents`.
- A cache store's own `ttlSeconds` applies unless `cache.ttlSeconds` sets
  one for the layer.
- `IterativeRetriever` coverage is the share of query words found in the
  results.
- `AgenticPipeline` returns `success: false` with an `error` when
  generation fails, and keeps failed nodes out of its results.
- `CostTracker` refuses a run the budget can't cover before it runs, and
  records runs that go over. Streams are costed from their tokens, and a
  generation cache hit costs nothing.
- `StreamingEmbedder` and `createEmbeddingStream` embed one text at a time
  (or through `embedBatch`) and honour `maxConcurrency`.
- `Histogram` keeps a sample of at most 10,000 observations for
  percentiles; count, sum, minimum, maximum, mean and standard deviation
  stay exact.
- **A run's `timeout` covers a returned stream until it ends.** A stream
  still running when it elapses is aborted, and iteration rejects with
  `Execution timeout`; the timer used to stop once the stream was
  returned. If you stream long answers, raise `timeout` (or the CLI's
  `--timeout`) to cover the whole answer.
- **A guarded stream's done chunk carries only known fields**: `success`,
  `error`, `timing`, the redacted `citations` and `evaluation`, the cache's
  per-layer status, and the router's `route` and the `packing` counters
  when they have the expected types, plus the guard summary
  (`guardrails`) without raw text: the documents the retrieval guard let
  through are listed by id, the query is left out and the copy of the
  redacted answer is empty (issues and counts stay, and an injection issue
  names its pattern without the text it matched). It carries no
  `results`, so retrieved documents, the query and PII the guard found
  never reach the caller that way; a non-streamed guarded run still
  returns its results and full summary.
- **Plugins are checked against their contracts in `@devilsdev/rag-core`
  too.** The contracts are bundled, so `register()` refuses a plugin that
  has no `metadata` or lacks the contract's methods; the bundle used to
  accept every plugin.
- A failed run no longer caches the embeddings and retrieval it computed;
  they are written once the run succeeds (a stream: when it completes).
- `rag-pipeline config get <key>` for a key that isn't set prints
  `Key not found` to stderr and exits 1; it printed to stdout and exited 0.
- **`MarkdownLoader` decodes HTML entities**, so text such as
  `&lt;script&gt;` becomes `<script>`. Loader output and retrieved text are
  plain text: escape them before rendering them as HTML.

### Deprecated

- **`AuditLogger`'s default `logDir`.** Without a `logDir` option it still
  writes to `.rag-enterprise/audit-logs` in the working directory, and now
  warns once per process (`RAG_DEP_AUDIT_LOG_DIR`) that this default is
  deprecated. It will be removed in 4.0: set `logDir`.

### Fixed

- **Text from PDFs and web pages reads like typed text.** Tokenizing,
  sentence splitting and the number, negation and condition checks share
  one normalisation: zero-width characters, soft hyphens and other format
  characters are removed, and full-width digits and letters and no-break
  spaces become plain ones (NFKC). A source word with a zero-width space
  inside no longer fails to support the sentence that quotes it, and
  "４５" matches "45".
- **Sentences end where a reader would end them.** A full stop followed
  directly by a capital ("works.Wireless") ends a sentence; one before a
  lowercase word ("10 a.m. and", "the U.S. government") or after a title or
  Latin abbreviation ("Dr. Lee", "e.g. Paris") doesn't; a blank line, and
  the line break around a list item or heading, do. The sentences returned
  are still the original text.
- **A condition with an abbreviation in it is read whole.** A full stop
  inside an abbreviation ("U.S.", "e.g.", "i.e.", "Inc.", "No.") no longer
  ends a restricting clause, so "if the U.S. economy grows" is one
  condition, not "if the U", and the clause reported in `missing` is all
  of it. "US" in an answer keeps a "U.S." condition of its source, and "No."
  before a number ("form No. 7") no longer ends a sentence.
- `packContext` keeps the top document's first word when the budget is
  too small for one word beside the wrapper, as documented; it was
  dropped.
- `FileVectorStore` rejects a query vector of the wrong length when the
  index has no embedder info too; it scored every document 0.
- **A judge reply that can't be used no longer makes `checkAnswer` reject.**
  A reply with no text (cut off at the connector's `maxTokens`, or a
  refusal) is now a judge error, like a reply that isn't valid JSON:
  `judge.error` says why, and those sentences keep their lexical verdict.
  This applies to `verifyCitations`' judge too. Network and authentication
  errors still reject.
- Creating an `AuditLogger` no longer writes to disk: its log folders, and
  the stored signing key when no key is configured, are created on the
  first write, so a logger that never logs leaves no `.rag-enterprise/`
  folder behind.
- An `AuditLogger` whose `logDir` can't be written (a read-only working
  directory, as on AWS Lambda, or a path under a file) no longer ends the
  process with an unhandled rejection. A failed write logs one warning
  until a write succeeds, emits `flush_failed`, and keeps the events for
  the next flush; a log call never rejects because of it.
- `AuditLogger` keeps at most `memoryLimit` events (a new option, default
  10,000) while writes fail; older ones are dropped, reported with an
  `events_dropped` event (`{ count, totalDropped }`) and in the warning,
  and counted in `droppedEvents`. Dropped events were never numbered, so
  they leave no gap in the chain. A failed write of the integrity chain
  file now emits `chain_failed` and logs one warning until it succeeds,
  instead of a warning on every flush; it is still retried on the next
  flush without writing the events again. A listener that throws (on
  `logs_flushed`, `events_dropped` or a failure event) is logged once and
  can't stop the rest of the flush or later flushes.
- Citation markers (`[1]`, `.[2]`, `¹`) and a leading list number (`1.`,
  `2)`) are no longer read as numbers the source must state.
- A restriction of another statement in the same source sentence, joined
  by "and", no longer flags a claim, and each statement of a claim that
  joins two is checked against its own closest source sentence.
- Chinese and Japanese sentences are split at 。！？, and digits next to
  Chinese or Japanese characters are read. Number words in those
  languages are still not read.
- "no more than", "no later than", "at no cost", "at no charge" and "No. 7"
  are no longer read as negations.
- A minus sign is part of a number: "-3%" doesn't match "3%".
- "5 million" matches "5,000,000".
- `verifyCitations` reports the uncited text inside a sentence that starts
  in a cited block.
- A null source (`CitationTracker`), a null citation, and a claim without
  citations no longer throw.
- The polarity check keeps at most 1,024 verdicts per source sentence, so
  a document object reused across many answers no longer grows its memo
  without bound. Results don't change.
- **The `recursive` chunker, the default, no longer drops text.** Text
  with no separator left is cut into consecutive slices (only the first
  `chunkSize` characters used to be kept), a short document is no longer
  dropped by `minChunkSize`, and the overlap is whole words counted inside
  `chunkSize` (it used to glue words together and exceed it). Chunks can
  change, so re-ingest to pick this up.
- The `fixed-size` chunker no longer skips text when the overlap is under
  20 characters, and neither it nor the `recursive` chunker splits an
  emoji.
- The `sentence` chunker honours `chunkSize` (`maxLen` still works) and
  splits text with no sentence punctuation at line breaks, then words.
- A blank `.txt`, `.md` or `.html` file yields no chunks instead of
  failing the whole ingest.
- `MarkdownLoader` returns plain characters instead of HTML entities
  (`&amp;`, `&lt;`, `&#39;`).
- Stores copy documents on the way in and results on the way out, so
  editing a result no longer changes the store. Copies keep Map, Set,
  Date, Buffer and typed arrays, and circular references.
- `FileVectorStore` keeps documents another process saved: `save()`
  re-reads the file and applies only its own changes, and `load()` picks
  up a newer file. There is no lock, so two saves of the same id at the
  same instant still race. A batch with an invalid document stores
  nothing, mixed-dimension or non-finite vectors are rejected, and the id
  `__proto__` works. A batch with a new vector size must replace every
  stored document (as `ingest` and `ai train` do after refitting the local
  embedder); otherwise it throws and asks you to re-ingest with
  `--rebuild`. `MemoryRetriever` checks the same way.
- `BM25Search.index([])` clears the index.
- Empty Cohere `rerank` and `embed` responses give a clear error.
- The Pinecone freshness wait stops as soon as the request is aborted.
- API keys no longer show when a connector is logged, inspected or
  serialised, and connectors with different API keys no longer share
  cache entries (the cache identity holds a short SHA-256 hash of the key,
  never the key).
- The SSE and WebSocket adapters send the final chunk's fields (citations,
  evaluation, timing) once, and end with a single `[DONE]` or `done`. A
  token stream that throws writes an error frame, with no unhandled
  rejection.
- A failed retrieval in the DAG's parallel path is no longer passed to the
  LLM as a document.
- `StreamingEmbedder` no longer sends arrays to embedders that take one
  string, and one failed document no longer ends the stream.
- `GraphRetriever.store()` keeps entity sources across calls and gives
  documents without an id their own ids.
- `CostCalculator` prices gpt-4.1, gpt-4.1-mini, gpt-4.1-nano and
  gpt-4.5-preview on their own; they were priced as gpt-4. The
  gpt-4.1-mini and gpt-4.1-nano prices match OpenAI's model pages (both
  models are now deprecated or shut down); the gpt-4.1 and gpt-4.5-preview
  prices are not verified, like the rest of the table
  (`CostCalculator.getPricingMetadata().verified` is `false`).
- The AI SDK adapter's generation cache key includes `presencePenalty` and
  `frequencyPenalty`.
- `AgenticPipeline({ maxIterations })` is honoured.
- An audit signing key file left empty by a crash is replaced after 5 s,
  instead of the process falling back to a key of its own.
- SSO `cleanupExpiredSessions()` and `getActiveSessions()` no longer throw
  while a login is pending.
- (Experimental) `TenantManager` enforces `maxWorkspaces`, keeps
  `pluginsEnabled: false`, and a hard delete removes the tenant's
  workspaces.
- Streams: a stream settles on abort even when the model or source ignores
  the signal, and its source is closed before the stream ends. String
  chunks from `generateStream` are turned into `{ token, done }`, a stream
  always ends with a done chunk, and the done chunk carries `results` (and
  `cache`, with caching on) as `run()` does. A model that returns a falsy
  value such as `0` streams the same text `run()` returns.
- `llm.route()` and `filterResults()` receive the run's `AbortSignal`.
- `import "@devilsdev/rag-pipeline-utils/cli"` no longer starts the CLI on
  the host's arguments and exits: `./cli` maps to the bundled module. The
  `rag-pipeline` command is unchanged.
- Types: `@devilsdev/rag-pipeline-utils/edge` resolves under TypeScript's
  `moduleResolution: node10`, and `/testing` and `/experimental` resolve to
  their CommonJS builds under the `workerd` condition.
- Project templates write `loader: auto` (the CLI rejected `markdown` and
  `directory`) and depend on a version range of the library instead of
  `latest`. The Workers starter no longer turns on `nodejs_compat`, which
  the `/edge` entry it imports doesn't need.
- `@devilsdev/rag-mcp-server`: a `check_answer` call the client cancels
  leaves the queue or, if it is running, is stopped, and over stdio the
  server closes, stopping its workers, when stdin ends.
- Docs: the `checkNumericConsistency` examples show its actual output, the
  Usage page lists `cacheStats()`, and the built-in PII check is described
  as finding US phone numbers, which is all it finds.

### Internal

- **Dead code removed.** 37 modules that no entry point of any package
  reaches are gone, with the tests that covered only them: among them the
  old `src/observability/` copies of the event logger and metrics,
  `src/utils/secure-logger.js` and `input-sanitizer.js` (the live
  redaction is `src/utils/secure-logging.js`), the plugin marketplace
  prototypes, the sample plugins, `memory-monitor.js`,
  `safe-expression-evaluator.js` and `LLMReranker`. None was exported, so
  nothing you can import changes.
- Unused development dependencies removed: `framer-motion`,
  `jest-transform-stub`, `plaiceholder`, `prop-types`, `rimraf`, `sharp`,
  `ts-jest` and `why-is-node-running`, with the `watch:lqip` and
  `observability:start`/`stop` scripts, whose targets don't exist.
  `js-yaml` and `dotenv`, which maintenance scripts use, are now declared.
- CI runs the tests that assert on wall-clock time (linear-time, ReDoS and
  the MCP server's limits) in a step of their own, one at a time
  (`npm run test:timing`).

## [3.8.3] - 2026-11-09

Documentation and package metadata only; no code changes. If you're on
3.8.1 or earlier, upgrade for the security fixes in 3.8.2.

## [3.8.2] - 2026-11-09

A patch release with security fixes.

### Security

- Fixed an access-control issue in `QdrantRetriever`, `PineconeRetriever`,
  `WeaviateRetriever` and `PgVectorRetriever`.
- Fixed an access-control issue in `HybridRetriever`.
- Fixed an issue in how `GuardrailsPipeline` checks streamed answers.
- Fixed an issue in what `GuardrailsPipeline` returns when it blocks an
  answer.
- Fixed an access-control issue in `GuardrailsPipeline` with custom
  pipelines.
- Fixed a signature-verification issue in how plugins configured in
  `.ragrc.json` are loaded.
- Fixed an issue in the `hub install` security scan and contract check.
- Fixed denial-of-service issues in `InjectionDetector`, the default PII
  patterns and answer scoring.
- Fixed a denial-of-service issue in `EntityExtractor`.
- Fixed a denial-of-service issue in plugin archive extraction.
- Fixed a denial-of-service issue in `@devilsdev/rag-mcp-server`'s tool
  inputs.
- Fixed a request-validation issue in `DevServer` when it is bound to all
  interfaces.
- Fixed an integrity-verification issue in `AuditLogger`.
- Fixed an access-control issue in `AuditLogger`'s tenant filters.

### Changed

- **Re-ingest documents with top-level access restrictions.**
  `QdrantRetriever`, `PineconeRetriever`, `WeaviateRetriever` and
  `PgVectorRetriever` now store a document's top-level `acl` and
  `requiredRole` (Pinecone, Weaviate and pgvector under the reserved
  metadata key `rag_access`). Documents stored by earlier versions were
  saved without them; re-ingest them. See
  [Do I need to re-ingest?](https://devilsdev.github.io/rag-pipeline-utils/docs/Security#do-i-need-to-re-ingest)
  to check a store. Thanks to a reader for suggesting this.
- **`HybridRetriever` keeps the restrictions of every copy of a document.**
  When two retrievers return the same document, the merged result requires
  every restriction any copy sets, which can hide documents that were
  visible before. The role `rag:no-access` is reserved: it restricts a
  document to no one, and a user's permissions never match it.
- **Blocked `GuardrailsPipeline` results carry no text.** A withheld result
  has no answer, an empty `guardrails.postGeneration.sanitizedOutput`, and
  guard summaries without the query, matched strings or document content.
- **`hub install` scans more and passes less.** The security scan now
  covers the package entry file whatever its extension and the files it
  loads by relative path, so some installs that passed before are blocked;
  the stage-contract check runs with only `PATH` (plus `SystemRoot` and
  `TEMP` on Windows) from your environment.
- **`hub certify` scans the entry file the same way as `hub install`.** Its
  security score now covers the package entry file whatever its extension,
  so some plugins score lower than before.
- **`GuardrailsPipeline` buffers streamed answers.** With
  `options.stream: true` and a post-generation guard, the answer is checked
  as a whole and released as one token chunk followed by the done chunk;
  buffering stops at the output guard's `maxResponseLength`, or 1,000,000
  characters when none is set.
- **`GuardrailsPipeline` withholds results the retrieval guard couldn't
  check.** When the wrapped pipeline neither calls `options.filterResults`
  nor returns `results`: with `enforceACL`, any successful result is
  withheld (`success: false`) in both modes; with only other retrieval
  checks, strict mode withholds it and non-strict mode returns it with
  `guardrails.retrieval.skipped` and a one-time warning.
- **Plugins configured in `.ragrc.json` are verified before they load.**
  When the shared `pluginRegistry` verifies signatures (by default when
  `NODE_ENV` is `production`), a configured plugin whose manifest fails
  verification is no longer loaded. An unsigned plugin still loads, with a
  one-time `RAG_PLUGIN_UNSIGNED` warning (refused with
  `requireSignedPlugins`); a signed manifest without a `contentDigest`, or
  with `contentDigest: null`, loads with a one-time
  `RAG_PLUGIN_NO_CONTENT_DIGEST` warning (refused with
  `requireContentDigest`).
- **Plugins from a JSON plugin config warn when unsigned.** The async loader
  for a JSON plugin config now emits the same one-time `RAG_PLUGIN_UNSIGNED`
  warning for a plugin without a manifest as the `.ragrc.json` loader does.
- **`@devilsdev/rag-mcp-server` limits tool inputs.** `check_answer`
  accepts an answer of up to 50,000 characters and up to 100 sources of up
  to 200,000 characters each; a `question` or `query` can be up to 10,000
  characters. Larger input is rejected with an error. It also rejects input
  that would take too long to check: more than 2,000,000 answer words ×
  source clauses, or more than 3,000,000 answer sentences × source
  characters. A check runs in a worker thread with at most 512 MB of heap,
  and one that takes longer than 10 seconds is stopped with an error; at
  most 2 checks run at once, up to 8 more wait, and further calls are
  refused until one finishes. Each limit can be raised with a CLI flag or
  environment variable (see the package README). `checkAnswer` itself is
  unchanged: its cost grows with the size of the answer and the sources, so
  cap untrusted input before checking it.
- **`DevServer` checks the `Host` header of loopback requests whatever it is
  bound to.** A server bound to `0.0.0.0` or `::` now refuses requests that
  arrive from a loopback address with a non-loopback `Host` header.
- **Plugin archives with a malformed extended (pax) header are refused.**
  `hub install` rejects the whole archive instead of reading it in part.
- **`AuditLogger` chains and verifies its records.** New records carry a
  sequence number, a link to the previous record, a `keyId` and a keyed
  hash over the whole record. `verifyIntegrity()` also returns
  `integrityBreaks`, `missingLogs`, `unchained`, `otherKey` and
  `secondWriter`; `tamperedLogs` has one entry per record, with `reason`
  and `reasons`; a missing signature is reported only for records written
  with signing on. Unreadable lines are reported instead of thrown, and
  `queryLogs()` returns their count as `skippedLines`.
- **`AuditLogger` stores a signing key when none is configured.** Without
  `signingKey` or `RAG_AUDIT_SIGNING_KEY`, a key is generated once and
  stored in `logDir/integrity/signing.key`, so records verify after a
  restart, with a one-time `RAG_AUDIT_NO_SIGNING_KEY` warning; it only
  detects accidental damage and casual edits. Records written with the
  stored key count as `otherKey` once you configure a key.
- **`AuditLogger` validates tenant filters.** `queryLogs()`,
  `verifyIntegrity()` and `generateComplianceReport()` throw a `TypeError`
  for a `tenantId` that is present but not a string, and no longer fall
  back to `_tenantId` when `tenantId` is present. A compliance report
  without a `tenantId` is deprecated: pass `allTenants: true` to cover
  every tenant.

## [3.8.1] - 2026-11-07

A patch release with security fixes.

### Security

- Fixed an access-control issue in `MemoryRetriever`, `FileVectorStore`
  and `BM25Search`.
- Fixed a signature-verification issue in `PluginSignatureVerifier`.
- Fixed an issue in how `DevServer` applies its default options.
- Fixed a request-validation issue in `DevServer`.
- Fixed an issue in how `DevServer` recognises loopback host names.
- Fixed a denial-of-service issue in `@devilsdev/rag-mcp-server`'s HTML
  indexing.
- Fixed an access-control issue in how `RetrievalGuard` reads user
  permissions.
- Fixed an access-control issue in how `RetrievalGuard` reads document
  restrictions.

### Changed

- **`RetrievalGuard` now requires every restriction a document sets.** A
  document can set `requiredRole` or `acl` at its top level, in `metadata`
  and on `doc`; access now requires meeting each one that is set (any one
  role of a list is enough for that list). This can hide documents that
  were visible before.

## [3.8.0] - 2026-11-06

A minor release with no breaking changes, about testing RAG in TypeScript.
`@devilsdev/rag-pipeline-utils/testing` now exports `RagMatchers`, so
`toBeGroundedIn`, `toCite` and `toContainNoPII` compile on Vitest's and
Jest's `expect`, with wrong arguments reported as type errors; until now
they didn't compile in TypeScript. A new guide, "Testing RAG in TypeScript",
builds a project around them from a runnable example. Releases now announce
themselves on GitHub Discussions, dev.to, Bluesky and Mastodon, and the
development dependencies lost 237 packages and 50 audit findings.

### Added

- **Typed matchers for TypeScript.** `@devilsdev/rag-pipeline-utils/testing`
  exports `RagMatchers`, the signatures of `toBeGroundedIn`, `toCite` and
  `toContainNoPII` on `expect`. Add them to Vitest's or Jest's `Matchers`
  in a declaration file and the matchers compile, with wrong arguments
  reported as type errors. Before, `expect(result).toBeGroundedIn()` didn't
  compile in TypeScript, and the declaration the Testing page suggested
  failed under Vitest 5 ("All declarations of 'Assertion' must have
  identical type parameters").
- **A "Testing RAG in TypeScript" guide**, built from
  `examples/testing-typescript`: Vitest with typed matchers, catching a
  wrong number with `checkAnswer`, and a test set scored by
  `rag-pipeline eval` in CI. A test keeps the guide's code identical to the
  example and runs the example's tests; consumer journey K installs the
  packed package with the latest Vitest and TypeScript and type-checks,
  tests and evaluates the example.

### Internal

- Automated dev.to posts are rejected if they contain `{{` or `{%`, which
  dev.to reads as Liquid.

- **Automated promotion** (`promotion/`, `scripts/promote/`, the Promote
  workflow). A published release announces itself in GitHub Discussions,
  on dev.to (the blog post, with its canonical URL), Bluesky and Mastodon,
  built from the release notes and blog post. A monthly Claude routine
  writes one dev.to article into `promotion/queue/` and the workflow
  publishes it; another records a monthly growth review on a GitHub issue.
  No one reviews the posts, so every one passes checks first: each number
  must appear in the files it came from, links must be https on an allowed
  host and live, the text must fit the channel, and a post recorded in the
  "Automated promotion log" issue is never published twice. dev.to can answer 500 and still create the
  article, so a retry first looks for one with the same title or
  canonical URL.
- **Dependency cleanup: `npm audit` findings in development tooling fell
  from 64 to 14, and none is high.** Eight OpenTelemetry SDK packages
  (`sdk-node`, `auto-instrumentations-node`, the Jaeger, Prometheus and
  OTLP exporters, `resources`, `sdk-metrics`, `semantic-conventions`)
  were dev dependencies of three modules nothing loads
  (`src/observability/telemetry.js`, `audit-logger.js` and
  `security-monitor.js`); the modules and the packages are removed, 237
  packages in all. `eslint-plugin-storybook` is removed too (no stories).
  The library's own OpenTelemetry support (`@opentelemetry/api`, an
  optional peer) is unchanged. The 14 left have no fix upstream:
  `deepmerge` (latest is vulnerable) through Jest and Docusaurus, and
  `minimatch` 10 inside TypeDoc, which crashes with 11. What you install
  from npm had none before and has none now.

## [3.7.1] - 2026-11-06

A patch release with no breaking changes: security fixes from a review of
every open code-scanning alert. `QueryPlanner` could take minutes on a
query with a long run of spaces; it now plans 200,000 characters in well
under a second. `rag-pipeline plugin install` and `rag-pipeline config set`
no longer let a crafted `__proto__` key write to `Object.prototype`. The
npm page has a new README.

### Changed

- **A new README on npm,** written for developers meeting the library for
  the first time: what it catches, two runnable examples, and what else is
  in the box.

### Fixed

- **Backslashes in the `eval` Markdown report are escaped,** so an error
  message with `\|` no longer splits a table cell.
- `QdrantRetriever` and the plugin hub strip trailing slashes from a URL in
  linear time.

### Security

- **`QueryPlanner` no longer slows to a halt on long runs of spaces.** Its
  clause patterns (the `;` and "and how" boundaries, and the "vs" and
  comparison patterns) tried every way to split a run of whitespace:
  4,000 spaces took 21 seconds, and the time grew with the cube of the
  length. Whitespace runs are now read as one space and the patterns can
  split a run only one way, so 200,000 characters of any shape plan in
  well under a second. `QueryPlanner` is exported from the main entry and
  `/edge` and is given user queries, so a long query could tie up a
  server. Found by CodeQL (`js/polynomial-redos`).
- **`rag-pipeline plugin install` rejects `"stage": "__proto__"`.** A
  plugin whose `package.json` set its stage to `__proto__` (or
  `constructor`) passed the stage check, and registering it wrote to
  `Object.prototype` in the CLI process. Only the stage names the
  installer knows are accepted now.
- **`rag-pipeline config set` ignores a `__proto__` key inside the value.**
  The key path was checked, but a value such as `{"__proto__": {}}`
  was merged into `Object.prototype`. The merge also
  recurses only into the config's own objects now.

### Internal

- Docker base images are pinned by digest, and Dependabot keeps the
  digests current; the development image no longer installs an unused
  `nodemon`.
- The Security and Supply Chain workflows are read-only by default; only
  the jobs that upload results or sign get `security-events` or
  `id-token`.
- The changelog script runs `git add` without a shell, and `dev-tools`
  clean handles every `*` in a pattern.
- JSDoc types match the 3.7 code (the TypeScript check of the JSDoc is
  back below 3.6.0's warning count).

## [3.7.0] - 2026-11-06

A minor release with no breaking changes, about more vector stores and
fewer wrong verdicts. `WeaviateRetriever` adds Weaviate, and
`PineconeRetriever` now works on indexes that embed text themselves, so a
pipeline, and the CLI's `ingest`, need no embedder there. The answer check
reads numbers with units as quantities ("2 kg" matches "2,000 grams",
"2 pounds" no longer passes against "2 kilograms"), fractions as
percentages and 12-hour times against clock times, and drops two false
alarms 3.6 added; grounding verdicts can change, so re-save the report
you compare against with `rag-pipeline eval --baseline`. The CLI says in
one line which API key is missing or refused. A DAG run with a timeout no
longer keeps the process alive, and the logger writes synchronously
without a process `exit` listener.

### Added

- **`WeaviateRetriever`**: a Weaviate collection as a vector store, over
  the REST and GraphQL APIs with the built-in `fetch` (no client package;
  on the edge build too). The first `store()` creates the collection for
  vectors you provide (`vectorizer: "none"`, cosine distance), or adds the
  properties it needs to one created elsewhere. Document ids become the
  same UUIDs `QdrantRetriever` uses, with the original id kept as
  `rag_id`; metadata is kept as JSON and `metadata.source` as an
  exact-match property for `removeBySource`. Scores are cosine similarity
  (1 minus Weaviate's distance). Batch imports that Weaviate answers with
  per-object errors fail with the reason, and a batch of another vector
  size is rejected before it is sent. It has the CLI's `size`, `list` and
  `removeBySource`, only touches objects it wrote, and `.ragrc.json` takes
  `"name": "weaviate"` (the URL from `config.url` or `WEAVIATE_URL`, the
  key only from `WEAVIATE_API_KEY`). It passes the retriever contract
  against an in-memory Weaviate in the unit tests and against Weaviate
  1.40.4 in the CI vector-store job, with pgvector and Qdrant.

- **`PineconeRetriever` on indexes that embed text themselves** (integrated
  embedding, such as the console's quick-start index with `chunk_text` and
  `llama-text-embed-v2`), which 3.6.0 refused. The retriever finds the
  embedded text field in the index description (or takes `textField`),
  sends each document's `content` in it, and searches by the query text
  with the Documents API's `embed` scoring, so documents need no vector
  and a pipeline needs no embedder: `createRagPipeline` passes the query
  text to the retriever when there is none. A request with only a vector,
  or a document without content, is refused with the reason before
  anything is sent. Upserts go in batches of up to 96 documents and under
  2 MB, Pinecone's limits for embedded fields. Freshness waits, `list`,
  `size`, `clear` and `removeBySource` work as on the other index kinds.
  An index with both a `dense_vector` field and an embedded text field
  still gets your vectors unless you pass `textField`. The retriever
  passes a text version of the retriever contract against the in-memory
  Pinecone (with a bag-of-words "model") and against a real
  integrated-embedding index (`npm run test:live`), and `.ragrc.json`
  takes `textField`.

- **The CLI with no embedder, on a retriever that embeds text itself.**
  When the retriever's `embedsText()` resolves `true` (`PineconeRetriever`
  on an integrated-embedding index), `.ragrc.json` needs no embedder
  stage: `rag-pipeline ingest` stores the chunks' text without computing
  vectors, `query`, `run`, `eval`, `ai search` and `ai benchmark` send the
  question's text, and `doctor` doesn't report a missing embedder. Other
  retrievers still need an embedder, with the same error as before.

- **Vector stores in workerd.** The edge check (`test/edge`) now runs
  `QdrantRetriever` and `PineconeRetriever` in the Workers runtime, from
  the packed package installed in a project of its own, on the main entry
  (with `nodejs_compat`) and on `/edge` (without): store, retrieve, list,
  size, delete, `removeBySource` and `clear`, against stateful fake Qdrant
  and Pinecone APIs (Pinecone's document and vector indexes, with its log
  sequence numbers, so the retriever's wait for its own writes runs too).
  The results, and the ids sent to each store (sha256 of the document ids,
  including non-ASCII and multi-block ones), must equal the Node.js build's.
  No library change was needed.

- **A draft blog post for every release.** Publishing a GitHub release
  runs `.github/workflows/release-blog.yml`. It drafts the post from the
  version's CHANGELOG section, or `release-notes/v<version>.md` when that
  exists, and opens a pull request from `blog/v<version>` for review. A
  patch gets a shorter post. It skips prereleases and any version that
  already has a post, so hand-written posts are kept, and the workflow
  can also be run by hand with a version. `scripts/generate-release-note.js`
  (`npm run release:tag`) is rewritten to do the drafting. The old script
  needed a config file that no longer exists, built the post from commit
  messages and pushed to `main`. The new one writes valid Docusaurus MDX:
  braces and `<` outside code are escaped, and relative links point at the
  release tag on GitHub.

### Changed

- **The CLI says which API key is missing or refused, in one line.**
  Without a key, `query`, `run`, `ingest`, `eval` and `generate-dataset`
  print `no Anthropic API key. Set ANTHROPIC_API_KEY and run the command
again.` (they suggested the `apiKey` option, which is for library code).
  With a refused key they print `Anthropic rejected the API key (401
authentication_error: invalid x-api-key). Check ANTHROPIC_API_KEY.`, and
  the same for OpenAI (`OPENAI_API_KEY`) and Cohere (`COHERE_API_KEY`).
  The part of the key OpenAI echoes in its 401 is redacted. `eval` and
  `generate-dataset` say it once, instead of a failure per case or a skip
  reason per chunk, and `generate-dataset` then writes no empty file.
  An error no command handles prints one line instead of a stack trace;
  `--verbose` adds the stack, with keys redacted. The library's own
  messages are unchanged; key errors now also carry `provider` (and
  `envVar` when the key is missing), and OpenAIConnector's HTTP errors
  carry `provider` and `envVar`.

- **Grounding verdicts can change** for `checkAnswer`, `verifyCitations`,
  `CitationTracker`, `PostGenerationGuard` and the judge's failure
  classification, because of the fixes below. Re-save the report you pass
  to `rag-pipeline eval --baseline` after upgrading.

### Fixed

- **Packaging: package.json in the form npm publishes.** At the 3.6.0
  publish npm auto-corrected the root package.json (the `rag-pipeline`
  bin path `./bin/cli.js`, and the plain https `repository.url`) and the
  scoped packages' (the repository URL, copied from the root by
  `scripts/build-packages.js`). The bin path is now `bin/cli.js` and the
  repository URL `git+https://github.com/DevilsDev/rag-pipeline-utils.git`,
  so `npm publish` has nothing to correct in any of the seven packages. A
  test runs `npm pkg fix` on each published package.json and fails if it
  would change anything.

- **DAG timeouts no longer keep the process alive.** A `DAGEngine` run (and
  so `AgenticPipeline`, which runs one) with a `timeout` left its timer
  pending after the run finished, holding the process open for up to the
  full timeout (60 seconds by default in `AgenticPipeline`). The timer is
  now cleared when the run settles.

- **The logger adds no process `exit` listener.** It now writes JSON to
  stdout synchronously instead of through pino's asynchronous stream, which
  registered an `exit` flush hook for every copy of the module; under Jest
  (a fresh copy per test file) these piled up into
  `MaxListenersExceededWarning`. Lines are also no longer lost on
  `process.exit()`. Pretty printing (`LOG_PRETTY=true`) is unchanged.

- **Units, fractions and times in the answer check.** A number with a unit
  is checked as a quantity, converted exactly within its kind (mass,
  length, durations from seconds to weeks, months and years): "2 kg"
  matches "2,000 grams" and "90 minutes" matches "one and a half hours",
  while "2 pounds" no longer passes against "2 kilograms", or "3 weeks"
  against "3 days". "Three quarters of", "half of" and "a third of" read
  as 75%, 50% and 33% (a bare "half" is not a number), "5 pm" and "9 to 5"
  match 17:00 and 9:00 to 17:00 when the source states clock times, and a
  footnote marker after a year ("1992.1 It ...") no longer hides the year.
  A month is not converted to days. A quantity in a unit the source doesn't
  state falls back to the plain number check, as before.

- **Two false alarms from the 3.6 clause rule:** a clause that continues
  the first clause's subject ("The drug lowered blood pressure but did not
  reduce mortality") now supports "The drug did not reduce mortality", and
  an opening framing clause ("Based on these results, ...") no longer fails
  a claim whose statement matches.
  On the project-written dev cases (`__tests__/fixtures/lexical-checks/`,
  the 3.7 ones committed before the change), correct claims passing went
  from 32/47 to 46/47 and real mismatches caught from 40/45 to 45/45 (51
  cases now, with the regression cases added later: 50/51 and 45/45).

  On the published sets, re-run from the cached Claude responses (see
  "3.6.0 and 3.7 compared" on the Benchmarks page): every SciFact citation
  claim the check flagged was already hand-reviewed, false alarms went from
  43 to 35 across five models with the 3 real problems still caught, and the
  citation benchmark's number mutations are caught as before. RAGTruth
  sentences wrongly flagged went from 1,474 to 1,467 and misses from 108 to
  109; HaluEval doesn't change. The first run on the frozen code found three
  regressions in Yelp answers (hours written "7:0-23:0", "up to 8 people"
  and "at 11 W ..." read as times, "seven days a week" as a duration the
  source doesn't state); they were fixed, with project-written cases first,
  and the sets were run once more.

### Internal

- The test suite exits on its own: no forced worker exit, no
  `MaxListenersExceededWarning`, and no fake-timer warnings from the plugin
  hub tests.

## [3.6.0] - 2026-11-05

A minor release with no breaking changes, about getting started and fewer
false alarms. `npm create rag-pipeline` scaffolds a working app with
Next.js and the AI SDK, Mastra or Cloudflare Workers. `PineconeRetriever`
adds Pinecone, on both its document and vector indexes. The main entry
now works in a deployed Cloudflare Worker: on 3.2.0 to 3.5.0 it failed
there, so if you deploy to Workers, upgrade. The lexical answer check
raises fewer false alarms (hand-reviewed on the SciFact citations: 78 to
43, with every real problem still caught), so grounding verdicts can
change: re-save the report you compare against with `rag-pipeline eval
--baseline`. The MCP server is listed in the official MCP Registry.

### Added

- **`PineconeRetriever`**: a Pinecone serverless index as a vector store,
  over the REST API with the built-in `fetch` (no client package; on the
  edge build too). It works with both kinds of index, read from the index
  description: document indexes (what Pinecone creates now) through the
  Documents API, and vector indexes through the vectors API; an index that
  embeds text itself is refused with the reason. It owns a namespace, keeps
  content and metadata in Pinecone's flat metadata, and waits for its own
  writes to be indexed before reading, using Pinecone's log sequence
  numbers, so a query right after `store()` sees them. It has the CLI's
  `size`, `list` and `removeBySource`, and `.ragrc.json` takes
  `"name": "pinecone"` (the key only from `PINECONE_API_KEY`). It passes
  the retriever contract against an eventually consistent in-memory
  Pinecone of both kinds in CI, and against real indexes of both kinds;
  `examples/openai-pinecone` uses it instead of its own adapter.
- **Starter templates: `npm create rag-pipeline`** (the new
  `create-rag-pipeline` package). `--template next` is a Next.js app with
  any AI SDK model wrapped in `groundingMiddleware`; `mastra` is a Mastra
  agent with a document-search tool, the groundedness scorer and
  guardrails; `workers` is a Cloudflare Worker on the `/edge` build, with
  streaming. Each answers from a folder of documents, returns its sources
  and a grounding check, and runs without an API key, returning the
  matching passages. CI scaffolds, builds and runs each one against the
  current build (`npm run test:templates`); `--live` runs them with Claude.
- **An MCP Registry entry for `@devilsdev/rag-mcp-server`**
  (`packages/rag-mcp-server/server.json`, `io.github.DevilsDev/rag-mcp-server`),
  kept at the release version by `npm version`, for `mcp-publisher publish`.

- **Consumer journeys** (`npm run test:consumer`): eleven developer journeys
  against the packed package and the live Claude API, run before a
  release (they found the API-key leak fixed in 3.5.0).
- **A record of the project's Claude API use**: the live suite and the
  journeys log each call's usage (no content), and `npm run claude:usage`
  builds the "Claude API calls behind these numbers" tables on the
  Benchmarks page from those ledgers and the benchmarks' response cache.

### Changed

- **Grounding verdicts can change** for `checkAnswer`, `verifyCitations`,
  `CitationTracker`, `PostGenerationGuard` and the LLM judge's failure
  classification, because of the fixes below. Re-save the report you pass
  to `rag-pipeline eval --baseline` (run once with `--output`) after
  upgrading, so the regression gate compares like with like.

### Fixed

- **The main entry in a deployed Cloudflare Worker** (broken since 3.2.0).
  Installed from npm, `import ... from "@devilsdev/rag-pipeline-utils"`
  crashed when the Worker started (`index.mjs` loads the CommonJS build
  with `createRequire`, which workerd can't do), and a project without
  `openai` or `@opentelemetry/api` failed to bundle. The package now
  points Wrangler at the CommonJS build (a `workerd` export condition, in
  the scoped packages too), and those optional peers are required so a
  bundle without them builds. CI aliased the package to its CommonJS build
  in a checkout that has both peers, which hid both; `test/edge` now also
  installs the packed tarballs into a project of its own and runs the
  example from there. On 3.2.0 to 3.5.0, import
  `@devilsdev/rag-pipeline-utils/edge` in Workers instead.

- **Fewer lexical false alarms** (found by the Claude benchmarks). On the
  project-written dev cases (`__tests__/fixtures/lexical-checks/`,
  committed before the change), correct claims passing went from 12/37
  to 27/37 and real mismatches caught from 23/36 to 32/36 (78 cases now,
  with the identifier and new-pattern cases added later: 28/40 and 35/39):

  - a negation in a clause the claim leaves out ("binds to the receptor
    but does not activate it" supports "binds to the receptor") no longer
    fails the claim;
  - a sentence with two negated clauses ("the trial was not blinded, and it
    did not report side effects") is no longer read as positive, and
    "nunca ... ni" counts once;
  - reference numbers ("Document 3", "Table 2") are no longer compared as
    facts, and identifiers ("kinesin-8", "IL-2") are compared whole;
  - month names and numeric dates match ("12 May 2019" vs "12/05/2019" or
    "2019-05-12");
  - German, Spanish and French negation words count;
  - and mismatches the check used to miss: a negated clause in a sentence
    whose other clause matches, and a wrong month.

  On the published sets, re-run from the cached Claude responses (see
  "3.5.0 and 3.6 compared" on the Benchmarks page): RAGTruth sentences
  wrongly flagged fell from 1,633 to 1,474 (misses 107 to 108), and with a
  Claude judge by about a quarter, with a few more misses; answer-level
  scores barely move (RAGTruth F1 0.691 to 0.688, HaluEval precision 0.861
  to 0.887 with recall 0.544 to 0.536), because an answer stays flagged
  while any of its sentences is. Hand review of every SciFact citation
  claim flagged: false alarms 78 to 43 across five models, real problems
  caught 3 to 3. The first run on the frozen code found identifiers
  passing with a different number ("IL-2" for "IL-3"); that was fixed, with
  project-written cases first, and the sets were run once more.

  New false alarms from the clause rule, found by that review: a claim
  whose subject the source names only in its other, positive clause
  ("the drug was not better than the combined therapy" against "the drug
  was better than placebo, but was not better than the combined
  therapy"), and a claim whose framing clause ("Based on these results,
  ...") has no negation. Still missed: unit conversion ("2 kg" vs "2,000
  grams") and the same number with a different unit, "three quarters" vs
  75%, 12- vs 24-hour times, and a footnote marker glued to a year.

## [3.5.0] - 2026-11-05

A minor release with no breaking changes, about checks you can measure and
see, and a security fix: upgrade if you use `AnthropicConnector`,
`CohereConnector` or `OllamaConnector`, whose errors carried the API key.
The guards take your own injection and PII detectors, and
`rag-pipeline eval-guardrails` measures them; the built-in patterns' precision
and recall are published on public test sets, low recall included.
Evaluation scores become OpenTelemetry events on the spans they judge and
Langfuse scores. `verifyCitations()` checks that the passages Claude or
OpenAI file search cite support the sentences citing them.
`AnthropicConnector` works with current Claude models: on 3.4.0 the judge
failed on all of them but Haiku 4.5, and `generate()` could return
`undefined`. One telemetry change follows the GenAI conventions: the
retrieval span is now named `retrieval`.

### Security

- **Connector errors no longer carry the API key.** `AnthropicConnector`,
  `CohereConnector` and `OllamaConnector` rethrew axios errors, which keep
  the request config, headers included: `console.error(err)` or a logger
  that serializes errors printed the key (`x-api-key` or the bearer token)
  for any failed call, such as a wrong key, an unknown model or a network
  error, including from `checkAnswer({ judge })`. Errors are now plain
  `Error`s with `status`, `code` and `response: { status, statusText,
headers, data }` and no request config; a streamed request's error body
  is read and the stream dropped. The message now includes the API's own
  explanation: `Anthropic API error 401: authentication_error: invalid
x-api-key` instead of `Request failed with status code 401`. Found by
  the consumer journeys. `OpenAIConnector` uses the OpenAI SDK, whose
  errors don't carry the key.

### Added

- **Claude benchmarks** on the Benchmarks page: `checkAnswer` on RAGTruth
  (a balanced sample for five Claude models as the judge, the full test
  split for three), HaluEval, three runs to measure run-to-run variation
  and 136 project-written edge cases (`benchmarks/judge.js`,
  `benchmarks/judge-more.js`); `verifyCitations` on Claude's own citations
  over SciFact abstracts, with a hand review, mutations and 48 edge cases
  (`benchmarks/claude-citations.js`); and answer latency through
  `createRagPipeline` (`benchmarks/claude-latency.js`). Every API response
  is cached, so the tables rebuild without calling the API.

- **Pluggable guard detectors.** `PreRetrievalGuard`, `RetrievalGuard`
  and `PostGenerationGuard` take `detectors`: objects `{ name, kind:
'injection' | 'pii', detect(text, context) }`, such as an
  injection classifier or a PII service, run with the built-in patterns or, with
  `builtIn: false`, instead of them. Async detectors run through the new
  `checkAsync()` and `filterAsync()`, which `GuardrailsPipeline`,
  `groundingMiddleware` and `createMastraGuardrails` (`injection: {
detectors }`, `piiDetectors`) now use; the sync `check()` and
  `filter()` throw a `TypeError` for an async detector instead of
  skipping it. A detector that throws blocks by default
  (`onDetectorError: 'skip'` to ignore it), and each gets the request's
  `AbortSignal` in `context.signal` (`checkAsync(text, { signal })`;
  `GuardrailsPipeline` and the middleware pass theirs). `RetrievalGuard`
  runs detectors in its injection scan, so it requires
  `detectInjection: true` with them. What a PII detector finds is
  redacted from the answer and from text copied from it (citations,
  evaluation details, the middleware's report); the matched text stays
  out of the guard result's JSON, and `detectedText(result)` passes it to
  `redact(text, matches)`. `patternInjectionDetector()` and
  `patternPIIDetector()` are the built-in checks as detectors, and
  `runContractTests("detector", ...)` checks your own. Without
  `detectors`, every guard returns what it did before.
- **Measured guardrails.** `rag-pipeline eval-guardrails <cases.jsonl>`
  runs injection and PII detectors over labelled cases (`{ kind, text,
flagged }`, or PII `spans` scored by overlap) and reports precision,
  recall, F1, the confusion counts and a 95% interval per detector and
  per tag, as JSON (`--output`) and Markdown or HTML (`--report`). It
  loads your detectors with `--detectors <module>`, and exits 1 when a
  detector throws or a `--min detector.metric=value` is not met. From
  code: `evaluateDetectors()`, `detectorVerdict()` and
  `renderDetectorReport()`. The Benchmarks page publishes the numbers
  for the built-in patterns and the
  `protectai/deberta-v3-base-prompt-injection-v2` classifier on the
  deepset/prompt-injections and jackhhao/jailbreak-classification test
  splits, Gretel's synthetic PII documents and a new pack of RAG attack
  fixtures (`benchmarks/guardrails.js`, run in the Benchmarks workflow).
  The patterns miss most injections, which is the case for a detector.
  `RetrievalGuard`'s ACL filter gets correctness tests over every
  combination of restriction and permissions.
- **Scores in OpenTelemetry and Langfuse.** With `telemetry` on and
  `evaluate` or `citations` in a run, each score is emitted as a
  `gen_ai.evaluation.result` event (a log record, per the GenAI semantic
  conventions), parented to the span it judges: `chat` for faithfulness,
  relevance, groundedness and `citationCoverage`, `retrieval` for context
  precision and recall. Events use the logs API of `@opentelemetry/api`
  1.10+; with SDKs that register their LoggerProvider through
  `@opentelemetry/api-logs`, pass it as `telemetry: { logs }` (or a
  `{ logger }`). There is no new dependency, and without a logs API the
  events are skipped. The run result carries its ids in
  `result.telemetry` (`traceId`, `spanId`, `spans.retrieval`,
  `spans.generation`), and `toLangfuseScores(result)` turns its scores
  (or a `checkAnswer()` result's) into `langfuse.score.create()` objects
  attached to the trace and the observation each judges; without a trace
  id they are Langfuse experiment evaluations. `evaluationScores(result)`
  returns them as a plain list. Langfuse is not a dependency.
- **Verify provider citations.** `fromAnthropicCitations(message, {
documents })` and `fromOpenAIFileCitations(response)` normalise the
  citations of a Claude message (every citation type carries
  `cited_text`) or an OpenAI Responses API response with file search
  (the passages come from `file_search_call.results`, which need
  `include: ["file_search_call.results"]`), and `verifyCitations()`
  checks each claim against the passages it cites with `checkAnswer`'s
  overlap, number and negation checks and the optional judge, which may
  only name a passage the claim cites. It reports `verified`, each
  claim's verdict (`supported`, `unsupported` or `unverifiable`) and
  reason, each citation's score, and the sentences no citation covers.

### Changed

- The retrieval span is named `retrieval` with kind internal, as the
  GenAI conventions define it (it was `retrieval <data source>`, kind
  client). The data source is still in `gen_ai.data_source.id`. Only
  pgvector and Qdrant spans change name; dashboards that match on the old
  name need updating.

### Fixed

- **TypeScript with `@types/node` 25 or later.** The generated
  declarations said `extends EventEmitter<[never]>` (48 files), which
  `@types/node` 25+ rejects (TS2344), so a strict project without
  `skipLibCheck` didn't compile. They now say `extends EventEmitter`, and
  the pack smoke test also compiles against the latest `@types/node`.
- **`CostTracker` estimates input tokens from everything the model reads**
  (the query, the retrieved passages and the prompt around them) when a
  result carries no usage; it counted only the query, about 25 times too
  few on a three-passage run. `result.cost.tokensEstimated` says when the
  counts are estimated, and `result.cost.requestedModel` gives the model
  the run asked for next to `model`, the price-table entry
  (`claude-haiku-4-5` is priced as `claude-haiku-4.5`).
- A strict `GuardrailsPipeline` block says why: `error` is
  `"Post-generation guard flagged output: PII detected (email): 1
occurrence(s); ..."` (the same start as before, then the guard's issues,
  which name kinds and counts, never the PII).

- **`AnthropicConnector` works with current Claude models** (found by the
  Claude benchmarks, confirmed live):
  - Claude 4.7 and later reject any temperature but the default with
    HTTP 400. The LLM judge asks for temperature 0, so `checkAnswer`,
    `verifyCitations` and the middleware's `judge` failed on Haiku 5.5,
    Sonnet 5.5 (the connector's default), Opus 5.5 and Fable 5.1. A request
    a model rejects for `temperature` is now sent again without it, once
    per model, with a `RAG_ANTHROPIC_TEMPERATURE` warning.
  - `generate()` returned `content[0].text`, which is `undefined` when the
    model thinks first (`[thinking, text]`, most replies from Haiku 5.5 and
    Opus 5.5) and threw a `TypeError` on a refusal. It now returns every
    text block, and a reply with no text rejects with `code:
"MODEL_REFUSED"` or `"NO_TEXT"` and a message that says why.
  - `generateWithUsage(query, context, options)` resolves `{ text, usage
}`; the judge uses it when an LLM has it, so `check.judge.usage` is
    filled with Claude. `generate()` still resolves a string.
- `verifyCitations` reports `refused: true` (and is never `verified`)
  for a Claude message with `stop_reason: "refusal"`;
  `fromAnthropicCitations` passes the `stopReason` through.
- `CostCalculator`, `CostTracker` and `createModelRouter` price Claude
  Haiku 5.5 ($0.10 / $0.50 per million input / output tokens, prompts up
  to 100k tokens) and Claude Fable 5.1 ($10 / $50); they were reported as
  costing 0, with a warning. Found by the live Claude tests.
- `@devilsdev/rag-mcp-server`: its package.json is in the form npm
  publishes (`bin` without `./`, a `git+https` repository URL), so
  publishing no longer prints "npm auto-corrected some errors".

### Documentation

- The README's LLM quick start starts with Claude (`AnthropicConnector`
  with `LocalEmbedder`, since Anthropic has no embeddings API), then
  OpenAI; the guardrails use case says that `strict: true` blocks rather
  than redacts; the Usage page explains the optional result fields in
  TypeScript; the middleware example defines its retriever and embedder;
  Observability gives a local in-memory setup and which OpenTelemetry
  line has the logs API. From the consumer journeys.

## [3.4.0] - 2026-11-04

A minor release with no breaking changes. An optional LLM judge closes
the paraphrase gap in the answer check without giving up its guarantees:
it only sees sentences that failed for lack of shared words, and it never
overturns a wrong number or a negation. `@devilsdev/rag-mcp-server` serves
a folder of documents to Claude and other MCP clients, with search and
answer checks, offline. The npm page gets a short README of its own.

### Added

- **Opt-in LLM judge for paraphrases.** `checkAnswer({ ..., judge: llm })`
  asks any LLM with this library's `generate()` contract to rule on the
  sentences the lexical check failed for lack of word overlap, such as a
  correct paraphrase, in one call per answer. The deterministic check runs
  first and stays the default: without `judge` the result and its shape
  are unchanged. The judge never overturns a sentence that failed because
  a number doesn't match its source or because it is negated where its
  source is not, and a "supported" verdict counts only when it names a
  source that passes the number and negation checks against the sentence.
  Sources and sentences go to the judge as delimited, untrusted data;
  output that isn't the expected JSON verdicts keeps a sentence
  unsupported. `check.judge` lists a verdict per sentence (`verdict`,
  `sourceId`, `reason`, `lexicalReason`, `decidedBy: "lexical" | "judge"`),
  the number of calls and, when the LLM result carries `usage`, the summed
  token usage; `grounded`, `groundedness` and `unsupported` combine both
  checks. `PipelineEvaluator`, the CLI, the test matchers and the Mastra
  scorers stay deterministic.
- **The LLM judge in the AI SDK middleware.** `groundingMiddleware({
retriever, judge })` passes `judge` to the answer check, and the report
  in `providerMetadata.ragPipeline` gains `judge` (the verdicts, calls and
  usage), for `generateText` and `streamText`. A judge that throws, such as
  on a rate limit, doesn't fail the call: the answer is returned, its
  sentences stay unsupported and `judge.error` says why. With the
  post-generation guard, PII is redacted from the verdicts too. Give the
  judge the base model, not the wrapped one. A judge for the CLI is not in
  this release.
- `@devilsdev/rag-mcp-server`, an installable MCP server:
  `npx @devilsdev/rag-mcp-server ./docs` indexes the Markdown, HTML, CSV
  and text files in a folder with the offline TF-IDF embedder and serves
  two tools over stdio. `search_documents({ query, topK? })` returns
  passages with id, source, score and text;
  `check_answer({ answer, question?, sources? })` runs `checkAnswer`
  against the sources given,
  or against passages retrieved for the question and answer, and returns
  `grounded`, `groundedness`, the unsupported sentences and citations.
  Options: `--top-k` and `--embedder local`. It depends on
  `@devilsdev/rag-core`, `-connectors` and `-eval`, versioned in lockstep;
  the MCP SDK is not a dependency of the main package. The release
  workflow publishes it after the main package. `examples/mcp-server`
  stays as the starting point for building your own server.

### Documentation

- **A short README for npm.** The package page on npmjs.com now shows a
  page of about 110 lines: what the library does, `checkAnswer`, an offline
  pipeline, what's included, the packages and links. The full README moved
  to `.github/README.md`, which GitHub shows on the repository page, so
  GitHub is unchanged. Both READMEs' examples run in the docs tests, and
  both keep absolute links.
- **Run the README use cases on StackBlitz.** Ten of the README's use
  cases link to a script in `examples/use-cases` that opens and runs on
  StackBlitz with no install or API key: six are the README's code as is,
  and the AI SDK, guardrails, token budget and timeout examples use a mock
  or stand-in model. `check-your-answer.js` checks an answer and sources
  you paste in. A test runs every script and fails when one drifts from
  its README block. Multi-part questions and fully local runs need a real
  model, so they have no link.
- Roadmap: a growth goal of 10,000 npm downloads a month by May 2027,
  with the baseline, how progress is measured, the reasons to choose the
  library in the order to lead with them, a three-phase plan, and a row
  for each new adoption item (integration listings, StackBlitz links, a
  testing guide, observability recipes, template galleries, a monthly
  review).

## [3.3.0] - 2026-11-04

A minor release with no breaking changes. Grounding now catches answers
that negate their source, and the checks come to the tools you already
use: `groundingMiddleware` for the Vercel AI SDK, `toBeGroundedIn` and
other matchers for Jest and Vitest, and scorers and a guardrails
processor for Mastra. The comparison drops LlamaIndex.TS, which is
deprecated, and adds a guide for moving off it.

### Added

- **Mastra adapters.** `createMastraScorer({ createScorer, metric })` turns
  groundedness, faithfulness, context precision or context recall into a
  Mastra scorer that makes no model calls; by default it scores against
  what the agent's tool calls returned. `createMastraGuardrails()` is a
  Mastra processor that aborts the run on prompt injection in the user's
  message and redacts PII from the answer (or aborts, with
  `pii: "block"`). Mastra is not a dependency.

- **`groundingMiddleware`** for the Vercel AI SDK: wrap any model with
  `wrapLanguageModel({ model, middleware: groundingMiddleware({ retriever }) })`
  and each `generateText` or `streamText` call retrieves passages for the
  last user message (embedder, retriever, reranker, `topK`,
  `maxContextTokens`), gives them to the model as untrusted reference data,
  checks the answer with `checkAnswer` and returns the report as
  `providerMetadata.ragPipeline` and the passages as `sources`. The
  pre-retrieval, retrieval (ACL, injection in documents) and
  post-generation (PII) guards are options; with `strict`, a flagged query
  or answer throws `GroundingBlockedError`. Per-request `query`, `topK` and
  ACL `context` go in `providerOptions.ragPipeline`. Tested against AI SDK 6
  and 7; the AI SDK is not a dependency.

- **Matchers for Jest and Vitest** in `/testing`: `expect.extend(ragMatchers)`
  adds `toBeGroundedIn(sources?)`, `toCite(ids, sources?)` and
  `toContainNoPII()`. They take an answer or a `pipeline.run()` result
  (whose `results` are the default sources), read sources in every shape
  `checkAnswer` accepts, and list the unsupported sentences, missing
  citations or PII found when they fail.

### Fixed

- **Grounding ignored negation.** `checkAnswer`, `CitationTracker`,
  `computeFaithfulness`, `computeContextRecall` and the post-generation
  guard grounded "Full-time employees never receive paid vacation" against
  a source saying they receive twenty days, because the negation was one
  word among many. A sentence that is negated where the closest sentence of
  its source is not, or the reverse, now scores below 0.4 and is not
  grounded. The check is exported as `checkPolarityConsistency`. It looks
  for negation words, so a source that negates in other words ("contractors
  are excluded") no longer supports a negated sentence, and answers can
  score lower than before.

### Security

- Dev, docs-site and edge-test dependencies updated (lockfile refresh,
  `sharp` ^0.35.5, and npm `overrides` for `serialize-javascript`, `uuid`,
  `minimatch`, `undici`), which closes 88 of the open Dependabot alerts. The
  published package is unaffected: its `dependencies` ranges did not change and
  `npm audit --omit=dev` still reports 0 vulnerabilities.

### Documentation

- Comparison: LlamaIndex.TS is marked deprecated (its repository is
  archived), and Mastra and the Vercel AI SDK are compared, with how to use
  them together with this library, in the README, on the Comparison page
  and on the docs homepage. A new page, "Coming from LlamaIndex.TS", maps
  its documents, indexes, query engines, rerankers and evaluators to this
  library. The README mentions the retrieval guard's scan of retrieved
  documents for injection (`detectInjection`).
- README: the comparison table mentions the scoped packages, the `run()`
  result shape includes `route` and `timing`, and the examples list
  includes the Cloudflare Worker and the MCP server.
- Issue templates for bug reports, feature requests and plugin
  submissions, links to Discussions and the security policy for questions
  and vulnerabilities, a pull request checklist that replaces the old
  release-only one, and a Community plugins section on the Plugins page.
- Roadmap: the 3.3 and 3.4 plan (`.github/PLAN-3.3.md`), based on a scan of
  comparable npm packages, with a row for each item.

## [3.2.0] - 2026-11-03

A minor release with no breaking changes. It adds OpenTelemetry spans,
time to first token, cost-aware model routing, Cloudflare Workers and a
`/edge` entry without Node.js APIs, and splits the library into four
packages (`@devilsdev/rag-core`, `-connectors`, `-eval`, `-guardrails`)
that this package re-exports. Installs are 15 MB smaller.

### Added

- **OpenTelemetry spans.** `createRagPipeline({ telemetry: true })`
  records each run as a `rag.pipeline.run` span with a child span per
  stage call (`embeddings <model>`, `retrieval <data source>`, `rerank`,
  `chat <model>`), nested under the caller's active span and named after
  the OpenTelemetry GenAI semantic conventions. Spans carry counts,
  durations, models, cache outcomes and packing; query text and documents
  only with `recordContent: true`. Failed stages, `{ success: false }`
  runs, timeouts and aborts set ERROR status, and streamed answers end
  their spans when the stream does. `@opentelemetry/api` is a new
  optional peer dependency (`>=1.0.0 <2`), loaded only when telemetry is
  configured; without it, `telemetry` fails at `createRagPipeline` with
  `MISSING_DEPENDENCY`.

- **An MCP server example** (`examples/mcp-server`): a `search_documents`
  tool for Claude Desktop, Claude Code and other MCP clients, served over
  stdio with the official MCP SDK. It searches the index `rag-pipeline
ingest` builds and returns passages with their sources, offline and
  without an API key; its test drives it through a real MCP client. The
  docs no longer describe `MCPServer` as plugging into MCP clients on its
  own: it builds tool definitions and handles calls, and needs a transport
  such as this example's.

- **Time to first token.** A streamed answer's done chunk carries
  `timing: { firstTokenMs, totalMs }`, measured from the call to `run()`,
  so the first-token time includes retrieval and reranking: the wait the
  user sees. Non-streamed results carry `timing: { totalMs }`. With
  `telemetry`, the `chat` span records `gen_ai.response.time_to_first_chunk`
  (seconds, the OpenTelemetry GenAI attribute) and the run span
  `rag.time_to_first_token_ms`. In the CLI, `query --streaming --trace`
  prints the first-token time and `ai benchmark --streaming` reports its
  p50 and p95 (`stages.firstToken` in `--json`). Code that compares whole
  chunks or results with deep equality will see the new `timing` field.

- **Cloudflare Workers.** The pipeline runs on Workers with the
  `nodejs_compat` flag: retrieval, generation and streaming, citations,
  evaluation, caching, `QdrantRetriever` and the Anthropic, Ollama and
  OpenAI connectors. A new `examples/cloudflare-worker` answers from
  bundled documents as JSON or server-sent events. CI runs it and a probe
  of the library in workerd, the Workers runtime, on every change
  (`test/edge`). See the new Cloudflare Workers deployment page for what
  doesn't work there (files, the CLI, the plugin sandbox) and for Vercel.

- **Cost-aware model routing.** `createModelRouter({ routes })` is an
  llm that sends each query to the cheapest model suited to it: a
  classifier (`classifyQuery` by default, or your own `classify`) puts the
  query in a class, and among the routes that handle that class it picks
  the lowest estimated cost for this query's prompt and expected answer.
  Prices come from `CostCalculator` or per-route `pricing`; a route with no
  price is an error rather than free. Runs report `route: { class, model,
estimatedCost }`, also on the stream's done chunk, as `rag.route.*`
  span attributes and in the `chat` span's name. `fallback: true` retries
  failures on the next cheapest route. `CostTracker` prices routed runs at
  the chosen model, and `CostCalculator` adds Claude Haiku 4.5 and Claude
  Opus 5.5 list prices.
- **Routing from `.ragrc.json`.** The `router` llm configures
  `createModelRouter` for the CLI: its `routes` are llm entries (`name`,
  `config`, `handles`, `model`, `pricing`), with `fallback` and
  `expectedOutputTokens`. `.ragrc.schema.json` describes it. `query --trace`
  prints the chosen model, class and estimated cost, `--json` adds `route`,
  and `--stats` prices the run at the chosen model.

- **`@devilsdev/rag-pipeline-utils/edge`.** The library without Node.js
  APIs, as one ES module, for Vercel Edge Functions, Cloudflare Workers
  without `nodejs_compat`, Deno and Netlify Edge Functions. It has the
  pipeline, connectors (Anthropic, Cohere, Ollama, the AI SDK adapter),
  `MemoryRetriever`, `QdrantRetriever`, routing, grounding, guardrails and
  evaluation; it leaves out files, `.ragrc.json`, `PgVectorRetriever`,
  `OpenAIConnector` and the CLI. Cache keys and Qdrant point ids are the
  same as on Node.js. CI runs it in workerd with no Node.js compatibility.
- **`telemetry: { api }`** passes the `@opentelemetry/api` module to
  `createRagPipeline`, for `/edge`, which cannot load it itself.

- **Scoped packages.** `@devilsdev/rag-core` (`createRagPipeline`,
  retrieval, reranking, caching, costs and routing),
  `@devilsdev/rag-connectors`, `@devilsdev/rag-eval` and
  `@devilsdev/rag-guardrails`, for installing only what you use: `rag-eval`
  alone installs about 6 MB. `@devilsdev/rag-pipeline-utils` depends on the
  four and re-exports them, so its objects are theirs (`instanceof` holds
  across them); its API does not change. All five release together, at
  the same version.

### Changed

- **A smaller install: 15 MB and 51 packages less.** The `rag-pipeline`
  CLI now runs from a bundle (`dist/cli.cjs`), like the library, so the
  package no longer ships `src/` (373 files to 165). The bundle includes
  the CLI's prompts, spinner, colours, tables and argument parser
  (`inquirer`, `ora`, `chalk`, `cli-table3`, `commander`), which are no
  longer installed as dependencies, and the unused `ajv-formats` is
  dropped: installing the package goes from 48 MB to 33 MB. The package
  itself stays about 3.4 MB unpacked. Their license notices ship in
  `dist/cli.cjs.LICENSES.txt`. Nothing changes for users: the package's
  `exports` map never allowed imports from `src/`, and every CLI command
  behaves the same.

### Fixed

- TypeScript: under `strict`, `MemoryRetriever`, `FileVectorStore`,
  `QdrantRetriever`, `PgVectorRetriever`, `ScoringReranker`,
  `EmbeddingReranker`, `CascadeReranker` and the new `createModelRouter`
  were rejected as `createRagPipeline` components, because their declared
  types disagreed with the plugin contracts. Their declarations now match
  (retrievers take an optional `queryVector`, rerankers return the
  documents they were given with `relevanceScore`), and the retriever
  contract's `store()` takes documents with a `vector`. Nothing changes at
  runtime.
- `AnthropicConnector.generateStream` and `OllamaConnector.generateStream`
  decode streamed bytes as UTF-8 across chunk boundaries, so a character
  split between two network chunks is no longer garbled; they also read
  web `ReadableStream` bodies, which on Workers previously streamed
  nothing.
- `QdrantRetriever` calls the global `fetch` correctly on Workers, which
  rejected it with "Illegal invocation".
- The optional `openai` and `@opentelemetry/api` packages load inside
  bundles (Wrangler, esbuild, webpack). The `require.resolve` check used
  before reported them missing there even when they were bundled. A module
  missing inside them is still reported as is.
- A run with `citations` no longer fails when the model returns an empty
  answer: citations are skipped, as for a retrieval-only run.

## [3.1.1] - 2026-10-31

A patch for the npm package page. No code changes.

### Changed

- **The README opens with the install command and a runnable example**,
  followed by "Why this library", whose points now include the evaluation
  CLI and Action, the PostgreSQL/pgvector and Qdrant stores, contract
  tests and context packing. The optional peer dependencies are listed
  under Installation, and the capabilities and comparison tables cover
  3.1.
- **Every README link is absolute**, so links to SEMVER.md, CHANGELOG.md,
  SECURITY.md, LICENSE, the examples and the contributing guide work on
  npmjs.com. A test keeps links absolute, images on https and in-page
  anchors pointing at headings.
- **The README's images are pinned to the release in the published
  package.** On GitHub they still load from `main`; `npm pack` rewrites
  them to the version's tag and restores them afterwards, so each
  version's npm page shows its own images.
- **The banner says Node.js ≥ 22** (it said 18).
- `package.json`: `homepage` is the documentation site (it was the GitHub
  README), and the keywords add pgvector, qdrant, vector-database,
  rag-evaluation, llm-evaluation and context-window.

## [3.1.0] - 2026-10-31

Two additions for building on the library; no breaking changes.

### Added

- **Contract tests for plugins.** `runContractTests(type, factory)` from
  `@devilsdev/rag-pipeline-utils/testing` registers tests for the
  behaviour `createRagPipeline` relies on from a loader, embedder,
  retriever, reranker or LLM: return types and shapes, vector lengths,
  ranking and `topK`, streaming chunks, and one query through a real
  pipeline. The checks use `node:assert`, so they run in Jest, Vitest,
  Mocha or `node:test` (pass `{ describe, it }` where they aren't
  globals). `checkContract` runs the same checks without a test framework
  and returns a report. Options: `registry` (also require register()'s
  metadata), `setup` (load test documents into a retriever without
  `store()`) and `name`.
- **Context packing to a token budget.** `run({ options: {
maxContextTokens } })` fits the documents the LLM sees into a token
  budget, after filtering and reranking: it keeps the best-ranked
  documents that fit, skipping ones that don't, and cuts the top document
  at a word boundary when it alone is too long. `result.results` is then
  the packed list (so citations and evaluation score what the model saw)
  and `result.packing` lists what was kept, dropped and cut; a stream's
  last chunk carries it too. `countTokens` plugs in a real tokenizer
  (default: about four characters per token). The same logic is exported
  as `packContext(documents, { maxTokens, countTokens, truncate })`. Cut
  documents are copies, so cached retrieval results stay whole.

## [3.0.2] - 2026-10-31

### Security

- **`csv-parse` ^7.0.3** (was `^5.6.0`), for
  [GHSA-8cw4-87c7-c6xx](https://github.com/advisories/GHSA-8cw4-87c7-c6xx),
  prototype replacement through the `columns` option, which the CSV
  loader uses. With the loader's options CSV values are strings, so a
  `__proto__` column header could not replace a prototype; it only dropped
  that column from the indexed text, which 3.0.2 keeps. The loader's
  output is otherwise unchanged, and `npm audit --omit=dev` reports no
  vulnerabilities.

### Changed

- **The README shows `rag-pipeline eval` in a recorded demo**: a test set
  passes, then a change that makes answers stop using the documents fails
  against the saved baseline and exits 1.
- Repository files (not part of the npm package):
  - The root `Dockerfile`'s default stage is now an image of the
    `rag-pipeline` CLI. It used to run `--help` behind a health check on a port nothing
    served, and its label said Apache-2.0; the project is MIT.
  - `deployment/kubernetes` and `deployment/helm` deploy your image of
    `examples/fastify-rag-demo` instead of an image that was never
    published, and the Helm chart has templates. See
    `deployment/README.md`.
  - The unused 2025 React dashboard in `public/` and its `server.js` are
    removed, and build-time dependencies of the docs site are updated
    (tinypool, minimatch, yaml, qs).

## [3.0.1] - 2026-10-30

A patch for problems found while auditing the documentation against
3.0.0. No API changes.

### Security

- **`PluginHub` and `PluginCertification` sent requests to an unregistered
  domain by default.** Without a `registryUrl` they used
  `https://registry.rag-pipeline.dev`, a domain the project doesn't control
  (`rag-pipeline.dev` was not registered when checked on 2026-10-30), so
  whoever registered it would receive their requests: `PluginHub` attached
  `RAG_PLUGIN_HUB_API_KEY` as a Bearer token and posted usage analytics
  (search queries, plugin ids) once a minute whenever there were any, and `PluginCertification`
  posted certification submissions. There is no default registry now: pass
  `registryUrl` or set `RAG_PLUGIN_REGISTRY`, as the `rag-pipeline hub` CLI
  already required. Without one, requests reject with
  `NO_PLUGIN_REGISTRY` and nothing is sent. Certificate and badge links are
  built from the configured registry.

### Fixed

- **`AuditLogger.verifyIntegrity()` could check no logs and still report
  `verified: true`.** Daily files are named by their UTC date, but the
  files in a date range were found by stepping one local day at a time
  from 1970. In timezones ahead of UTC with daylight saving the steps
  drifted onto the previous UTC day, so today's file was never opened.
  `queryLogs()` used the same code and could miss records. Files are now
  matched by their UTC date from a directory listing, which also replaces
  about 20,000 file checks per call.
- **`AnthropicConnector` failed with its default settings.** Its default
  model, `claude-3-5-sonnet-20241022`, was retired by Anthropic on
  2025-10-28. The default is now `claude-sonnet-5-5`, Anthropic's listed
  replacement. Claude 4.7 and later models accept only the API's default
  temperature, so the connector's default `temperature` is now that value
  (1) and is left out of the request; an explicit `temperature` is still
  sent. Answers were sampled at 0.7 before; pass `temperature: 0.7` to keep
  that on models that accept it. `CostCalculator` prices
  `claude-sonnet-5-5`.
- **`new PluginSandbox()` threw `PluginSignatureVerifier is not a
constructor`** (experimental). It constructs again; `execute()` is still
  not functional.
- **`wrapError` left `{reason}` in messages.** Templates such as
  `PIPELINE_EXECUTION_FAILED` end in `{reason}`; it is now filled from the
  wrapped error's message unless the context gives one.
- `PluginHub`'s `User-Agent` reported version 2.1.8; it now reports the
  installed version.

## [3.0.0] - 2026-10-30

A major release that removes what 2.x deprecated and changes the runtime
requirements. The pipeline API, plugin contracts, configuration files and
CLI commands are unchanged. See
[Upgrading to v3.0.0](https://devilsdev.github.io/rag-pipeline-utils/docs/Migration#upgrading-to-v300)
for the steps.

### Changed

- **Breaking: Node.js 22 or later is required** (`engines.node >= 22`).
  Node 18 and 20 have reached end of life; CI tests Node 22 and 24. Stay
  on 2.x to run on Node 18 or 20.
- **`PluginSandbox` needs `isolated-vm` 6 or later** (the optional peer
  dependency was `>=5.0.0`). isolated-vm 5 doesn't build on Node 24.
- **The `openai` SDK is now 7.x** (was `^4.93`). `OpenAIConnector`'s
  options and results are unchanged. openai 7 uses Node's built-in `fetch`
  and has no dependencies of its own, so 11 packages leave the install
  tree.
- **Breaking: `openai` is an optional peer dependency.** Install it
  yourself to use `OpenAIConnector`: `npm install openai` (4.93 or later;
  CI tests 7.x). Without it, the connector's methods reject with code
  `MISSING_DEPENDENCY` and an install hint, and `rag-pipeline init` with
  the openai template prints the install step. A clean install drops from
  58 MB and 188 packages (2.7.1) to 47 MB and 172 packages. Optional peers
  are now always left out of the bundle.

### Removed

- **Breaking: the experimental classes are no longer exported from the
  main entry.** Import them from `@devilsdev/rag-pipeline-utils/experimental`
  instead, as 2.5.0 to 2.7.x already allowed: `ModelTrainingOrchestrator`,
  `FederatedLearningCoordinator`, `MultiModalProcessor`,
  `AdaptiveRetrievalEngine`, `SSOManager`, `SAMLProvider`, `OAuth2Provider`,
  `ActiveDirectoryProvider`, `OIDCProvider`, `TenantManager`,
  `ResourceMonitor`, `DataGovernanceManager` / `DataGovernance`,
  `PluginSandbox` and `PluginCertification`. Their `RAG_DEP_*` deprecation
  warnings are gone with them, and importing the package no longer loads
  these modules. Their pages in the generated API reference are removed;
  [Experimental modules](https://devilsdev.github.io/rag-pipeline-utils/docs/Experimental)
  describes them.
- **Breaking (TypeScript only): the type declarations deprecated in 2.7.0
  are removed.** `LoadConfigOptions`, `LLMResponse`, `DAGNode`, `DAGOptions`,
  `ErrorFormatter`, `EvalResult` and `Document.embedding` didn't describe
  what the code reads or returns. Use a path for `loadConfig`, return the
  answer text from `generate()`, store embeddings as `Document.vector`, and
  see the `DAG`, `createError` / `wrapError` and `evaluateRagDataset`
  declarations.

### Fixed

- **Connector retries missed network failures.** The openai SDK's
  connection errors keep `name: "Error"`, so `APIConnectionError` and
  `APIConnectionTimeoutError` were never retried; with openai 7 a refused
  connection wasn't retried either, because the socket error code sits one
  level deeper in `error.cause`. `isRetryableError` now matches the error
  class and walks the cause chain.

## [2.7.1] - 2026-10-30

### Fixed

- **`metrics.MetricsRegistry`'s `getOrCreateCounter`, `getOrCreateHistogram`
  and `getOrCreateGauge` returned a metric of another type** when its name
  was taken, so a later call such as `.inc()` failed far from the cause.
  They now throw a `TypeError` naming the name and both types.
- **`pipelineMetrics` lost errors and could misreport active operations.**
  `recordError` counted only the types `plugin` and `stage` in
  `errors.total` and `errors.byType`; every type is now counted.
  `operationsActive` is now a `Gauge`, so it goes down with `dec()`.
- **An empty `Histogram`'s `getStatistics()` reported `min: Infinity` and
  `max: -Infinity`**; they are now `null`, which is also what JSON showed.
- **`createError` gave 14 error codes the "unknown error" message**, among
  them `NETWORK_TIMEOUT`, `FS_READ_ERROR`, `DAG_EXECUTION_FAILED` and
  `AUTH_INSUFFICIENT_PERMISSIONS`. Every code now has its own message and
  suggestions, and a suggestion whose placeholder has no value in the
  context is left out rather than shown as `{name}`.
- `eventLogger.EventTypes` and `EventSeverity` now include `STAGE_END`,
  `MEMORY_WARNING` and `WARN`, the values `PipelineEventLogger` already
  records. The recorded values don't change.

## [2.7.0] - 2026-10-30

### Added

- **`validateDataset(dataset, { requireExpected, requireSourceIds })`**
  checks an evaluation test set before it runs and reports every problem
  with its case index, id and field, without throwing. A dataset is an
  array of `{ prompt, expected, sourceIds, id, tags }` cases or
  `{ cases: [...] }`; `question` and `referenceAnswer` are accepted as
  aliases, and the `{ prompt, expected }` shape `evaluateRagDataset` reads
  is valid unchanged. Valid datasets come back normalised in `cases`.
- **`runEvaluation(dataset, pipeline)`** runs every case with citations and
  evaluation on and returns a JSON report: per-case answers, retrieved ids,
  scores (faithfulness, relevance, context precision and recall,
  groundedness, citation coverage, and `sourceRecall` against the case's
  `sourceIds`) and per-metric means. Failed cases are recorded, not thrown;
  options for `concurrency`, a per-case `timeout`, `signal` and `onCase`.
  Reports record the `libraryVersion`, and `compareConfigurations` warns
  when two runs used different versions, since scoring can change between
  releases.
- **`compareConfigurations(dataset, { baseline, candidate })`** compares two
  runs, where each side is a pipeline or a saved report, and reports
  `regressed`, per-metric deltas, and the cases that now fail or dropped by
  more than `caseTolerance`. `tolerance` (default 0.02) sets the allowed
  drop in a metric's mean.
- **`generateSyntheticDataset(documents, { llm, count })`** drafts a test set:
  an LLM writes question and answer pairs about one document at a time, and
  each case records the document in `sourceIds`. Answers their document
  doesn't support (by `computeFaithfulness`), repeated questions, malformed
  replies and short documents are skipped and listed with a reason. Cases
  are tagged `synthetic` and marked `reviewed: false`.
- **`rag-pipeline generate-dataset --output <file>`** does the same from the
  index with the configured `llm`, and won't overwrite a file without
  `--force`.
- **`PgVectorRetriever`** stores and searches documents in PostgreSQL with
  the pgvector extension: cosine similarity, upserts in one transaction, an
  HNSW index with an `efSearch` option for recall, and `removeBySource`, `delete`, `clear`, `size` and `list` for
  the CLI. Pass a `pg` Pool, or a connection string with `pg` installed (an
  optional peer dependency, loaded only when used). In `.ragrc.json` it is
  the `pgvector` retriever and reads its connection string from
  `DATABASE_URL`. It isn't cached unless you give it a `cacheKey`.
- **`QdrantRetriever`** stores and searches documents in a Qdrant
  collection through its REST API, with no client package. Document ids map
  to stable UUIDs, with the original id kept in the payload; writes wait
  until Qdrant applies them. In `.ragrc.json` it is the `qdrant` retriever,
  reading `QDRANT_URL` and `QDRANT_API_KEY`. Tested against Qdrant 1.20.
- **`rag-pipeline eval <dataset>`** runs a `.json` or `.jsonl` test set
  through the configured pipeline and exits 1 when a case fails, a metric
  is below its `--min metric=value`, or the run regressed from a
  `--baseline` report. `--output` saves the run as a baseline, `--report`
  writes a standalone HTML page (`.html`) or a Markdown summary for a pull
  request comment, and `--json` prints the verdict. Also `--tolerance`,
  `--case-tolerance`, `--concurrency`, `--timeout` and `--top-k`.
- **[`DevilsDev/rag-eval-action`](https://github.com/DevilsDev/rag-eval-action)**,
  a GitHub Action that runs `rag-pipeline eval` on pull requests, compares
  them with the default branch's report from the Actions cache, posts a
  summary comment that later runs update, and fails the check when scores
  drop. Its `v1` is published with this release.
- **`renderEvaluationReport`** (Markdown or HTML) and
  **`evaluationVerdict`** for the same reports in code.
- `sourceIds` match a retrieved result's `id` or its `metadata.source`, so
  a case can name a file when the index stores chunks of it.
- **A generated API reference** on the docs site: a page for every export,
  with its methods, options and types, built from the published type
  declarations by `npm run docs:api`. CI fails when it is out of date.
- **Published speed benchmarks** on the docs site: pipeline overhead, and
  ingest throughput, query latency and recall@10 for `MemoryRetriever`,
  `FileVectorStore`, `PgVectorRetriever` and `QdrantRetriever`, measured in
  CI against real pgvector and Qdrant (`npm run bench:speed`), and
  retrieval quality (nDCG@10, recall, MRR) of the offline retrievers on
  BEIR SciFact (`npm run bench:quality`), where `BM25Search` matches the
  published BM25 baseline. The tables are generated from the committed
  reports in `benchmarks/results/`.
- `logger.info()`, `.warn()`, `.error()` and `.debug()` log through the
  shared logger. The `logger` export is the logger module, so these were
  undefined; `logger.logger.info()` keeps working.

### Fixed

- **`LocalEmbedder` ignored most words on a large corpus.** When a corpus
  had more distinct tokens than `maxVocabularySize` (10,000), `train()`
  kept the rarest ones, mostly words that occur in a single document, so
  most queries embedded to all zeros. It now keeps the most common tokens.
  On BEIR SciFact nDCG@10 rose from 0.12 to 0.47. Indexes built before
  keep their saved vocabulary until you ingest again; re-run `ingest` to
  benefit.
- **The TypeScript declarations for the core API didn't match the code.**
  Plugins written to them failed at runtime. `RetrieverPlugin.retrieve`
  takes one `{ query, queryVector, topK, signal }` object,
  `RerankerPlugin.rerank` takes `(query, documents)`, and `LLMPlugin.generate`
  takes `(query, documents, options)` and must return the answer text: an
  `LLMResponse` object became the answer `"[object Object]"`.
  `PipelineRunResult` now has `answer`, `citations` and `evaluation`, and
  `run()` with `options: { stream: true }` is typed to resolve a stream.
  The
  declarations of `loadConfig` (synchronous, takes a path), `validateRagrc`,
  `normalizeConfig`, `pluginRegistry`, `createError` and `wrapError`,
  `computeBLEU`, `computeROUGE` and `scoreAnswer` (token arrays,
  `(actual, expected)`), `retry`, `withRetry`, `RateLimiter`,
  `BatchProcessor`, `ConnectionPoolManager`, `JWTValidator`,
  `PluginSignatureVerifier`, `validateInput`, `DAG`, `evaluateRagDataset`,
  `HotReloadManager`, `DevServer`, `AuditLogger`, `PluginHub`, `metrics`,
  `eventLogger` and `ParallelProcessor` are now generated from the source,
  so they describe what each one does. A call that matched an old
  declaration but not the code, such as `rerank(results, query)` or
  `await loadConfig({ configPath })`, may no longer compile; it didn't
  work when run.
  `LLMResponse`, `LoadConfigOptions`, `DAGNode`, `DAGOptions`,
  `ErrorFormatter` and `EvalResult` are deprecated.

- **The CLI didn't wait for retrievers whose methods are async**, as a
  remote vector store's are: `ingest` didn't wait for `removeBySource`, so
  re-ingesting a file could keep its old chunks or delete the new ones, and `generate-dataset`,
  `ai feedback` and `ai benchmark` failed on `list()`. Every retriever call
  is now awaited. The fitted `local` embedder with a store that can't save
  its state now stops with a message instead of embedding queries with an
  empty vocabulary.
- A bad option value (`--top-k 0`, `--min speed=1`) printed a stack trace;
  the CLI now prints a one-line error naming the option and exits 1.

## [2.6.2] - 2026-10-29

### Fixed

- **`npm install` failed on machines without husky installed globally.**
  Every release from 2.0.0 to 2.6.1 declared
  `"postinstall": "husky install"`. husky is a development tool that isn't
  installed in users' projects, so installing the package failed with
  `husky: not found` (or `'husky' is not recognized` on Windows) on clean
  machines and CI runners. The hook now runs from `prepare`, which npm runs
  only in this repository, and the pack smoke test fails if the package
  has any install-time script. No code changes.

## [2.6.1] - 2026-10-29

Documentation only; no code changes.

### Changed

- **README covers the 2.6.0 features**, so the npm package page shows
  them: `checkAnswer` for answers from other frameworks, the `/testing`
  entry, caching, the `query` `--explain`, `--trace`, `--stats` and
  `--streaming` options, `OpenAIConnector` `baseURL` and the AI SDK
  adapter.
- **StackBlitz examples checked**: the basic pipeline, OpenAI with
  Pinecone (offline mock) and the Fastify service each install and run.
  The docs now say to reload if StackBlitz stalls while cloning.

## [2.6.0] - 2026-10-29

### Added

- **`OpenAIConnector` `baseURL`** for OpenAI-compatible APIs (Groq,
  Together, the Hugging Face router, vLLM, LM Studio, Ollama's `/v1`
  endpoint). With a custom `baseURL` the key is never read from
  `OPENAI_API_KEY`, so an OpenAI key is not sent to another provider; pass
  `apiKey`, or omit it for local servers that need none.
- **`validatePlugin(stage, plugin, { registry })`** returns
  `{ valid, errors, warnings }` for a plugin without throwing, for use in
  plugin tests. `registry: true` also applies the rules
  `pluginRegistry.register()` enforces.
- **`ParallelEmbedder` `mode`** (`'auto'`, `'batch'`, `'single'`).
- **`checkAnswer({ question, answer, sources })`** checks an answer from any
  framework (LangChain, LlamaIndex, Mastra, the AI SDK, your own code)
  against its sources: `grounded`, `groundedness`, the `unsupported`
  sentences, per-sentence `citations` and `evaluation` scores. Sources may be
  strings, `{ id, content }`, LangChain Documents or LlamaIndex nodes;
  `normalizeSources` is exported for the conversion alone.
- **Caching**: `createRagPipeline({ cache })` caches query embeddings,
  retrieval results and answers (`true`, a store, or per layer with time to
  live). `MemoryCache` (LRU and TTL) and `RedisCache` (node-redis or
  ioredis) are included; any `get`/`set` store works. A layer caches only
  when its component identifies itself (`getCacheKey(role)` or `cacheKey`;
  all built-ins do), retrieval is keyed by the store's state and the query
  vector, answers by the exact documents and generation options, and
  answers are not cached when the temperature is above 0. Retrieval is
  cached before `filterResults` and the reranker, so guardrail ACLs run on
  every request. Nothing from a failed, aborted or timed-out run, or from an
  unfinished stream, is stored. Results carry `cache` per layer and the
  pipeline has `cacheStats()`.
- **`@devilsdev/rag-pipeline-utils/testing`**: deterministic, offline test
  helpers. `HashEmbedder`, `EchoLLM` (answers with the top document or a set
  answer, records every call, streams), `fixtures.documents` and
  `createTestPipeline()`. Shares classes with the main entry and is not
  loaded by it.
- **`computeSemanticSimilarity(answer, reference, { embedder })`**: cosine
  similarity of the two embeddings, 0 to 1. `checkAnswer` adds it as
  `evaluation.scores.semanticSimilarity` when given a `referenceAnswer` and
  an `embedder`.
- **`rag-pipeline query`** options: `--trace` (time per stage), `--explain`
  (passage scores, and the passages supporting each answer sentence, with
  unsupported sentences flagged), `--stats` (latency, estimated tokens and
  cost), `--streaming` and `--timeout <ms>`; global `--quiet`. `--json`
  includes trace, stats and explanation when asked.
- **`createAiSdkAdapter({ ai, embeddingModel, languageModel })`** wraps
  Vercel AI SDK models as an `embedder` and an `llm` for
  `createRagPipeline()`, with streaming, `embedMany` batching and the run's
  `AbortSignal`. You pass the AI SDK functions, so it is not a dependency and
  works with AI SDK 5, 6 and 7 from ESM or CommonJS. The RAG system prompt
  is sent as both `instructions` (AI SDK 7) and `system` (5 and 6). Tested
  against AI SDK 6 and 7 with their mock models.

### Changed

- **Faster CLI.** Commands load only their own dependencies: `--help`
  takes about 0.5 s and `query` about 0.5 s instead of about 3.6 s. Loading
  the CLI drops from 1281 modules and 93 packages to 55 and 13. The HTML,
  Markdown and CSV loaders load `jsdom`, `marked` and `csv-parse` when they
  read a file.
- **Faster import.** `require('@devilsdev/rag-pipeline-utils')` takes about
  125 ms instead of about 515 ms and loads 31 modules from 9 packages
  instead of 245 from 54 (published bundle, Node 22). `axios`,
  `jsonwebtoken`, `ajv` and `chokidar` now load when the feature that needs
  them is first used (the Anthropic, Cohere and Ollama connectors,
  `JWTValidator`, plugin registration and config validation, hot reload).
  The shared `pluginRegistry` loads its contracts on first use; registries
  created with `new PluginRegistry()` still load them in the constructor.

### Fixed

- **`ExecutionTracer.exportTraces('json')`** threw "circular structure"
  with the default `captureOutputs: true`: traces stored the live result,
  which carries the trace. Traces now store JSON snapshots, which also keeps
  later changes to a result out of its recorded trace.
- **`ParallelEmbedder`** failed with the built-in connectors, which embed
  one string at a time, because it always called `embed(batch)` with an
  array. In the default `'auto'` mode it now embeds texts one by one for
  those connectors and uses `embedBatch(texts)` when an embedder has it;
  other embedders are still called with the array.

## [2.5.0] - 2026-10-28

### Added

- **Cancellation**: `createRagPipeline` creates an AbortController per run
  and passes its signal to every component (`retriever.retrieve({ signal })`,
  `embedder.embedQuery/embed(text, { signal })`, `reranker.rerank(q, docs,
{ signal })`, `llm.generate(q, docs, { signal })`); a new `options.signal`
  lets callers cancel. All built-in connectors and rerankers honour it.
  `AgenticPipeline` and `IterativeRetriever` propagate it too.
- `QueryPlanner.plan(query, { llm, signal })`: LLM-proposed sub-queries with
  strict JSON validation and heuristic fallback (returns a Promise);
  `AgenticPipeline` option `enableLlmPlanning` (default `false`).
- `checkNumericConsistency`, `extractNumbers`, `detectInjection` and
  `PRICING_METADATA` exports.
- Opt-in `detectInjection` on `RetrievalGuard` to scan retrieved documents for
  indirect prompt injection.
- `CostCalculator`: pricing provenance (`source`, `asOf`, `verified`), a
  `pricing` override, one-time unknown-model warnings
  (`RAG_UNKNOWN_MODEL_PRICING`), longest-match model resolution.
- `EmbeddingReranker` `cacheSize` (LRU of document embeddings) and
  `concurrency` options; `MemoryRetriever` `eviction: 'fifo'` option.
- Plugin signatures: `computeContentDigest()`, a signed `contentDigest` that
  binds plugin code, opt-in `requireContentDigest` and `requireSignedPlugins`,
  and `register()`'s optional `{ content }` argument.
- `JWTValidator` options `singleUseTokens` (default `true`) and
  `maxTrackedJtis` (default 100000).
- `AuditLogger` reads its key from `encryptionKey` or
  `RAG_AUDIT_ENCRYPTION_KEY`; `requireEncryption: true` makes a missing key an
  error.
- `.env.example` for `docker compose`.
- `npm run test:serial` and `npm run format:check`.
- **Working CLI workflow**: `rag-pipeline init`, `ingest <path>`, `query
<question>` and `run` now do real work against a persistent local index.
  `init` writes a pipeline of built-in components (`--template local |
openai | ollama | anthropic`, or interactive prompts in a terminal).
- **`FileVectorStore`** (exported): JSON-file vector index with atomic
  writes, embedder/dimension tracking and per-source re-ingestion.
- **`.ragrc.json` pipeline resolution**: entries `{ stage, name, config }`
  resolve to built-in components, custom plugin modules under `plugins`, or
  plugins registered on `pluginRegistry`.
- **`rag-pipeline serve`** and a working **`DevServer`**: local HTTP API
  (`GET /health`, `POST /query`) bound to 127.0.0.1, JSON only, 64 KB body
  limit, no CORS.
- `LocalEmbedder.getState()` / `setState()`.
- **`rag-pipeline hub install <source>`** installs plugins from a local
  directory, `.tgz`, single `.js` file, `npm:<package>` or a registry
  (sha256-verified). It contains extraction to `.rag/plugins`, runs a static
  security scan (high-risk findings block unless `--allow-risky`), checks the
  stage contract in a separate process, and registers the plugin in
  `.ragrc.json`. `PluginHub.installPlugin()` uses the same installer.
- **`rag-pipeline hub certify submit|check <path>`** scores a local plugin
  from its files (contract, security scan, tests, documentation) against the
  BASIC/VERIFIED/ENTERPRISE automated thresholds.
- **`rag-pipeline hub list`** lists plugins registered in the config.
- **`rag-pipeline init` setup wizard**: chooses the embedder, LLM, retriever and an optional reranker, using only built-ins or custom plugin modules. Connector options are pre-filled with the connector defaults. Each custom plugin is loaded and its stage method checked before it is accepted. The wizard reports which API key environment variables are missing, can run a connection test on request, and previews the JSON before writing.
- **`rag-pipeline ai`**, built on the configured pipeline and index:
  `ai train embedding [path]` refits the `local` TF-IDF embedder and
  re-embeds the index; `ai benchmark` reports measured p50/p95/mean latency
  per stage; `ai feedback <question> <docId> --rating up|down` stores votes in
  `.rag/feedback.json` and `ai search` applies them as a capped,
  explained score adjustment; `ai multimodal process <path>` reports type,
  characters and chunks for text files (images exit 1: no built-in connector
  accepts image input).

### Deprecated

- **Experimental modules moved to `@devilsdev/rag-pipeline-utils/experimental`**:
  `ModelTrainingOrchestrator`, `FederatedLearningCoordinator`,
  `MultiModalProcessor`, `AdaptiveRetrievalEngine`, `SSOManager`,
  `SAMLProvider`, `OAuth2Provider`, `ActiveDirectoryProvider`, `OIDCProvider`,
  `TenantManager`, `ResourceMonitor`, `DataGovernanceManager` /
  `DataGovernance`, `PluginSandbox` and `PluginCertification`. They are
  simulated or incomplete (random metrics, SSO that accepts any code outside
  production and does not verify SAML or OIDC tokens, random quotas, erasure
  that deletes nothing, a non-functional sandbox, fixed certification
  scores); see the Experimental docs page. Their main-entry exports still
  work but emit a one-time `DeprecationWarning` (`RAG_DEP_*` codes) when
  used, are marked `@deprecated` in the types, and will be removed from the
  main entry in the next major release. The same classes are shared by both
  entries, so `instanceof` checks keep working.

### Removed

- Unused CLI config templates under `src/cli/templates/` (old format,
  referenced a schema path that did not exist).
- Ten unreachable duplicate modules under `src/ai/` and the internal
  `src/dag/enhanced-dag-engine.js` (never reachable from the package entries;
  the exported classes are unchanged).
- semantic-release configuration and dependencies (releases use
  `npm publish --provenance` from the release workflow), duplicate
  `.eslintrc.json` and `.babelrc`, about 50 one-off fix scripts and their
  `ci:*` npm scripts, the tracked `junit.xml`, and 14 test suites that never
  exercised `src/` (fake pipelines, mocks, empty timing loops).
- CLI placeholders that printed success without doing anything (`ingest`,
  `query`, `doctor`, `validate`, `plugin search|install|publish`) and
  options that had no effect (`--trace`, `--stats`, `--parallel`,
  `--streaming`, `--max-memory`, `--preview`, `--validate`, `--explain`,
  `--abort-timeout`, `--quiet`, `config show --format`).
- The interactive wizard built on hard-coded mock registry data.
- The unregistered `src/cli/commands/ai-ml*` command modules: federated
  learning, LLM fine-tuning, `ai train status|deploy`, `ai dashboard`,
  adaptive profiles and multimodal `search`/`describe`. They called methods
  missing from the `src/ai` engines, exited 0 on failure and printed
  hard-coded or simulated numbers. The `src/ai` library modules are unchanged.
- Unreachable modules that were never exported or registered: `src/dx/`
  (including a realtime debugger exposing an unauthenticated WebSocket),
  `src/cli/commands/{dx,docs}.js`, `src/cli/input-sanitization-middleware.js`,
  `src/cli/plugin-marketplace-commands.js`, `src/query.js`, `src/ingest.js`,
  `src/pipeline/pipeline.js`, `src/core/pipeline-factory.js`. The package
  `exports` map only exposes `.` and `./cli`, so these were never public.

### Fixed

- **`evaluateRagDataset`** scores the generated answer; it scored the
  retrieved documents, so every case failed with zero scores.
- **`RetrievalGuard`** with `enforceACL` also reads a top-level `acl` /
  `requiredRole` on results that have `metadata` (it read only `metadata`
  then).
- **`createRagPipeline`**: timeouts now cancel work and no stage starts after
  an abort (a timeout still resolves `{ success: false, error: 'Execution
timeout' }`; a caller abort resolves `'Execution aborted'`). Without an llm
  it runs retrieval only and returns `answer: null` instead of `'ok'`. Stream
  mode with `citations` or `evaluate` ends with one `{ token: '', done: true,
citations, evaluation }` chunk. The artificial 5 ms delay is removed.
- **Connectors** retry only transient failures (network, 408/409/425/429/5xx)
  with exponential backoff, jitter and `Retry-After`; SDK-internal retries are
  disabled. API keys are read at construction, and calls without a key fail
  fast with `MISSING_API_KEY`.
- **`MemoryRetriever`** enforces `maxDocuments` and rejects mismatched vector
  dimensions instead of truncating them.
- **`AuditLogger`** no longer encrypts with a random per-process key that made
  logs unreadable after a restart; legacy `createCipher` records decrypt on
  Node 22+.
- **`JWTValidator` / `jwt-config`** honour an explicit `clockTolerance` /
  `notBeforeTolerance` of 0 (it became 30); the expired-token test is enabled.
- **`loadPluginsFromJson`** awaits registration and verifies signed manifests
  and plugin files before importing them.
- **`rag-pipeline init`**: the connection test aborts its calls after the 15 s
  timeout and the CLI exits afterwards.
- **Benchmarks** accept `--iterations=N`, no longer abort on the retry
  benchmarks' deliberate warm-up failures, and exit when done.
- **Docs generation** no longer hangs: the JSDoc regex backtracked
  exponentially on an unterminated `/**`.
- **Tests** run in parallel again (a suite destroyed the Jest worker's own
  stdio streams), no longer rewrite tracked fixtures, and coverage works on
  Windows (the test setup no longer patches `path.resolve`).
- **Package import**: `require()` / `import` of 2.4.5 failed in every clean
  install with `Cannot find module 'isolated-vm'`. `isolated-vm` is now
  loaded only when `PluginSandbox` runs and is an optional peer dependency;
  `pino-pretty` is an optional peer as well. Added the missing `ajv-formats`
  and `marked` dependencies, pinned `chalk` to 4.x (5.x is ESM-only), removed
  unused `dotenv`. Importing the bundle no longer prints "Missing Contract"
  warnings. A tarball smoke test (`npm run smoke:pack`) now runs in CI and
  before publish.
- **`createRagPipeline`**: the `embedder` result was computed and discarded,
  so vector retrievers never received a `queryVector`. Plugins registered on
  the exported `pluginRegistry` are now resolvable by name, and the timeout
  timer is cleared when a run finishes.
- **`MemoryRetriever`** throws a clear error when no `queryVector` is given
  instead of crashing inside cosine similarity.
- **README / docs quick start** now passes an `embedder`; as previously
  written it could not retrieve anything from `MemoryRetriever`.
- **Citations** with zero retrieved documents no longer fail the run; every
  sentence is reported as unsupported.
- **`HybridRetriever`** passes the full request (including `queryVector`) to
  `retrieve()`, so vector results are no longer silently dropped, and throws
  when every retriever fails.
- **Guardrails**: the retrieval guard (ACL, relevance, freshness) now runs
  before generation via the new `options.filterResults` hook; removed
  documents are reported by id only; strict-mode blocks no longer return the
  raw answer; PII is redacted in citations and evaluation details too.
- **`AuditLogger`**: tenant/user/action filters never matched, so queries and
  compliance reports returned every tenant's records. Encryption now uses
  `createCipheriv` with a random IV per field (it threw on Node 22 and reused
  the nonce on Node 18/20). The integrity hash now covers action and tenant.
- **`InputSanitizer`**: a regex state bug let command-injection payloads
  through after a previously blocked input.
- **`LLMReranker`** sends an actual ranking prompt instead of the raw
  question, keeps documents the LLM omits, and honours `topK`.
- **Agentic RAG**: with an `embedder`, each sub-query and refined query is
  embedded on its own instead of reusing the original query vector.
- **TypeScript**: 52 runtime exports (citations, guardrails, hybrid
  retrieval, agentic RAG, connectors, rerankers, GraphRAG, ...) had no
  declarations. They are now generated from JSDoc at build time into
  `dist/types/` and re-exported from `dist/index.d.ts`; the build fails if
  any export is undeclared, and the smoke test compiles a TypeScript consumer.
- **`doctor` / `validate`** report real findings (unknown components,
  missing stages, missing API keys, broken custom plugins) and exit 1 on
  errors. `doctor --auto-fix` no longer lets callers re-enable a shell, no
  longer strips Windows path separators, and runs npm on Windows.
- **`hub`** (alias `plugin`) commands are registered. There is no default
  registry (the old default host does not exist): pass `--registry <url>` or
  set `RAG_PLUGIN_REGISTRY` for registry operations.
- **Hot reload** ignore patterns work again (chokidar 4 dropped glob support)
  and only JavaScript changes trigger a reload.
- `loadRagConfig()` accepts a config file path as well as a directory and no
  longer logs to stdout.
- `LocalEmbedder` produced all-zero vectors for corpora of two or fewer
  documents (IDF is now smoothed).
- **Logger**: console-style calls such as `logger.error("Failed:", msg)` no
  longer log the message as one key per character.

### Changed

- **Documentation**: the README is rewritten with use cases whose code runs
  in CI (`__tests__/docs/readme-examples.test.js` executes every README
  example), and `.ragrc.json`'s JSON schema (`.ragrc.schema.json`, shipped in
  the package) now describes the `pipeline` + `plugins` format the CLI and
  `loadRagConfig()` actually use.
- **Metric changes**:
  - Context recall now measures how much of a reference (ground-truth) answer
    the retrieved documents support. Pass it via
    `PipelineEvaluator.evaluate(result, { referenceAnswer })` or
    `run({ options: { evaluate: true, referenceAnswer } })`. Without one,
    `scores.contextRecall` is omitted, `details.contextRecall` is
    `{ score: null, skipped: true, reason }`, and `metadata.metricsSkipped`
    lists it.
  - `computeGroundedness` is a weighted mean over the available components;
    without a reference it is `(0.4 * faithfulness + 0.3 * contextPrecision)
/ 0.7`.
  - Claim support checks numbers: a sentence whose numbers (digits, decimals,
    percentages, number words) are not in the source scores below 0.4 and is
    not grounded. This affects citations, faithfulness, recall,
    `PostGenerationGuard` and `SelfCritiqueChecker`. "20" equals "twenty".
- **`createRagPipeline`** results always include `answer` when an llm is
  configured.
- **`QueryPlanner`** splits only at clause or question boundaries, keeps
  "salt and pepper"-style phrases intact, and expands comparisons into one
  sub-query per entity plus the comparison; results carry `source`.
- **Prompts**: built-in connectors put retrieved context in the user message
  as delimited, untrusted reference data, with a system prompt telling the
  model to treat it as data. Answers may differ.
- **`PreRetrievalGuard`** returns the query unchanged (no partial deletion) and
  reports detections in `injection`; strict mode still blocks. Detection
  normalises input first. To cut false positives, bare "act as", "jailbreak",
  uppercase "DAN", mid-line "system:" and "you are now ready" are no longer
  flagged; chat role markers, prompt-exfiltration phrasing and normalisation
  bypasses now are.
- **`CostCalculator`** prices `gpt-4o-mini-*` and `claude-3-5-sonnet-*`
  correctly (previously gpt-4 pricing and $0); `customPricing` entries without
  `unit` default to per-1000 tokens. Built-in prices are marked unverified:
  their `asOf` is when they were added, not when they were checked.
- **`EmbeddingReranker`** limits concurrency to 4 by default; call
  `clearCache()` after retraining an embedder.
- **`AuditLogger`** with encryption enabled and no key now disables
  encryption with a warning instead of using a throwaway key.
- **Plugin trust store** is empty by default (the placeholder key is gone).
- **`docker compose`** requires `POSTGRES_PASSWORD`, `REDIS_PASSWORD` and
  `GRAFANA_ADMIN_PASSWORD`, publishes ports on 127.0.0.1 only, and drops the
  debugger port and the Prometheus lifecycle API; the image build fails on
  critical runtime vulnerabilities.
- **CI**: one `ci.yml` workflow (required checks `Test & Lint (18|20|22)`)
  that also enforces `format:check` and the tarball smoke test, and runs for
  pull requests into any branch. `npm test` runs Jest in parallel.
- **`DevServer`** now really listens: `start()` binds port 3000 by default
  (pass `port: 0` for a free port), so existing callers may see
  `EADDRINUSE`. Default host is `127.0.0.1` (was `localhost`), default
  `watchPaths` is `[]` (was `./src/plugins`, `./src/mocks`), and requests
  must use a loopback `Host` header while bound to loopback.
- **`loadRagConfig()`** error messages now include details
  (`Config validation failed: ...`, `Invalid JSON in config file <path>: ...`)
  and it no longer logs.
- **`rag-pipeline plugin` / `hub`** registry operations require
  `--registry <url>` or `RAG_PLUGIN_REGISTRY`. `hub certify submit` takes a
  local plugin path and reports computed scores; it previously issued
  certificates from fixed placeholder scores. `PluginHub.installPlugin()` now
  installs into `<project>/.rag/plugins` and registers the plugin in the
  config (it previously only wrote `metadata.json` to `localCacheDir`), and
  `getInstalledPlugins()` reads the config.
- **`FileVectorStore`** index files store mostly-zero vectors sparsely and
  round values to 7 significant digits (about 10x smaller for the `local`
  embedder).

- **Grounding scores** (citations, faithfulness, context precision/recall,
  groundedness, `PostGenerationGuard`, `SelfCritiqueChecker`) now measure the
  share of a sentence's content words found in a document, optionally
  IDF-weighted. They previously used Jaccard similarity against the whole
  document, which shrinks with document length: an answer copied verbatim
  from a ~70-word chunk scored 0. Scores will be noticeably higher for
  grounded answers.
- Default per-sentence similarity threshold raised from 0.3 to 0.5
  (`CitationTracker.similarityThreshold`, `PipelineEvaluator.threshold`,
  faithfulness/recall/hallucination-detector `threshold`). Aggregate
  thresholds (`groundednessThreshold`, `approvalThreshold`) are unchanged.
- The tokenizer keeps non-ASCII letters (`Política` no longer becomes
  `poltica`) and splits on newlines and hyphens instead of gluing words
  together. This also affects BM25, BLEU/ROUGE and the scoring reranker.
- `RetrievalGuard` with `enforceACL` now fails closed when
  `context.userPermissions` is missing.
- `CitationTracker.track()` non-array error message is now
  "retrievedDocs must be an array".

### Security

- Production dependencies: `npm audit --omit=dev` reports no high or critical
  findings (axios ^1.21.0; overrides for fast-uri, follow-redirects,
  form-data, ws and zod).
- Experimental SSO: the development bypass that accepted any authorization
  code requires `devBypass: true` and a non-production `NODE_ENV` and is
  refused in production; OIDC id_tokens are validated (JWKS signature, iss,
  aud, exp, nonce); OAuth2/OIDC use PKCE (S256); `redirect_uri` comes only
  from configuration; callbacks must match the stored login request's
  provider.
- Plugin signatures: Ed25519 verification works (`crypto.verify` with
  KeyObjects); a signed `contentDigest` binds plugin code and is always
  enforced when present.
- `AuditLogger` compares HMAC signatures in constant time; `JWTValidator`'s
  replay store is bounded and expires entries.
- Retrieved documents are no longer placed in the LLM system role; prompt
  injection detection normalises homoglyphs, leetspeak and zero-width
  characters.
- `.secrets` is no longer tracked in git (rotate anything it held) and is
  excluded from Docker builds.

### Known limitations

- Grounding is lexical plus a numeric-consistency check. Not checked:
  negation ("not twenty days"), units ("20 hours" vs "20 days"), ordinals, a
  lone "one", differently split decimals, and claims that combine facts from
  several documents. Document-side matching is lenient ("twenty-five" in a
  source also supports "twenty" or "five").
- The `openai` SDK stays on 4.x: newer majors need Node 20+ and will come with
  3.0. `csv-parse` has one moderate advisory whose fix is a major release.
- Experimental SSO cannot refresh OIDC sessions, and `SAMLProvider` refuses
  to authenticate.
- `AuditLogger`'s HMAC signing key is random per process unless `signingKey`
  is passed, so `verifyIntegrity` flags records written before a restart.

## [2.4.5] - 2026-04-19

### Changed

- **Supply chain**: first release published via GitHub Actions OIDC trusted
  publishing with `--provenance` attached. Tarball now ships with a SLSA
  build provenance attestation signed via Sigstore; consumers can verify
  the git-commit → tarball-bytes chain with `npm audit signatures`. No
  long-lived `NPM_TOKEN` involved.
- Publish workflow (`.github/workflows/release.yml`): switched from
  `NODE_AUTH_TOKEN` to OIDC, upgraded npm CLI to 11.5.1+ at job start,
  added `--provenance` and `--ignore-scripts` to the publish step.

No API, behavior, or documented-surface changes from 2.4.4.

## [2.4.4] - 2026-04-16

### Added

- **`BENCHMARKS.md`** (root, ships in tarball) — methodology-first
  benchmarks doc covering what we measure, what we don't, how to
  run the suite, environment disclosure template, JSON report schema,
  end-to-end harness template for benchmarking your own stack,
  interpretation guide (percentiles, throughput, memory), common
  pitfalls, and a CI regression pattern.
- **`SEMVER.md`** (root, ships in tarball) — API stability policy.
  Defines public surface, what counts as breaking, deprecation
  process (one-minor warning window minimum), supported runtimes,
  TypeScript and ESM/CJS commitments.
- **`docs-site/docs/Security-Capabilities.md`** — capability matrix
  distinguishing what's battle-tested (🟢) vs. recommended practice
  (🟡) vs. example code requiring hardening (🟠) vs. out of scope
  (🔴), across pre-retrieval, retrieval-time, and post-generation
  guardrails plus supply-chain, auth, logging, input validation, and
  data governance.
- **`docs-site/docs/Concepts-Core.md`**,
  `Concepts-Connectors.md`, `Concepts-Evaluation.md`,
  `Concepts-Guardrails.md` — four conceptual-module overviews mapped
  to a future `rag-core` / `rag-connectors` / `rag-eval` /
  `rag-guardrails` package boundary, so reviewers can reason about
  blast radius without us splitting the codebase.
- **`docs-site/docs/Comparison.md`** — honest comparison vs.
  LangChain.js and LlamaIndex.TS, including where we lose and a
  decision framework. Currency dated to April 2026.
- **`examples/fastify-rag-demo/`** — runnable end-to-end RAG service:
  Fastify 5 + OpenAI + in-memory retriever + 3-layer guardrails
  - citations + evaluation. Ships with Dockerfile, Fly.io `fly.toml`,
    Railway `railway.json`, ingest + smoke-test scripts, and a complete
    README. ~150 lines of `server.js`.
- **`examples/README.md`** — index of runnable examples with
  contribution guidance.

### Changed

- README "Documentation" section now links to BENCHMARKS, SECURITY,
  CHANGELOG (added in 2.4.3) plus SEMVER, the Security Capabilities
  matrix, the Comparison page, and the runnable demo.
- Sidebar adds two new categories: "Concepts" (4 pages) and a
  Comparison page under Overview. Security-Capabilities slotted under
  Enterprise.

## [2.4.3] - 2026-04-16

### Security

- **axios** upgraded from `1.8.4` → `1.15.0`, closing two critical advisories:
  - [GHSA-fvcv-3m26-pcqx](https://github.com/advisories/GHSA-fvcv-3m26-pcqx) — unrestricted cloud metadata exfiltration via header injection chain
  - [GHSA-3p68-rc4w-qgx5](https://github.com/advisories/GHSA-3p68-rc4w-qgx5) — SSRF via `NO_PROXY` hostname normalization bypass
- **follow-redirects** transitive patched for moderate auth-header leak on cross-domain redirects ([GHSA-r4q5-vmmm-2653](https://github.com/advisories/GHSA-r4q5-vmmm-2653))
- Supply-chain CI workflow now runs `npm audit` with `--omit=dev` and scopes the license allowlist to runtime deps — dev-only licenses no longer break the build, since they don't ship in the published tarball
- Added `Unlicense` and `CC-PDDC` to the license allowlist as legitimate public-domain dedications

### Added

- `SECURITY.md` — responsible-disclosure policy with triage SLAs and safe-harbor language
- `CHANGELOG.md` — this file

### Changed

- `package.json` description updated to match the new positioning: _"Composable RAG for Node.js — with built-in evaluation, citations, guardrails, and observability."_ (previously the long "comprehensive enterprise-grade toolkit" line)

## [2.4.2] - 2026-04-16

### Changed

- **License: GPL-3.0 → MIT.** Removes adoption friction for commercial and closed-source consumers.
- README repositioned around three core primitives — `pipeline`, `plugin`, `connector` — instead of export counts. New sections: _Who This Is For_, _Use Cases_ (Document Q&A with citations / internal knowledge assistant with evaluation / enterprise service with guardrails).
- Docs-site homepage code example switched from CommonJS `require()` to ESM `import`, matching the README and the package's dual-mode export.
- Docs-site stat cards replaced unverified "<200ms retrieval latency" with verifiable "MIT License" + "3 Core Primitives".
- Kubernetes deployment examples in `docs-site/docs/Deployment-Kubernetes.md` bumped from `2.3.1` to `2.4.2` (6 occurrences).
- Algolia DocSearch facet filter and docs version label updated to `2.4.2`.

## [2.4.1] - 2026-04-15

### Changed

- Complete README rewrite for professional npm.js rendering — concise structure, ASCII architecture diagram (replaces Mermaid, which npm.js does not render), 21 keywords for discoverability.
- Additional internal files excluded from the published tarball (`src/cli/plugin-marketplace-commands.js`, example folders).

## [2.4.0] - 2026-04-14

First public release on the 2.4 line, introducing the v2.4 feature set.

### Added

- **GraphRAG** — knowledge-graph construction with entity/relationship extraction and graph traversal retrieval.
- **Streaming embeddings** — SSE and WebSocket adapters with backpressure control.
- **Advanced reranking** — cascaded reranker combining BM25, embedding similarity, and LLM scoring.
- **Performance dashboard** — bottleneck detection, execution tracing, token and cost tracking, budget enforcement.
- **MCP integration** — expose pipelines as Model Context Protocol tools.
- **3-layer guardrails** — pre-retrieval (prompt-injection detection, topic filtering), retrieval-time (minimum relevance thresholds), post-generation (PII detection, groundedness enforcement).
- **Agentic RAG** — query planning, iterative retrieval, self-critique via DAG execution.
- **Citation tracker** — per-sentence source attribution with hallucination detection and groundedness scoring.
- **RAG evaluation harness** — faithfulness, relevance, context precision/recall, groundedness metrics.
- **Hybrid retriever** — vector + BM25 with Reciprocal Rank Fusion.
- **Five chunking strategies** — sentence, fixed-size, recursive, semantic, structure-aware.
- **Seven provider connectors** — OpenAI, Anthropic, Cohere, Ollama, Local TF-IDF embedder, in-memory retriever, and a plugin registry for custom providers.

### Infrastructure

- ESLint auto-fixes across `src/` (174 violations resolved).
- Docs site published at <https://devilsdev.github.io/rag-pipeline-utils/> with versioned docs.
- Dual-module build (CJS + ESM) via esbuild; TypeScript declarations auto-generated.
- 2050+ tests (unit + integration + contract) with zero production vulnerabilities at release time.

---

For release notes prior to v2.4.0, see
[github.com/DevilsDev/rag-pipeline-utils/releases](https://github.com/DevilsDev/rag-pipeline-utils/releases).

[3.4.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.4.0
[3.3.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.3.0
[3.2.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.2.0
[3.1.1]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.1.1
[3.1.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.1.0
[3.0.2]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.0.2
[3.0.1]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.0.1
[3.0.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v3.0.0
[2.7.1]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.7.1
[2.7.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.7.0
[2.6.2]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.6.2
[2.6.1]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.6.1
[2.6.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.6.0
[2.5.0]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.5.0
[2.4.5]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.4.5
[2.4.4]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.4.4
[2.4.3]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.4.3
[2.4.2]: https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v2.4.2
[2.4.1]: https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils/v/2.4.1
[2.4.0]: https://www.npmjs.com/package/@devilsdev/rag-pipeline-utils/v/2.4.0

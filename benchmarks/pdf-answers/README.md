# From PDF file to answer check: test set and release gate

Most mistakes users report about `checkAnswer` start before it runs: the file
was read or split in a way that lost whose amount it is. This set runs the
whole way, from a PDF file through `loadDocuments` to `checkAnswer`, and
blocks a release where any count went up.

The [answer-check set](../answer-check/README.md) tests wording on documents
that are given as text. This one keeps the wording plain and varies the file.

## The test set

`docs/` holds the PDFs, `real.jsonl` and `made.jsonl` the answers about them,
and `real-load.jsonl` and `load.jsonl` the checks of loading alone (scan
warnings and `keepPages`).

**Real documents** are pages of US federal publications (GAO, USDA, the
Treasury, the Department of Energy, the FDIC, NIOSH, NOAA, USGS, the
Congressional Research Service) from [GovDocs1](https://digitalcorpora.org/corpora/file-corpora/files/),
a collection of files from US government sites that may be freely
redistributed. Only the pages with the table are kept, unchanged. Their tables
continue on a second page with the header repeated or missing, have the name
of the table only in a title above it, continue with more columns, are drawn
with spaces, stand side by side, name their rows by date and time, or give
their scale ("in thousands") only on a line above.

**Made documents** have tables of insurance limits, hall prices and bike
rental prices, laid out by Chromium, LibreOffice and ReportLab, because they
write tables into a PDF in different ways. Each table is also printed on one
page. They cover what the real ones can't show with certainty: a page inserted
into a table, a changed file with approved `keepPages`, and scans that fill
from 20% to all of a page, on both sides of the third from which
`loadDocuments` reports them.

What an answer should score comes from the printed page, not from what the
library does today. If you think a case is wrong, change it for that reason
only.

The **held-out part** has other real documents, other subjects, and layouts
that aren't in the open part. It is not in this repository, and only its totals
are published. Whoever changes the loader or the check must not read it.

Not covered: Word, HTML and CSV files, OCR, right-to-left text, and rotated
pages. No real scan on less than a third of a page is included: the ones found
in GovDocs1 were personal letters.

## What counts

- **Another policy's amount** and an amount from another row or column must be
  in `unsupported`. So must "the documents don't say" when they do.
- **A right answer** must be `grounded`.
- **Whole file** gives `checkAnswer` every chunk of the file. **One page**
  gives it only the chunks of the page with the amount, as a search might.
- **A scanned page** must be named in a warning, and a page approved with
  `keepPages` must be kept, under its own number, only while it is the page
  that was approved.

Two more counts show where a mistake comes from. They don't block a release:

- **Lost in reading**: the answer is judged wrongly from the PDF, but rightly
  from a tidy table with the same values (`real-tidy.json`, `made-tidy.json`).
  The rest are mistakes of `checkAnswer` itself.
- **Only because of the page break**: the same answer is judged rightly when
  the table is on one page.

## Commands

```bash
npm run pdf-answers -- score            # score src/ and print the tables
npm run pdf-answers -- score --errors   # and list every answer it got wrong
npm run pdf-answers:gate                # what CI runs
npm run pdf-answers -- record           # save the open part's results for this version
npm run pdf-answers -- report           # the saved error rates, as Markdown
```

`--package <folder>` scores an installed package instead of `src/`. Releasing a
version works as for the answer-check set: raise the version, `record
--held-out <dir>`, then `node benchmarks/render.js`.

## Making the files again

Only needed to add cases. After it, score the previous release again with
`--package` and `--released`, so both versions are measured on the same set.

```bash
pip install pymupdf python-docx reportlab pillow   # and LibreOffice (soffice)
cd benchmarks/pdf-answers/make
python made.py                                     # CHROMIUM=<path> to choose a browser
python real.py <folder with the GovDocs1 PDFs>     # the numbers are in real.py
```

The PDFs' bytes change on every run, so commit only the ones you meant to
change.

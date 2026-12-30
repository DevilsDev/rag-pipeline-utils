"use strict";

/**
 * A scan can carry a little text: a page number, or a long header and footer
 * that a scanner, a journal archive or a court system stamped on it. The
 * character floor misses the second kind, so its content went missing with
 * no warning. KolmoPDF suggested the fixture: a white page, a page with only
 * a page number and an image-only table, each judged on its own.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { inspectPages } = require("../../../src/loader/pdf-page-content");
const { readDocuments } = require("../../../src/loader/document-reader");
const { handleIngest } = require("../../../src/cli/handlers/ingest-handler");

/** A PDF of pages: a content stream, or `{ stream, extra }` for page keys. */
function makePdf(pages) {
  const form = "q 540 0 0 600 36 90 cm /Im Do Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /BitsPerComponent 1 /ColorSpace /DeviceGray /Length 8 >>\nstream\nabcdefgh\nendstream",
    `<< /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /XObject << /Im 4 0 R >> >> /Length ${form.length} >>\nstream\n${form}\nendstream`,
  ];
  pages.forEach((page, i) => {
    const { stream, extra = "" } =
      typeof page === "string" ? { stream: page } : page;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ${extra} /Resources << /Font << /F1 3 0 R >> /XObject << /Im 4 0 R /Form 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  });
  let out = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const line = (y, text, x = 72) => `BT /F1 10 Tf ${x} ${y} Td (${text}) Tj ET`;
const image = (w, h, x, y) => `q ${w} 0 0 ${h} ${x} ${y} cm /Im Do Q`;

const HEADER = line(
  760,
  "Case 2:26-cv-00184 Document 31-2 Filed 11/04/26 Page 7 of 48",
);
const FOOTER = line(30, "Acme Corporation - Employee Handbook - Confidential");
const PAGE_NUMBER = line(30, "12", 300);
const FULL_SCAN = image(612, 792, 0, 0);
const TABLE = image(450, 480, 80, 180);
const BODY = [600, 580, 560, 540]
  .map((y) =>
    line(y, "Full-time employees receive twenty days of paid vacation a year."),
  )
  .join("\n");
// The same scan in strips, as some scanners write it
const STRIPS = Array.from({ length: 99 }, (_, i) =>
  image(612, 8, 0, i * 8),
).join("\n");

let dir;
let warnings;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-pdf-hidden-scan-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  warnings = [];
  jest
    .spyOn(process, "emitWarning")
    .mockImplementation((message, options) =>
      warnings.push({ message, code: options && options.code }),
    );
});
afterEach(() => jest.restoreAllMocks());

async function read(pages, options = {}) {
  const file = path.join(dir, "doc.pdf");
  fs.writeFileSync(file, makePdf(pages));
  const [doc] = await readDocuments(file, { baseDir: dir, ...options });
  return doc;
}

describe("KolmoPDF's pages, each judged on its own", () => {
  const PAGES = [
    "", // white
    PAGE_NUMBER,
    TABLE,
    [FULL_SCAN, HEADER, FOOTER].join("\n"),
    [FULL_SCAN, PAGE_NUMBER].join("\n"),
    BODY,
  ];

  test("a scan under a long header is reported, and its text kept", async () => {
    const doc = await read(PAGES);
    expect(doc.pageStats).toEqual([
      { page: 1, chars: 0, status: "blank" },
      { page: 2, chars: 2, status: "low-text", textOnly: true },
      { page: 3, chars: 0, status: "no-text" },
      { page: 4, chars: 112, status: "indexed", likelyScan: true },
      { page: 5, chars: 2, status: "low-text" },
      { page: 6, chars: 259, status: "indexed" },
    ]);
    expect(doc.pagesLikelyScan).toEqual([4]);
    expect([...new Set(doc.pages)]).toEqual([4, 6]);
  });

  test("the warnings say what to do for each", async () => {
    await read(PAGES);
    const byCode = Object.fromEntries(warnings.map((w) => [w.code, w.message]));
    expect(Object.keys(byCode).sort()).toEqual([
      "RAG_PAGES_LIKELY_SCAN",
      "RAG_PAGES_LOW_TEXT",
      "RAG_PAGES_WITHOUT_TEXT",
    ]);
    expect(byCode.RAG_PAGES_LIKELY_SCAN).toMatch(
      /^doc\.pdf: page 4 \(1 of 6\) may be scanned: .*run OCR.*keepPages/,
    );
    // Page 5 has an image: OCR can help there, and not on page 2
    expect(byCode.RAG_PAGES_LOW_TEXT).toMatch(
      /pages 2, 5 .*run OCR.*Nothing else is on page 2, so OCR won't find more there\./,
    );
  });

  test("a page number alone gets no OCR advice", async () => {
    await read([PAGE_NUMBER, BODY]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).not.toMatch(/run OCR/);
  });

  test("keepPages stops the warning for a page that was looked at", async () => {
    const doc = await read(PAGES, { keepPages: { "doc.pdf": [4] } });
    expect(doc.pageStats[3]).toEqual({
      page: 4,
      chars: 112,
      status: "indexed",
    });
    expect(doc.pagesLikelyScan).toBeUndefined();
    expect(warnings.map((w) => w.code)).not.toContain("RAG_PAGES_LIKELY_SCAN");
  });

  test("the dry run says so on the page's line", async () => {
    fs.writeFileSync(path.join(dir, "cli.pdf"), makePdf(PAGES));
    fs.writeFileSync(path.join(dir, ".ragrc.json"), "{}");
    const lines = [];
    jest.spyOn(console, "log").mockImplementation((l) => lines.push(l));
    await handleIngest(
      { dryRun: true, config: path.join(dir, ".ragrc.json") },
      path.join(dir, "cli.pdf"),
    );
    const out = lines.join("\n");
    expect(out).toMatch(/6 pages: 2 indexed, 1 blank, 3 flagged/);
    expect(out).toMatch(
      /p\.2 +2 chars {2}low text \(under 50\), and nothing else on the page/,
    );
    expect(out).toMatch(
      /p\.4 +112 chars {2}indexed, but may be a scan: only header or footer text/,
    );
    expect(out).toMatch(/p\.5 +2 chars {2}low text \(under 50\): run OCR/);
    expect(out).toMatch(/may be scanned.*\n {2}cli\.pdf: page 4 \(p\.4 112/);
  });
});

describe("pages that look like a scan under a header", () => {
  test.each(
    Object.entries({
      "a table pasted in as an image": [TABLE, HEADER, FOOTER].join("\n"),
      "a scan in strips": [STRIPS, HEADER].join("\n"),
      "a scan in a form": ["/Form Do", HEADER].join("\n"),
      "a scan with a header stamped first": [HEADER, FULL_SCAN].join("\n"),
      "a scan placed with two transforms": `q 0.5 0 0 0.5 0 0 cm q 1224 0 0 1584 0 0 cm /Im Do Q Q ${HEADER}`,
      "a page turned sideways": {
        stream: `${FULL_SCAN} BT /F1 10 Tf 0 1 -1 0 40 100 Tm (Case 2:26-cv-00184 Document 31-2 Filed 11/04/26 Page 7) Tj ET`,
        extra: "/Rotate 90",
      },
    }),
  )("%s", async (_, page) => {
    expect((await read([page])).pagesLikelyScan).toEqual([1]);
  });
});

describe("pages that don't", () => {
  test.each(
    Object.entries({
      "text over a background image": [FULL_SCAN, HEADER, BODY].join("\n"),
      "a header with a logo": [image(120, 60, 72, 700), HEADER].join("\n"),
      "a figure under a third of the page": [
        image(400, 350, 100, 300),
        HEADER,
        FOOTER,
      ].join("\n"),
      "a header alone": HEADER,
      "a header and a large drawing": `${HEADER} q 500 0 0 600 50 100 cm 0 0 1 1 re f Q`,
      "a scan whose text OCR has added": `${FULL_SCAN} BT 3 Tr /F1 10 Tf 72 760 Td (A short letter that fits in the top of the page, read by OCR.) Tj ET`,
    }),
  )("%s", async (_, page) => {
    const doc = await read([page]);
    expect(doc.pageStats[0].status).toBe("indexed");
    expect(doc.pagesLikelyScan).toBeUndefined();
    expect(warnings).toEqual([]);
  });
});

test("a page that shows more characters than were read is not text only", async () => {
  const unpdf = await import("unpdf");
  const data = makePdf([PAGE_NUMBER]);
  const seen = (chars) => inspectPages(unpdf, data, new Map([[1, chars]]));
  expect((await seen(2)).textOnly).toEqual([1]);
  expect((await seen(1)).textOnly).toEqual([]);
});

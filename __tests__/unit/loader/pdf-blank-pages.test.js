"use strict";

/**
 * A PDF page without text is either a scan, which needs OCR, or a blank
 * separator page, which doesn't (BenchSmoke's question on 4.5.0). Calling a
 * scan blank would hide it, so everything not known to be empty keeps the
 * OCR advice.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PDFLoader } = require("../../../src/loader/pdf-loader");
const { inspectPages } = require("../../../src/loader/pdf-page-content");
const { readDocuments } = require("../../../src/loader/document-reader");

/** A PDF with the given content stream on each page. */
function makePdf(streams) {
  const image = (extra) =>
    `<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /BitsPerComponent 1 ${extra} /Length 8 >>\nstream\nabcdefgh\nendstream`;
  const form = "q 612 0 0 792 0 0 cm /Im Do Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${streams.map((_, i) => `${7 + i * 2} 0 R`).join(" ")}] /Count ${streams.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    image("/ColorSpace /DeviceGray"),
    image("/ImageMask true"),
    `<< /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /XObject << /Im 4 0 R >> >> /Length ${form.length} >>\nstream\n${form}\nendstream`,
  ];
  streams.forEach((stream, i) =>
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Im 4 0 R /Mask 5 0 R /Form 6 0 R >> >> /Contents ${8 + i * 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ),
  );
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

const FULL_PAGE = "612 0 0 792 0 0 cm";
const CLIP = "0 0 612 792 re W* n";
const NOT_BLANK = {
  "an image": `q ${FULL_PAGE} /Im Do Q`,
  "an image after a clip": `q ${CLIP} ${FULL_PAGE} /Im Do Q`,
  "an image mask": `q ${FULL_PAGE} /Mask Do Q`,
  "an inline image": `q ${FULL_PAGE} BI /W 8 /H 8 /BPC 1 /CS /G ID abcdefgh EI Q`,
  "an image in a form": "/Form Do",
  "a drawing": "72 700 200 1 re f",
  "a line": "72 700 m 300 700 l S",
  "a gradient or other paint on a clip": `q ${CLIP} 10 10 50 50 re B Q`,
};
const BLANK = {
  "an empty page": "",
  "a clip and nothing in it": `q ${CLIP} Q`,
  "a word processor's empty line": `q ${CLIP} BT /F1 11 Tf 72 700 Td ( ) Tj ET Q`,
  "spaces with kerning": "BT /F1 11 Tf 72 700 Td [( ) -20 ( )] TJ ET",
};

let dir;
let warnings;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-pdf-blank-"));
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

const write = (name, streams) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, makePdf(streams));
  return file;
};

describe("blank PDF pages", () => {
  test.each(Object.entries(NOT_BLANK))("%s is not blank", async (_, stream) => {
    const [page] = await new PDFLoader().load(write("page.pdf", [stream]));
    expect(page.metadata).toEqual({ page: 1, chars: 0, noText: true });
  });

  test.each(Object.entries(BLANK))("%s is blank", async (_, stream) => {
    const [page] = await new PDFLoader().load(write("page.pdf", [stream]));
    expect(page.metadata).toEqual({
      page: 1,
      chars: 0,
      noText: true,
      blank: true,
    });
  });

  test("they are listed apart from scans and get no OCR warning", async () => {
    const text =
      "BT /F1 11 Tf 72 700 Td (A page with its own line of text, long enough to be indexed.) Tj ET";
    const file = write("mixed.pdf", [text, "", NOT_BLANK["an image"], ""]);
    const [doc] = await readDocuments(file, { baseDir: dir });
    expect(doc.pages).toEqual([1]);
    expect(doc.pagesBlank).toEqual([2, 4]);
    expect(doc.pagesWithoutText).toEqual([3]);
    expect(doc.pageStats.map((p) => p.status)).toEqual([
      "indexed",
      "blank",
      "no-text",
      "blank",
    ]);
    expect(warnings).toEqual([
      {
        code: "RAG_PAGES_WITHOUT_TEXT",
        message: expect.stringMatching(
          /^mixed\.pdf: no text on page 3 \(1 of 4\)/,
        ),
      },
    ]);
  });
});

/** The blank pages among pages without text */
const blankPages = async (unpdf, data, pages) =>
  (await inspectPages(unpdf, data, new Map(pages.map((page) => [page, 0]))))
    .blank;

describe("when the check can't be trusted, no page is called blank", () => {
  const data = makePdf(["", NOT_BLANK["an image"]]);

  test("a page that fails", async () => {
    const unpdf = await import("unpdf");
    expect(await blankPages(unpdf, data, [1, 2])).toEqual([1]);
    // Page 9 doesn't exist
    expect(await blankPages(unpdf, data, [1, 9])).toEqual([1]);
    expect(await blankPages(unpdf, Buffer.from("not a PDF"), [1])).toEqual([]);
  });

  test("a PDF.js that drops images without a sign", async () => {
    const unpdf = await import("unpdf");
    const { OPS } = await unpdf.getResolvedPDFJS();
    const silent = {
      // Its own OPS object, so the sample is tried on this version
      getResolvedPDFJS: async () => ({ OPS: { ...OPS } }),
      getDocumentProxy: (bytes, options) =>
        unpdf.getDocumentProxy(bytes, { ...options, stopAtErrors: false }),
    };
    expect(await blankPages(silent, data, [1, 2])).toEqual([]);
  });

  test("an unpdf without operator lists", async () => {
    expect(await blankPages({}, data, [1])).toEqual([]);
  });
});

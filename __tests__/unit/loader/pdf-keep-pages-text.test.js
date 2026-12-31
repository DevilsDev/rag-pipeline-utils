"use strict";

/**
 * keepPages goes by page number, so after a page is inserted a different
 * page took over the approval, and its reason, with no warning. An entry
 * with the page's text holds only while the page still says that. Found by
 * Kent Bodrov.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const Ajv = require("ajv");
const {
  readDocuments,
  loadDocuments,
} = require("../../../src/loader/document-reader");
const { tiedEntry } = require("../../../src/loader/keep-pages");
const { handleIngest } = require("../../../src/cli/handlers/ingest-handler");
const { ingest } = require("../../../src/cli/services/rag-service");
const {
  buildRagrcJsonSchema,
} = require("../../../src/config/enhanced-ragrc-schema");

const SCAN = "q 612 0 0 792 0 0 cm BI /W 8 /H 8 /BPC 1 /CS /G ID abcdefgh EI Q";
const text = (line, y = 400) =>
  `BT /F1 10 Tf 1 0 0 1 72 ${y} Tm (${line}) Tj ET`;

/** A minimal PDF with one content stream per page */
function makePdf(streams) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${streams.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${streams.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  streams.forEach((stream, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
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

const VACATION =
  "Full-time employees receive twenty days of paid vacation per year.";
const REMOTE =
  "Remote work is allowed two days per week with manager approval.";
const DIVIDER = "Part Two: Travel";
const REASON = "Section divider, checked";
const SOURCE = "handbook.pdf";
const APPROVED = { page: 2, reason: REASON, text: DIVIDER };

const V1 = [text(VACATION), text(DIVIDER), text(REMOTE)];
// A scanned page that gives only its page number, before the divider
const V2 = [text(VACATION), `${SCAN} ${text("2", 30)}`, ...V1.slice(1)];

let dir;
let file;
let warnings;
let lines;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-keep-text-"));
  file = path.join(dir, SOURCE);
  warnings = [];
  lines = [];
  jest
    .spyOn(process, "emitWarning")
    .mockImplementation((message, options) =>
      warnings.push({ message, code: options && options.code }),
    );
  for (const method of ["log", "error"]) {
    jest
      .spyOn(console, method)
      .mockImplementation((...a) => lines.push(a.join(" ")));
  }
});
afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const read = async (pages, ...entries) => {
  fs.writeFileSync(file, makePdf(pages));
  const options = { baseDir: dir, keepPages: { [SOURCE]: entries } };
  const [doc] = await readDocuments(file, options);
  return doc;
};
const codes = () => warnings.map((w) => w.code);

describe("a keepPages entry with the page's text", () => {
  test("keeps the page while the text is the same, with no warning", async () => {
    await read(V1, APPROVED);
    const docs = await loadDocuments(file, {
      baseDir: dir,
      keepPages: { [SOURCE]: [APPROVED] },
    });
    expect(docs[1]).toEqual({
      id: `${SOURCE}#1`,
      content: DIVIDER,
      metadata: {
        source: SOURCE,
        chunk: 1,
        page: 2,
        kept: true,
        keptReason: REASON,
      },
    });
    expect(warnings).toEqual([]);
  });

  test("an inserted page doesn't take over the approval; old and new text are shown", async () => {
    const doc = await read(V2, APPROVED);
    expect(doc.chunks).toEqual([VACATION, REMOTE]);
    expect(doc.pageStats.some((p) => p.kept || p.keptReason)).toBe(false);
    expect(doc.pagesLowText).toEqual([2, 3]);
    expect(doc.keepPagesChanged).toEqual([
      { page: 2, was: DIVIDER, now: "2", foundOn: [3], reason: REASON },
    ]);
    expect(codes()).toEqual(["RAG_PAGES_LOW_TEXT", "RAG_KEEP_PAGES_CHANGED"]);
    expect(warnings[1].message).toBe(
      [
        "handbook.pdf: page 2 changed since keepPages approved it, so the approval was not used.",
        '  p.2 approved: "Part Two: Travel" ("Section divider, checked")',
        '  p.2 now:      "2"',
        "  The approved text is on page 3 now.",
        "Check the file, then update the page and text in keepPages, or remove the entry.",
      ].join("\n"),
    );
    // The new page number, after a check, is enough to keep it again
    expect((await read(V2, { ...APPROVED, page: 3 })).pages).toEqual([1, 3, 4]);
  });

  test("an edited page needs a new check, and says when it is a full page or empty", async () => {
    const edited = await read(
      [V1[0], text("Part Two: Expenses"), V1[2]],
      APPROVED,
    );
    expect(edited.pages).toEqual([1, 3]);
    expect(edited.keepPagesChanged).toEqual([
      { page: 2, was: DIVIDER, now: "Part Two: Expenses", reason: REASON },
    ]);
    const full = await read([V1[0], V1[2]], APPROVED);
    expect(full.pages).toEqual([1, 2]);
    expect(full.keepPagesChanged[0].now).toBe(REMOTE);
    await read([V1[0], SCAN, V1[2]], APPROVED);
    expect(warnings.at(-1).message).toContain("p.2 now:      no text");
    const long = "Travel is booked by the office. ".repeat(20).trim();
    const rows = long.match(/.{1,60}(?: |$)/g);
    const page = rows.map((row, i) => text(row, 700 - i * 12)).join(" ");
    await read([V1[0], page], APPROVED);
    expect(warnings.at(-1).message).toMatch(
      /p\.2 now: {6}"Travel [^\n]{250,300}…" \(639 characters\)\n/,
    );
  });

  test("a page the file no longer has is reported once, with where its text went", async () => {
    const doc = await read([V1[1], V1[0]], { page: 3, text: DIVIDER }, 9);
    expect(doc.keepPagesChanged).toEqual([
      { page: 3, was: DIVIDER, foundOn: [1] },
    ]);
    expect(doc.keepPagesMissing).toEqual([9]);
    expect(
      warnings.find((w) => w.code === "RAG_KEEP_PAGES_CHANGED").message,
    ).toContain(
      "p.3 now:      the file has no such page\n  The approved text is on page 1 now.",
    );
  });

  test("whitespace and accent encoding don't count as a change", async () => {
    const cafe = [V1[0], text("Caf\\351 menu")];
    const doc = await read(cafe, { page: 2, text: " Cafe\u0301\n  menu " });
    expect(doc.pages).toEqual([1, 2]);
    expect(doc).not.toHaveProperty("keepPagesChanged");
  });

  test("a possible scan is reported again when its text changes", async () => {
    const header = "Case 2:26-cv-00184 Document 31-2 Filed 11/04/26 Page 7";
    const scan = (line) => [text(VACATION), `${SCAN} ${text(line, 760)}`];
    const entry = { page: 2, text: header };
    const same = await read(scan(header), entry);
    expect(same).not.toHaveProperty("pagesLikelyScan");
    const changed = await read(scan(`${header}1 of 80`), entry);
    expect(changed.pagesLikelyScan).toEqual([2]);
    expect(changed.keepPagesChanged).toHaveLength(1);
  });
});

describe("a keepPages entry without text", () => {
  test("works as before, and the warning gives the entry to use", async () => {
    const doc = await read(V1, { page: 2, reason: REASON });
    expect(doc.pages).toEqual([1, 2, 3]);
    expect(doc.pageStats[1]).toMatchObject({ kept: true, keptReason: REASON });
    expect(doc.keepPagesWithoutText).toEqual([APPROVED]);
    expect(codes()).toEqual(["RAG_KEEP_PAGES_NO_TEXT"]);
    const entry = warnings[0].message.split("\n").at(-1);
    warnings.length = 0;
    // Pasted as printed, it ties the approval and ends the warning
    expect((await read(V1, JSON.parse(entry))).pages).toEqual([1, 2, 3]);
    expect(warnings).toEqual([]);
  });

  test("is not mentioned for a page it does nothing for", async () => {
    const doc = await read(V1, 1);
    expect(doc).not.toHaveProperty("keepPagesWithoutText");
  });

  test("characters a terminal hides are printed as escapes", () => {
    const hidden = "a\u009b2J\u202eb\u200bc";
    const entry = tiedEntry({ page: 2, text: hidden });
    expect(entry).toBe('{ "page": 2, "text": "a\\u009b2J\\u202eb\\u200bc" }');
    expect(JSON.parse(entry).text).toBe(hidden);
  });
});

test("text must be a string with something in it, in the reader and both schemas", async () => {
  const schemas = [
    require("../../../.ragrc.schema.json"),
    buildRagrcJsonSchema(),
  ].map((schema) =>
    new Ajv({ strict: false }).compile(
      schema.properties.ingest.properties.keepPages,
    ),
  );
  for (const valid of schemas) {
    expect(valid({ [SOURCE]: [APPROVED] })).toBe(true);
  }
  for (const bad of ["", " ", 5, null]) {
    const entry = { page: 2, text: bad };
    for (const valid of schemas) {
      expect(valid({ [SOURCE]: [entry] })).toBe(false);
    }
    await expect(read(V1, entry)).rejects.toThrow(/keepPages.*must be/);
  }
});

describe("rag-pipeline ingest", () => {
  const config = (...entries) => ({
    pipeline: [
      { stage: "loader", name: "auto" },
      { stage: "embedder", name: "local" },
      {
        stage: "retriever",
        name: "file-store",
        config: { path: "index.json" },
      },
    ],
    ingest: { keepPages: { [SOURCE]: entries } },
  });
  const configFile = (...entries) => {
    const configPath = path.join(dir, ".ragrc.json");
    fs.writeFileSync(configPath, JSON.stringify(config(...entries)));
    return configPath;
  };

  test("prints the entries to use, then the old and new text after a change", async () => {
    fs.writeFileSync(file, makePdf(V1));
    await handleIngest(
      { config: configFile({ page: 2, reason: REASON }) },
      file,
    );
    const at = lines.findIndex((l) => l.includes("by number only"));
    expect(lines.slice(at + 1, at + 3)).toEqual([
      "  handbook.pdf:",
      '    { "page": 2, "reason": "Section divider, checked", "text": "Part Two: Travel" }',
    ]);

    const tied = configFile(JSON.parse(lines[at + 2]));
    lines.length = 0;
    await handleIngest({ config: tied }, file);
    expect(lines.join("\n")).not.toMatch(/by number only|changed since/);

    fs.writeFileSync(file, makePdf(V2));
    for (const dryRun of [true, false]) {
      lines.length = 0;
      await handleIngest({ config: tied, dryRun }, file);
      const changed = lines.findIndex((l) => l.includes("changed since"));
      expect(lines.slice(changed + 1)).toEqual([
        "  handbook.pdf:",
        '    p.2 approved: "Part Two: Travel" ("Section divider, checked")',
        '    p.2 now:      "2"',
        "    The approved text is on page 3 now.",
      ]);
    }
    const index = fs.readFileSync(path.join(dir, "index.json"), "utf8");
    expect(index).toContain(VACATION);
    expect(index).not.toContain(REASON);
  });

  test("ingest's summary has both", async () => {
    fs.writeFileSync(file, makePdf(V2));
    const summary = await ingest({
      config: config(APPROVED, 3),
      configDir: dir,
      inputPath: file,
      warnNoText: false,
    });
    expect(summary.pageReports[0]).toMatchObject({
      keepPagesChanged: [{ page: 2, was: DIVIDER, now: "2", foundOn: [3] }],
      keepPagesWithoutText: [{ page: 3, text: DIVIDER }],
    });
  });
});

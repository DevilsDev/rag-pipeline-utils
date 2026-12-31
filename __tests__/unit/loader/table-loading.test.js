"use strict";

/**
 * Tables in CSV, HTML, Word and PDF files keep their rows and columns, so
 * checkAnswer can tell which amount belongs to what (F-053 of rag-test).
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { tableMarkdown } = require("../../../src/loader/tables");
const { pagesAsMarkdown } = require("../../../src/loader/pdf-structure");
const { readDocument } = require("../../../src/loader/docx-loader");
const { CSVLoader } = require("../../../src/loader/csv-loader");
const { checkAnswer } = require("../../../src/grounding/check-answer");

const TICKETS = [
  ["Ticket", "Weekday price", "Weekend price"],
  ["Adult", "24 euros", "31 euros"],
  ["Student", "15 euros", "19 euros"],
];
const markdown = (rows) =>
  [rows[0], rows[0].map(() => "---"), ...rows.slice(1)]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
const td = (text, more) => ({ text, ...more });
const th = (text, more) => ({ text, header: true, ...more });

async function expectColumnsKept(content) {
  const sources = []
    .concat(content)
    .map((c, i) => ({ id: `t#${i}`, content: c }));
  const grounded = async (answer) =>
    (await checkAnswer({ answer, sources })).grounded;
  await expect(
    grounded("The weekend price of a student ticket is 19 euros."),
  ).resolves.toBe(true);
  await expect(
    grounded("The weekend price of a student ticket is 15 euros."),
  ).resolves.toBe(false);
  await expect(
    grounded("The weekend price of a student ticket is 31 euros."),
  ).resolves.toBe(false);
}

describe("tableMarkdown", () => {
  test("the first row names the columns when no cell is a header cell", () => {
    expect(tableMarkdown(TICKETS.map((row) => row.map((c) => td(c))))).toBe(
      markdown(TICKETS),
    );
  });

  test("merged header rows are joined, merged cells fill what they span", () => {
    expect(
      tableMarkdown(
        [
          [th("Ticket", { rowSpan: 2 }), th("Price", { colSpan: 2 })],
          [th("Weekday"), th("Weekend")],
          [td("Peak", { colSpan: 3 })],
          [td("Adult", { rowSpan: 2 }), td("24 euros"), td("31 euros")],
          [td("30 euros", { colSpan: 2 })],
        ],
        "Fares",
      ),
    ).toBe(
      `Fares\n\n${markdown([
        ["Ticket", "Price Weekday", "Price Weekend"],
        ["Peak", "", ""],
        ["Adult", "24 euros", "31 euros"],
        ["Adult", "30 euros", "30 euros"],
      ])}`,
    );
  });

  test("header cells at the start of the rows leave the columns unnamed", () => {
    expect(
      tableMarkdown([
        [th("Colour"), td("white")],
        [th("Weight"), td("135 kg")],
      ]),
    ).toBe(
      markdown([
        ["", ""],
        ["Colour", "white"],
        ["Weight", "135 kg"],
      ]),
    );
  });

  test("a pipe is escaped, with the backslashes before it; a path is not", () => {
    const rows = [
      [td("Path"), td("Flags")],
      [td("C:\\temp"), td("a|b \\| c")],
    ];
    expect(tableMarkdown(rows)).toBe(
      "| Path | Flags |\n| --- | --- |\n| C:\\temp | a\\|b \\\\\\| c |",
    );
  });

  test("null for one row, one column, only text, or a huge colspan", () => {
    expect(tableMarkdown([[td("a"), td("b")]])).toBeNull();
    expect(tableMarkdown([[td("a")], [td("b")]])).toBeNull();
    expect(
      tableMarkdown([
        [th("Question"), th("Answer")],
        [td("Returns?"), td("You can return it within 14 days.")],
      ]),
    ).toBeNull();
    expect(
      tableMarkdown([[td("a", { colSpan: 1000 })], [td("b"), td("c")]]),
    ).toBeNull();
  });
});

describe("CSV and Word", () => {
  test("a CSV row says which column each amount is from", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "table-loading-"));
    try {
      const file = path.join(dir, "tickets.csv");
      fs.writeFileSync(file, TICKETS.map((row) => row.join(",")).join("\n"));
      const [doc] = await new CSVLoader().load(file);
      await expectColumnsKept(doc.chunk());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a Word table is Markdown, also in a document without headings", async () => {
    const node = (type, children) => ({ type, children });
    const para = (value) => node("paragraph", [{ type: "text", value }]);
    const document = node("document", [
      para("Our prices."),
      node(
        "table",
        TICKETS.map((row) =>
          node(
            "tableRow",
            row.map((c) => node("tableCell", [para(c)])),
          ),
        ),
      ),
    ]);
    const read = readDocument(document);
    expect(read).toEqual({
      markdown: `Our prices.\n\n${markdown(TICKETS)}`,
      headings: 0,
    });
    await expectColumnsKept(read.markdown);
  });
});

describe("pagesAsMarkdown: PDF tables", () => {
  // A cell every 100 points, a row every `gap` points, 10 point text
  const place = (rows, { top = 700, gap = 20, left = 50 } = {}) =>
    rows.flatMap((row, r) =>
      row.flatMap((str, c) =>
        str
          ? [
              {
                str,
                transform: [10, 0, 0, 10, left + c * 100, top - r * gap],
                width: str.length * 5,
              },
            ]
          : [],
      ),
    );
  const pageText = (items) => pagesAsMarkdown([items])[0]?.markdown;

  test("lined-up cells are a table, with the text and the title around it", async () => {
    const text = pageText([
      ...place([["Ask us about anything else."]], { top: 760 }),
      ...place([["City line"]], { top: 725 }),
      ...place(TICKETS),
      ...place([["Prices are for one person."]], { top: 600 }),
    ]);
    expect(text).toBe(
      `Ask us about anything else.\n\nCity line\n\n${markdown(TICKETS)}\n\nPrices are for one person.`,
    );
    await expectColumnsKept(text);
  });

  test("a cell on two lines stays one cell", () => {
    const items = [
      ...place(TICKETS, { gap: 40 }),
      ...place([["", "", "in summer"]], { top: 688 }),
    ].sort((a, b) => b.transform[5] - a.transform[5]);
    expect(pageText(items)).toBe(
      markdown([
        ["Ticket", "Weekday price", "Weekend price in summer"],
        ...TICKETS.slice(1),
      ]),
    );
  });

  test("a name across the table heads the rows under it", () => {
    const rows = [
      TICKETS[0],
      ["City line", "", ""],
      TICKETS[1],
      ["Coast line", "", ""],
      TICKETS[2],
    ];
    expect(pageText(place(rows))).toBe(markdown(rows));
  });

  test("a table that goes on over the page keeps its column names", () => {
    const more = [
      ["Senior", "17 euros", "26 euros"],
      ["Child", "8 euros", "9 euros"],
      ["Family", "60 euros", "75 euros"],
    ];
    const second = (...pages) => pagesAsMarkdown(pages)[pages.length - 1];
    expect(second(place(TICKETS), place(more))).toEqual({
      markdown: markdown([TICKETS[0], ...more]),
      headings: false,
      continuesTable: true,
    });
    // Also after an empty page (null), not after one that may be a scan
    expect(second(place(TICKETS), null, place(more)).continuesTable).toBe(true);
    expect(second(place(TICKETS), [], place(more))).toBeNull();
    // Also with its columns elsewhere, when the values are of the same kind
    expect(second(place(TICKETS), place(more, { left: 120 }))).toEqual(
      second(place(TICKETS), place(more)),
    );
    const other = more.map(([name], i) => [name, `${i + 2} km`, `${i} hours`]);
    expect(second(place(TICKETS), place(other, { left: 120 }))).toBeNull();
    // Not without the page before
    expect(second(place(more))).toBeNull();
  });

  test("text that doesn't line up clearly stays as it is", () => {
    const prose = "crews worked at night and cleared 14 roads";
    const columns = Array.from({ length: 8 }, (_, r) =>
      [50, 300].map((x) => ({
        str: prose,
        transform: [10, 0, 0, 10, x, 700 - r * 12],
        width: 210,
      })),
    ).flat();
    expect(pageText(columns)).toBeUndefined();
    // A header over two columns stays text, the names under it are clear
    const merged = place([["", "", ""], ...TICKETS], { top: 720 });
    merged.push({
      str: "Price in euros",
      transform: [10, 0, 0, 10, 160, 720],
      width: 180,
    });
    merged.push({
      str: "Line",
      transform: [10, 0, 0, 10, 50, 720],
      width: 20,
    });
    expect(pageText(merged)).toBe(
      `${markdown(TICKETS)}\n\nPrice in euros Line`,
    );
    // Other text drawn between the cells
    const items = place(TICKETS);
    items.splice(4, 0, ...place([["A note"]], { top: 300 }));
    expect(pageText(items)).toMatch(/\| Student .*\n\nA note$/);
    // Items without a position
    expect(pageText([{ str: "a" }])).toBeUndefined();
  });
});

test("a PDF file with a table gives a Markdown table, in the library and the MCP server", async () => {
  const { PDFLoader } = require("../../../src/loader/pdf-loader");
  const {
    readPassages,
  } = require("../../../packages/rag-mcp-server/lib/documents");
  const file = path.join(__dirname, "../../fixtures/pdf-problems/table.pdf");
  const [page] = await new PDFLoader().load(file);
  const chunks = page.chunk();
  expect(chunks.join("\n")).toContain(
    "| Ticket | Weekday price | Weekend price | Booking fee |\n| --- | --- | --- | --- |\n| Adult | 24 euros | 31 euros | 3 euros |",
  );
  await expectColumnsKept(chunks);
  // The page's length is that of its plain text
  expect(page.metadata.chars).toBeGreaterThan(300);
  const passages = await readPassages(file);
  expect(passages.map((p) => p.text)).toEqual(chunks);
});

test("a short last page of a table is indexed with its column names", async () => {
  const { loadDocuments } = require("../../../src/loader/document-reader");
  const {
    readPassages,
  } = require("../../../packages/rag-mcp-server/lib/documents");
  const name = "table-over-pages.pdf";
  const file = path.join(__dirname, "../../fixtures/pdf-problems", name);
  // Page 2 has 43 characters, under the floor for a page that may be a scan
  const documents = await loadDocuments(file);
  const texts = documents.map((d) => d.content);
  expect(texts[1]).toBe(
    "# Limits\n\n| Policy | Theft | Fire | Water damage |\n| --- | --- | --- | --- |\n| Premium | 1,500 euros | 9,000 euros | 2,500 euros |",
  );
  const passages = await readPassages(file);
  expect(passages.map((p) => p.text)).toEqual(texts);
});

test("the MCP server's copies are the same files", () => {
  const read = (...parts) =>
    fs.readFileSync(path.join(__dirname, "../../..", ...parts), "utf8");
  for (const name of [
    "tables.js",
    "pdf-tables.js",
    "pdf-structure.js",
    "pdf-page-content.js",
  ]) {
    expect(read("packages/rag-mcp-server/lib", name)).toBe(
      read("src/loader", name),
    );
  }
});

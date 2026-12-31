/**
 * HTML pages with headings are chunked by section, like Markdown and Word
 * (F-016 of the 4.2.1 new-user test run, rechecked on 4.3.0).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

let jsdomAvailable = true;
try {
  require("jsdom");
} catch {
  jsdomAvailable = false;
}
const maybe = jsdomAvailable ? describe : describe.skip;

maybe("HTMLLoader headings", () => {
  const {
    HTMLLoader,
    headingsMarkdown,
  } = require("../../../src/loader/html-loader");
  const { JSDOM } = require("jsdom");

  const PAGE = `<!DOCTYPE html><html><head><title>IT</title><style>h1 { color: red }</style></head>
<body><header><h1>IT support</h1></header>
<h2>VPN errors</h2><p>Error ZX-4417 means the VPN certificate has expired.</p>
<h2>Passwords</h2><ul><li><p>At least 14 characters.</p></li><li>Changed every year.</li></ul>
<script>var ignored = "not text";</script></body></html>`;

  test("headingsMarkdown maps headings and blocks, without scripts or nested repeats", () => {
    const doc = new JSDOM(PAGE).window.document;
    expect(headingsMarkdown(doc)).toBe(
      "# IT support\n\n## VPN errors\n\nError ZX-4417 means the VPN certificate has expired.\n\n## Passwords\n\nAt least 14 characters.\n\nChanged every year.",
    );
    expect(
      headingsMarkdown(new JSDOM("<p>No headings here.</p>").window.document),
    ).toBeNull();
  });

  test("load() returns one chunk per section, each starting with its headings", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-html-"));
    const file = path.join(dir, "it.html");
    fs.writeFileSync(file, PAGE);
    try {
      const [doc] = await new HTMLLoader().load(file);
      const chunks = doc.chunk();
      expect(chunks).toHaveLength(2);
      expect(chunks[0]).toMatch(
        /^# IT support\n## VPN errors\n\nError ZX-4417/,
      );
      expect(chunks[1]).toMatch(/^# IT support\n## Passwords\n\n/);
      expect(chunks.join(" ")).not.toContain("ignored");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a page without headings is chunked as before", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-html-"));
    const file = path.join(dir, "plain.html");
    fs.writeFileSync(file, "<html><body><p>One. Two.</p></body></html>");
    try {
      const [doc] = await new HTMLLoader().load(file);
      expect(doc.chunk().join(" ")).toContain("One. Two.");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

maybe("HTML tables", () => {
  const { JSDOM } = require("jsdom");
  const {
    HTMLLoader,
    headingsMarkdown,
  } = require("../../../src/loader/html-loader");
  const rows =
    "<tr><th>Day</th><th>Opens</th></tr><tr><td>Monday</td><td>9<br>AM</td></tr>";
  const table = "| Day | Opens |\n| --- | --- |\n| Monday | 9 AM |";
  const read = (html) => headingsMarkdown(new JSDOM(html).window.document);

  test("a table of data is Markdown, with its caption above it", () => {
    expect(
      read(
        `<h1>Shop</h1><table><caption>Hours</caption>${rows}</table><p>Bye</p>`,
      ),
    ).toBe(`# Shop\n\nHours\n\n${table}\n\nBye`);
  });

  test("a table that lays out the page is text; the table in it is kept", () => {
    expect(
      read(
        `<h1>Shop</h1><table><tr><td>Menu</td><td>Hours<table>${rows}</table></td></tr><tr><td>x</td><td>y</td></tr></table>`,
      ),
    ).toBe(`# Shop\n\nMenu\n\nHours\n\n${table}\n\nx\n\ny`);
  });

  test("a page without headings keeps its table and all its text", async () => {
    const fs = require("fs");
    const path = require("path");
    const dir = fs.mkdtempSync(
      path.join(require("os").tmpdir(), "html-table-"),
    );
    try {
      const file = path.join(dir, "a.html");
      fs.writeFileSync(file, `<div>Hello<table>${rows}</table>there</div>`);
      const [doc] = await new HTMLLoader().load(file);
      expect(doc.chunk()).toEqual([`Hello\n\n${table}\n\nthere`]);
      // The MCP server has its own HTML reader
      const {
        readPassages,
      } = require("../../../packages/rag-mcp-server/lib/documents");
      const [passage] = await readPassages(file);
      expect(passage.text).toBe(doc.chunk()[0]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

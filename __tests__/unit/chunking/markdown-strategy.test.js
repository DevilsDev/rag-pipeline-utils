const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  chunkMarkdown,
  markdownChunk,
} = require("../../../src/chunking/strategies/markdown");
const { ChunkingEngine } = require("../../../src/chunking/chunking-engine");
const { MarkdownLoader } = require("../../../src/loader/markdown-loader");

const HANDBOOK = `---
title: Handbook
owner: people-team
---
# Leave policy

Employees get 25 vacation days per year.

## Vacation

Book vacation two weeks ahead.

| Country | Days |
| ------- | ---- |
| Canada  | 20   |
| France  | 25   |

### Example

\`\`\`sh
# not a heading
book-leave --days 3
\`\`\`

## Sick leave

Tell your manager on the first day.

Remote work
-----------

Two days a week.
`;

describe("chunkMarkdown", () => {
  test("splits along headings and starts each chunk with its heading path", () => {
    const chunks = chunkMarkdown(HANDBOOK, { chunkSize: 300 });
    expect(chunks.map((c) => c.headings)).toEqual([
      ["Leave policy"],
      ["Leave policy", "Vacation"],
      ["Leave policy", "Vacation", "Example"],
      ["Leave policy", "Sick leave"],
      ["Leave policy", "Remote work"],
    ]);
    expect(chunks[3].text).toBe(
      "# Leave policy\n## Sick leave\n\nTell your manager on the first day.",
    );
  });

  test("drops front matter", () => {
    const text = chunkMarkdown(HANDBOOK)
      .map((c) => c.text)
      .join("\n");
    expect(text).not.toContain("people-team");
  });

  test("a # line inside a code block is not a heading", () => {
    const chunks = chunkMarkdown(HANDBOOK, { chunkSize: 300 });
    expect(chunks.some((c) => c.headings.includes("not a heading"))).toBe(
      false,
    );
    expect(chunks[2].text).toContain(
      "```sh\n# not a heading\nbook-leave --days 3\n```",
    );
  });

  test("keeps a table whole with the text of its section", () => {
    const [, vacation] = chunkMarkdown(HANDBOOK, { chunkSize: 300 });
    expect(vacation.text).toContain(
      "| Country | Days |\n| ------- | ---- |\n| Canada  | 20   |\n| France  | 25   |",
    );
    expect(vacation.text).toContain("Book vacation two weeks ahead.");
  });

  test("reads setext headings", () => {
    const chunks = chunkMarkdown(
      "Title\n=====\n\nIntro.\n\nPart\n----\n\nBody.",
    );
    expect(chunks).toEqual([
      { text: "# Title\n\nIntro.", headings: ["Title"] },
      { text: "# Title\n## Part\n\nBody.", headings: ["Title", "Part"] },
    ]);
  });

  test("a heading resets deeper headings but keeps shallower ones", () => {
    const chunks = chunkMarkdown("# A\n## B\n### C\nc\n## D\nd\n# E\ne");
    expect(chunks.map((c) => c.headings)).toEqual([
      ["A", "B", "C"],
      ["A", "D"],
      ["E"],
    ]);
  });

  test("text before the first heading has no heading path", () => {
    expect(chunkMarkdown("Preface.\n\n# One\n\nBody.")[0]).toEqual({
      text: "Preface.",
      headings: [],
    });
  });

  test("includeHeadings: false leaves the headings out of the text", () => {
    const chunks = chunkMarkdown("# A\n\nBody.", { includeHeadings: false });
    expect(chunks).toEqual([{ text: "Body.", headings: ["A"] }]);
  });

  test("a long table is cut between rows and every piece repeats the header", () => {
    const rows = Array.from(
      { length: 40 },
      (_, i) => `| row ${i} | value ${i} |`,
    );
    const md = `# T\n\n| a | b |\n|---|---|\n${rows.join("\n")}`;
    const chunks = chunkMarkdown(md, { chunkSize: 150 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const { text } of chunks) {
      expect(text.length).toBeLessThanOrEqual(150);
      expect(text).toMatch(/^# T\n\n\| a \| b \|\n\|---\|---\|\n\| row \d+/);
    }
    const allRows = chunks.flatMap((c) =>
      c.text.split("\n").filter((l) => l.startsWith("| row")),
    );
    expect(allRows).toEqual(rows);
  });

  test("a long code block is cut between lines and every piece keeps its fences", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `x${i} = ${i} * 2`);
    const md = `## Code\n\n~~~python\n${lines.join("\n")}\n~~~`;
    const chunks = chunkMarkdown(md, { chunkSize: 120 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const { text } of chunks) {
      expect(text.length).toBeLessThanOrEqual(120);
      expect(text).toMatch(/^## Code\n\n~~~python\n[\s\S]+\n~~~$/);
    }
  });

  test("long text is cut at sentence and word breaks within the limit", () => {
    const sentence = "Leave must be approved by a manager before it starts. ";
    const md = `# Policy\n\n${sentence.repeat(30)}`;
    const chunks = chunkMarkdown(md, { chunkSize: 200 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const { text } of chunks) {
      expect(text.length).toBeLessThanOrEqual(200);
      expect(text.startsWith("# Policy\n\n")).toBe(true);
    }
  });

  test("small blocks of one section share a chunk", () => {
    const chunks = chunkMarkdown("# A\n\none\n\ntwo\n\nthree", {
      chunkSize: 100,
    });
    expect(chunks).toEqual([
      { text: "# A\n\none\n\ntwo\n\nthree", headings: ["A"] },
    ]);
  });

  test("a heading path longer than half the chunk keeps only the nearest heading", () => {
    const long = "x".repeat(40);
    const md = `# ${long}\n## ${long}\n### Near\n\nBody.`;
    const [chunk] = chunkMarkdown(md, { chunkSize: 100 });
    expect(chunk.text).toBe("### Near\n\nBody.");
    expect(chunk.headings).toEqual([long, long, "Near"]);
  });

  test("decodeEntities decodes text but not code", () => {
    const md = "# Tom &amp; Jerry\n\nA &lt; B\n\n```\na &amp;&amp; b\n```";
    const [chunk] = chunkMarkdown(md, { decodeEntities: true });
    expect(chunk.text).toBe(
      "# Tom & Jerry\n\nA < B\n\n```\na &amp;&amp; b\n```",
    );
    expect(chunk.headings).toEqual(["Tom & Jerry"]);
  });

  test("a document of headings only still yields its text", () => {
    expect(chunkMarkdown("# Only\n## Headings")).toEqual([
      { text: "# Only\n## Headings", headings: [] },
    ]);
  });

  test("an unclosed code fence runs to the end of the document", () => {
    const [chunk] = chunkMarkdown("# A\n\n```\ncode\n# still code");
    expect(chunk.headings).toEqual(["A"]);
    expect(chunk.text).toContain("# still code");
  });

  test("handles CRLF line endings", () => {
    expect(chunkMarkdown("# A\r\n\r\nBody.\r\n")).toEqual([
      { text: "# A\n\nBody.", headings: ["A"] },
    ]);
  });

  test("blank or non-string input gives no chunks", () => {
    expect(chunkMarkdown("")).toEqual([]);
    expect(chunkMarkdown("  \n ")).toEqual([]);
    expect(chunkMarkdown(null)).toEqual([]);
  });
});

describe("markdown strategy in the ChunkingEngine", () => {
  test("is registered and returns strings", () => {
    const engine = new ChunkingEngine();
    expect(engine.listStrategies()).toContain("markdown");
    expect(markdownChunk("# A\n\nBody.")).toEqual(["# A\n\nBody."]);
    const chunks = engine.chunk(HANDBOOK, {
      strategy: "markdown",
      chunkSize: 300,
    });
    expect(chunks).toHaveLength(5);
    expect(chunks.every((c) => typeof c === "string")).toBe(true);
  });
});

describe("MarkdownLoader", () => {
  test("chunks a file along its headings", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-md-chunk-"));
    try {
      const file = path.join(dir, "handbook.md");
      fs.writeFileSync(file, HANDBOOK);
      const docs = await new MarkdownLoader().load(file);
      const chunks = docs.flatMap((d) => d.chunk());
      expect(chunks[0]).toBe(
        "# Leave policy\n\nEmployees get 25 vacation days per year.",
      );
      expect(chunks.some((c) => c.includes("| Canada  | 20   |"))).toBe(true);
      expect(chunks.every((c) => c.length <= 1000)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

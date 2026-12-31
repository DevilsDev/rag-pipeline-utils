"use strict";

/**
 * An amount in a PDF keeps its owner over page breaks and chunks: the policy
 * named in a heading, a table row, a list's first line or the start of the
 * sentence. The right amount passes checkAnswer, and the other policy's doesn't.
 */

const { pagesAsMarkdown } = require("../../../src/loader/pdf-structure");
const { chunkMarkdown } = require("../../../src/chunking/strategies/markdown");
const { checkAnswer } = require("../../../src/grounding/check-answer");

// Lines from the top of a page. A line is a string, an array of cells, or
// { text, size, font, gap }
function page(lines, { top = 700 } = {}) {
  let y = top;
  return lines.flatMap((line) => {
    const {
      text,
      size = 10,
      font = "body",
      gap = 20,
    } = line.text ? line : { text: line };
    y -= gap;
    return [text].flat().flatMap((str, c) =>
      str
        ? [
            {
              str,
              fontName: font,
              transform: [size, 0, 0, size, 50 + c * 120, y],
              width: str.length * size * 0.5,
              hasEOL: true,
            },
          ]
        : [],
    );
  });
}
const heading = (text, size = 16) => ({ text, size, font: "bold", gap: 30 });
const FILLER =
  "The office is open on working days and answers letters within a week.";
const markdownOf = (...pages) => pagesAsMarkdown(pages.map((p) => page(p)));
const passes = async (answer, content) => {
  const sources = []
    .concat(content)
    .map((c, i) => ({ id: `s${i}`, content: c }));
  const result = await checkAnswer({ answer, sources });
  return result.grounded;
};
async function expectOwner(content, own, swapped) {
  expect([own, await passes(own, content)]).toEqual([own, true]);
  expect([swapped, await passes(swapped, content)]).toEqual([swapped, false]);
}

const HEADER = ["Coverage", "Limit", "Excess"];
const STANDARD = [
  ["Theft", "500 euros", "50 euros"],
  ["Glass", "150 euros", "80 euros"],
  ["Storm", "700 euros", "90 euros"],
];
const PREMIUM = [
  ["Theft", "1,500 euros", "10 euros"],
  ["Glass", "400 euros", "13 euros"],
  ["Storm", "3,000 euros", "14 euros"],
];
const RIGHT = "The Premium policy has a storm limit of 3,000 euros.";
const SWAPPED = "The Standard policy has a storm limit of 3,000 euros.";

describe("the owner of an amount is on the page before", () => {
  test.each([
    ["the header is repeated", [HEADER]],
    ["the header is not repeated", []],
  ])("a policy in a heading above its table, %s", async (_, header) => {
    const [first, second] = markdownOf(
      [
        FILLER,
        heading("Standard policy"),
        HEADER,
        ...STANDARD,
        heading("Premium policy"),
        HEADER,
        PREMIUM[0],
      ],
      [...header, ...PREMIUM.slice(1)],
    );
    expect(second.markdown).toMatch(
      /^# Premium policy\n\n\| Coverage \| Limit \| Excess \|/,
    );
    await expectOwner([first.markdown, second.markdown], RIGHT, SWAPPED);
  });

  test("a policy in a row of the table above its rows", async () => {
    const [first, second] = markdownOf(
      [
        HEADER,
        ["Standard policy"],
        ...STANDARD,
        ["Premium policy"],
        PREMIUM[0],
      ],
      PREMIUM.slice(1),
    );
    expect(second.markdown).toContain("| Premium policy |  |  |\n| Glass |");
    await expectOwner([first.markdown, second.markdown], RIGHT, SWAPPED);
  });

  test("a policy as the last row of the page, its rows on the next", async () => {
    const [first, second] = markdownOf(
      [HEADER, ["Standard policy"], ...STANDARD, ["Premium policy"]],
      PREMIUM,
    );
    await expectOwner([first.markdown, second.markdown], RIGHT, SWAPPED);
  });

  test("a policy that introduces a list", async () => {
    const [first, second] = markdownOf(
      ["The Premium policy covers:", "• Theft up to 1,500 euros"],
      ["• Glass up to 400 euros", "• Storm up to 3,000 euros", FILLER],
    );
    expect(second.markdown).toMatch(/^The Premium policy covers:\n/);
    expect(second.markdown).toContain("- Storm up to 3,000 euros\n");
  });

  test("a sentence cut by the page break is whole on both pages", () => {
    const [first, second] = markdownOf(
      [FILLER, "The Premium policy covers storm damage up to"],
      ["3,000 euros a year. " + FILLER],
    );
    const whole =
      "The Premium policy covers storm damage up to 3,000 euros a year.";
    expect(first.markdown).toContain(whole);
    expect(second.markdown).toContain(whole);
  });

  test("a row cut by the page break is whole", () => {
    const [first, second] = markdownOf(
      [HEADER, STANDARD[0], ["Glass and", "400 euros", "13 euros"]],
      [["mirrors"], ["Storm", "3,000 euros", "14 euros"]],
    );
    expect(first.markdown).toContain("| Glass and mirrors | 400 euros |");
    expect(second.markdown).not.toContain("mirrors");
  });
});

describe("headings", () => {
  test("are read from size and font, and end where the next one starts", () => {
    const [first, second] = markdownOf(
      [
        heading("Travel insurance", 20),
        FILLER,
        heading("Standard policy", 14),
        FILLER,
      ],
      [FILLER, heading("Premium policy", 14), FILLER],
    );
    expect(first.markdown).toBe(
      `# Travel insurance\n\n${FILLER}\n\n## Standard policy\n\n${FILLER}`,
    );
    expect(second.markdown).toBe(
      `# Travel insurance\n\n## Standard policy\n\n${FILLER}\n\n## Premium policy\n\n${FILLER}`,
    );
  });

  test("pages of plain text stay as they are", () => {
    expect(markdownOf([FILLER, FILLER], [FILLER])).toEqual([null, null]);
    // A bold sentence, and a line with one large symbol
    expect(
      markdownOf([
        FILLER,
        { text: "Always lock the door when you leave.", font: "bold" },
        FILLER,
      ]),
    ).toEqual([null]);
  });

  test("the page after one without text starts anew", () => {
    const pages = [
      page([heading("Premium policy"), FILLER, FILLER]),
      [],
      page([FILLER]),
    ];
    expect(pagesAsMarkdown(pages)[2]).toBeNull();
    pages[1] = null; // known to be empty
    expect(pagesAsMarkdown(pages)[2].markdown).toMatch(/^# Premium policy/);
  });

  test("page headers and footers are not between a table's rows", async () => {
    const at = (y, text) => page([{ text, size: 8, gap: 0 }], { top: y });
    const pages = [
      [
        ...at(780, "Acme handbook"),
        ...page([
          FILLER,
          heading("Standard policy"),
          HEADER,
          ...STANDARD,
          heading("Premium policy"),
          HEADER,
          PREMIUM[0],
        ]),
        ...at(30, "Page 1 of 2"),
      ],
      [
        ...at(780, "Acme handbook"),
        ...page([...PREMIUM.slice(1), FILLER]),
        ...at(30, "Page 2 of 2"),
      ],
    ];
    const [first, second] = pagesAsMarkdown(pages);
    expect(second.markdown).toMatch(/^# Premium policy\n\n\| Coverage/);
    expect(second.markdown).toMatch(/Acme handbook\nPage 2 of 2$/);
    await expectOwner([first.markdown, second.markdown], RIGHT, SWAPPED);
  });
});

describe("a table or list longer than a chunk, in any format", () => {
  const rows = (n, factor) =>
    Array.from(
      { length: n },
      (_, i) =>
        `| Item ${String.fromCharCode(65 + i)}${i} | ${100 + i * factor} euros |`,
    );
  const table = ["| Coverage | Limit |", "| --- | --- |"];

  test("repeats the name above it and the row that names the group", async () => {
    const text = [
      "Limits for 2026",
      "",
      ...table,
      "| Standard policy |  |",
      ...rows(20, 3),
      "| Premium policy |  |",
      ...rows(20, 70),
    ]
      .join("\n")
      .replace(/\|$/gm, "| 1 day |")
      .replace("| Limit | 1 day |", "| Limit | Wait |")
      .replace("| --- | 1 day |", "| --- | --- |")
      .replace(/policy \|  \| 1 day \|/g, "policy |  |  |");
    const chunks = chunkMarkdown(text, { chunkSize: 400 }).map((c) => c.text);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(400);
      expect(chunk).toMatch(
        /^Limits for 2026\n\n\| Coverage \| Limit \| Wait \|\n\| --- \| --- \| --- \|\n\| (Standard|Premium) policy \|/,
      );
    }
    // No row is lost or repeated
    const all = chunks.join("\n").match(/^\| Item .*$/gm);
    expect(all).toHaveLength(40);
    await expectOwner(
      chunks,
      "The Premium policy has a limit of 1,430 euros for Item T19.",
      "The Standard policy has a limit of 1,430 euros for Item T19.",
    );
  });

  test("repeats the line that introduces a list", () => {
    const items = rows(20, 70).map((r) => `- ${r.replace(/[|]/g, "").trim()}`);
    for (const gap of ["\n", "\n\n"]) {
      const chunks = chunkMarkdown(
        `The Premium policy covers:${gap}${items.join("\n")}`,
        { chunkSize: 200 },
      ).map((c) => c.text);
      expect(chunks.length).toBeGreaterThan(1);
      for (const chunk of chunks) {
        expect(chunk.startsWith(`The Premium policy covers:${gap}- `)).toBe(
          true,
        );
        expect(chunk.length).toBeLessThanOrEqual(200);
      }
    }
  });
});

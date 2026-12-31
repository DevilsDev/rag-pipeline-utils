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

describe("layouts around a table", () => {
  const LONG = [FILLER, FILLER, { text: FILLER, gap: 40 }];
  const both = (title) => [
    title("Standard"),
    HEADER,
    ...STANDARD,
    ...LONG,
    title("Premium"),
    HEADER,
    ...PREMIUM,
  ];

  test.each([
    ["a caption", "", (p) => `Table 1. Limits and excess of the ${p} policy.`],
    [
      "a long title",
      "**",
      (p) => `Limits and excess for all members on the ${p} policy`,
    ],
  ])("%s names the table under it", async (_, mark, title) => {
    const [{ markdown }] = markdownOf(both(title));
    expect(markdown).toContain(
      `${title("Premium").replace(/\.$/, "")}${mark}\n\n| Coverage |`,
    );
    await expectOwner(markdown, RIGHT, SWAPPED);
  });

  const start = [
    heading("Standard policy"),
    HEADER,
    ...STANDARD,
    heading("Premium policy"),
    HEADER,
    PREMIUM[0],
  ];
  test.each([
    ["a note under the first part", [[...start, "* Per year and household."]]],
    ["a page of text between", [start, [FILLER, FILLER, FILLER]]],
    ["a page with a heading between", [start, [heading("Notice"), FILLER]]],
  ])("a table goes on after %s", async (_, before) => {
    for (const header of [[], [HEADER]]) {
      const pages = markdownOf(...before, [...header, ...PREMIUM.slice(1)]);
      const contents = pages.filter(Boolean).map((p) => p.markdown);
      expect(contents[contents.length - 1]).toMatch(/^# Premium policy\n\n\|/);
      await expectOwner(contents, RIGHT, SWAPPED);
    }
  });

  // Both policies in one table, a note, then the rest of the second one
  test.each([
    ["a footnote", "* Per year and household.", []],
    ["a sentence", "Amounts apply per claim and include all taxes.", []],
    ["a footnote on the next page", [], "* Per year and household."],
  ])("the name of a group holds after %s", async (_, under, above) => {
    for (const header of [[], [HEADER]]) {
      const pages = markdownOf(
        [
          HEADER,
          ["Standard policy"],
          ...STANDARD,
          ["Premium policy"],
          PREMIUM[0],
          ...[under].flat(),
        ],
        [...[above].flat(), ...header, ...PREMIUM.slice(1), FILLER],
      );
      const contents = pages.map((p) => p.markdown);
      expect(contents[1]).toContain("| Premium policy |  |  |\n| Glass |");
      await expectOwner(contents, RIGHT, SWAPPED);
    }
  });

  test("a line that introduces another table ends the one before", () => {
    const pages = markdownOf(
      [heading("Standard policy"), HEADER, ...STANDARD],
      ["The Plus policy has these limits, for each claim:", ...PREMIUM],
    );
    expect(pages[1]?.markdown ?? "").not.toMatch(/\| Coverage \|/);
  });

  test("a table keeps its title when its other columns are on the next page", () => {
    const pages = markdownOf(
      ["Table 1. The Premium policy", HEADER, ...PREMIUM],
      [
        ["Coverage", "Days", "Share"],
        ["Theft", "12", "10%"],
        ["Glass", "14", "20%"],
        ["Storm", "15", "30%"],
      ],
      [HEADER, ...STANDARD],
    );
    expect(pages[1].markdown).toMatch(/^Table 1\. The Premium policy\n\n\| C/);
    expect(pages[2]?.markdown).not.toMatch(/Premium/);
  });

  test("a column that only the next page has is without a name", () => {
    const [, second] = markdownOf(
      ["Table 1. The Premium policy", HEADER, ...PREMIUM.slice(0, 2)],
      [
        ["Storm", "3,000 euros", "14 euros", "12"],
        ["Flood", "2,000 euros", "15 euros", "16"],
      ],
    );
    expect(second.markdown).toContain("| Coverage | Limit | Excess |  |");
    expect(second.markdown).toContain(
      "| Storm | 3,000 euros | 14 euros | 12 |",
    );
  });

  test("two lists side by side are one table", () => {
    const [{ markdown }] = markdownOf([
      ["Coverage", "Limit", "Coverage", "Limit"],
      ["Theft", "500 euros", "Storm", "700 euros"],
      ["Glass", "150 euros", "Flood", "900 euros"],
      ["Fire", "800 euros", "", ""],
    ]);
    expect(markdown).toBe(
      [
        "| Coverage | Limit |",
        "| --- | --- |",
        "| Theft | 500 euros |",
        "| Glass | 150 euros |",
        "| Fire | 800 euros |",
        "| Storm | 700 euros |",
        "| Flood | 900 euros |",
      ].join("\n"),
    );
  });

  test.each([
    ["dots", (r) => `${r[0].padEnd(20, ".")}${r[1].padStart(16, ".")}`],
    ["bars", (r) => `| ${r[0].padEnd(18)} | ${r[1].padStart(13)} |`],
  ])("a table drawn with %s", (_, draw) => {
    const rows = [["Coverage", "Limit"], ...PREMIUM].map(draw);
    const line = "-".repeat(36);
    const [{ markdown }] = markdownOf([rows[0], line, ...rows.slice(1), line]);
    expect(markdown).toMatch(/^\| Coverage \| Limit \|/);
    expect(markdown).toContain("| Storm | 3,000 euros |");
    expect(markdown).not.toMatch(/\.{4}|-{4}/);
  });

  test("a page's footer in the middle of a table's text", () => {
    const footer = page(["Head office, Springfield"], { top: 60 });
    const [one, two] = pagesAsMarkdown([
      [...page([FILLER, heading("Premium policy"), FILLER]), ...footer],
      [...page([HEADER]), ...footer, ...page(PREMIUM, { top: 680 })],
    ]);
    expect(one.markdown).toMatch(/Springfield$/);
    expect(two.markdown).toContain(
      "| Coverage | Limit | Excess |\n| --- | --- | --- |\n| Theft |",
    );
    expect(two.markdown).toMatch(/Springfield$/);
  });

  test("the same rows after a page between are another table", () => {
    const pages = markdownOf(
      [heading("Standard policy"), HEADER, ...STANDARD],
      [heading("Premium policy"), FILLER],
      [HEADER, ...PREMIUM],
    );
    expect(pages[2].markdown).toMatch(/^# Premium policy\n\n\| Coverage/);
  });

  test("a name given once in the first column holds for the rows under it", async () => {
    const named = (name, rows) =>
      rows.map((row, i) => [i === 0 ? name : "", ...row]);
    const [first, second] = markdownOf(
      [
        ["Policy", ...HEADER],
        ...named("Standard", STANDARD),
        ...named("Premium", PREMIUM).slice(0, 2),
      ],
      [["", ...PREMIUM[2]]],
    );
    expect(second.markdown).toContain("| Premium | Storm | 3,000 euros |");
    await expectOwner([first.markdown, second.markdown], RIGHT, SWAPPED);
  });

  test("names of groups in a table with rows as close as lines", async () => {
    const close = (rows) => rows.map((text) => ({ text, gap: 13 }));
    const [{ markdown }] = markdownOf(
      close([
        HEADER,
        ["Standard policy"],
        ...STANDARD,
        ["Premium policy"],
        ...PREMIUM,
      ]),
    );
    expect(markdown).toContain("| Premium policy |  |  |");
    await expectOwner(markdown, RIGHT, SWAPPED);
  });

  test("a policy named only in the page header", async () => {
    const pages = [
      ["Standard policy", STANDARD],
      ["Premium policy", PREMIUM],
    ].map(([name, rows]) => [
      ...page([{ text: name, size: 8, gap: 0 }], { top: 780 }),
      ...page([FILLER, HEADER, ...rows, FILLER]),
    ]);
    const read = pagesAsMarkdown(pages);
    expect(read[1].markdown).toMatch(/^# Premium policy\n/);
    await expectOwner(
      read.map((p) => p.markdown),
      RIGHT,
      SWAPPED,
    );
  });
});

describe("column names in PDF tables", () => {
  // Cells as [text, left, right] on lines from the top of a page
  const placed = (lines) =>
    lines.flatMap(({ gap = 20, cells }, i) =>
      cells.map(([str, x, end]) => ({
        str,
        fontName: "body",
        transform: [
          10,
          0,
          0,
          10,
          x,
          700 -
            lines.slice(0, i + 1).reduce((sum, l) => sum + (l.gap ?? 20), 0),
        ],
        width: end - x,
        hasEOL: true,
      })),
    );
  const row = (name, ...amounts) => ({
    cells: [
      [name, 50, 90],
      ...amounts.map((a, i) => [a, 160 + i * 80, 200 + i * 80]),
    ],
  });
  const rows = [
    row("Theft", "500", "50", "900", "20"),
    row("Glass", "150", "80", "400", "30"),
    row("Storm", "700", "90", "800", "40"),
  ];
  const tableOf = (lines) => pagesAsMarkdown([placed(lines)])[0].markdown;

  test("a name over several columns is part of each one's name", () => {
    const text = tableOf([
      {
        cells: [
          ["Standard", 190, 250],
          ["Premium", 350, 410],
        ],
      },
      { ...row("Cover", "Limit", "Excess", "Limit", "Excess"), gap: 12 },
      ...rows,
    ]);
    expect(text).toContain(
      "| Cover | Standard Limit | Standard Excess | Premium Limit | Premium Excess |",
    );
    expect(text).toContain("| Theft | 500 | 50 | 900 | 20 |");
  });

  test.each([
    ["in the middle of", 210, 230, 370, 390],
    ["at the left of", 160, 180, 320, 340],
    ["at the right of", 260, 280, 420, 440],
  ])("a year %s its two columns names both", (_, a, b, c, d) => {
    const text = tableOf([
      {
        cells: [
          ["2004", a, b],
          ["2005", c, d],
        ],
      },
      { ...row("State", "Cases", "Rate", "Cases", "Rate"), gap: 12 },
      ...rows,
    ]);
    expect(text).toContain(
      "| State | 2004 Cases | 2004 Rate | 2005 Cases | 2005 Rate |",
    );
  });

  test("a title right above the column names stays the title", () => {
    const part = (title) => [
      { cells: [[title, 50, 230]], gap: 40 },
      { ...row("Cover", "Limit", "Excess"), gap: 12 },
      ...[
        ["Theft", "500", "50"],
        ["Glass", "150", "80"],
        ["Storm", "700", "90"],
      ].map((cells) => ({ ...row(...cells), gap: 12 })),
    ];
    const text = tableOf([
      ...part("Limits of the Standard policy"),
      ...part("Limits of the Premium policy"),
    ]);
    expect(text.match(/\| Cover \| Limit \| Excess \|/g)).toHaveLength(2);
    expect(text).toMatch(/Standard policy\W+\| Cover/);
    expect(text).toMatch(/Premium policy\W+\| Cover/);
  });

  describe("two lists side by side", () => {
    const beside = (...cells) => ({
      cells: cells.map((text, i) => {
        const x = [50, 160, 300, 410][i];
        return [text, x, x + 40];
      }),
    });
    const lists = [
      beside("Alabama", "1,204", "Texas", "9,204"),
      beside("Alaska", "880", "Utah", "780"),
      beside("Arizona", "2,210", "Vermont", "210"),
    ];

    test("a list that goes on beside itself is one list", () => {
      const text = tableOf([
        beside("State", "Schools", "State", "Schools"),
        ...lists,
      ]);
      expect(text).toContain("| State | Schools |");
      expect(text).toContain("| Alabama | 1,204 |");
      expect(text).toContain("| Texas | 9,204 |");
    });

    test("without column names no row takes its neighbour's amount", () => {
      const text = tableOf(lists);
      expect(text).toContain("| Alabama | 1,204 |");
      expect(text).toContain("| Vermont | 210 |");
    });
  });

  test("two tables right under each other are two tables", () => {
    const text = tableOf([
      row("Cover", "Limit", "Excess", "Fee"),
      row("Theft", "500", "50", "5"),
      row("Glass", "150", "80", "6"),
      row("Storm", "700", "90", "7"),
      {
        cells: [
          ["Region", 50, 90],
          ["Claims", 205, 245],
          ["Paid", 290, 330],
        ],
        gap: 32,
      },
      ...[
        ["North", "12", "9"],
        ["South", "15", "8"],
        ["West", "19", "7"],
      ].map(([name, a, b]) => ({
        cells: [
          [name, 50, 90],
          [a, 205, 245],
          [b, 290, 330],
        ],
      })),
    ]);
    expect(text).toContain("| Cover | Limit | Excess | Fee |");
    expect(text).toContain("| Region | Claims | Paid |");
    expect(text).toContain("| South | 15 | 8 |");
  });

  test("the items of a list are not a table", () => {
    const text = tableOf(
      ["Theft of goods", "Broken glass", "Storm damage"].map((item) => ({
        cells: [
          ["•", 50, 54],
          [item, 70, 150],
        ],
      })),
    );
    expect(text).not.toContain("|");
    expect(text).toContain("Broken glass");
  });

  test("all that is above a pair of columns names both", () => {
    // "1999 Preliminary" is one piece over two pairs
    const text = tableOf(
      [
        {
          cells: [
            ["Revised", 155, 195],
            ["1999 Preliminary", 245, 365],
            ["2000", 405, 435],
          ],
        },
        { ...row("", "Old", "New", "Old", "New"), gap: 12 },
        ...rows,
      ].map((line) => ({ ...line, cells: line.cells.filter(([t]) => t) })),
    );
    expect(text).toContain(
      "| Old Revised 1999 | New Revised 1999 | Old Preliminary 2000 | New Preliminary 2000 |",
    );
    expect(text).toContain("| Theft | 500 | 50 | 900 | 20 |");
  });

  test("a first row is not taken for column names", () => {
    const text = pagesAsMarkdown([
      placed([
        row("Helmet", "Head", "Weight"),
        row("6 3/4", "Small", "3.5 kg"),
        row("Up to 7", "Medium", "5.0 kg"),
        row("Over 7", "Large", "6.1 kg"),
      ]),
      placed([{ cells: [["Notes", 50, 90]] }]),
    ])[0]?.markdown;
    expect(text || "").not.toMatch(/Small 3\.5|Head Small|Weight 3\.5/);
  });

  test("two lists side by side on different heights are two tables", () => {
    const left = [
      ["Alabama", "AL", "1"],
      ["Alaska", "AK", "2"],
      ["Arizona", "AZ", "4"],
      ["Arkansas", "AR", "5"],
    ];
    const right = [
      ["Russia", "RU", "63"],
      ["Qatar", "QA", "70"],
      ["Canada", "CN", "76"],
      ["Japan", "JA", "77"],
    ];
    const at = (from, [name, code, number]) => [
      [name, from, from + 45],
      [code, from + 100, from + 112],
      [number, from + 160, from + 170],
    ];
    const lines = [
      {
        cells: [
          ...at(50, ["State", "Code", "Number"]),
          ...at(320, ["Country", "Code", "Number"]),
        ],
      },
    ];
    left.forEach((cells, i) => {
      lines.push({ cells: at(50, cells), gap: i === 0 ? 14 : 6 });
      lines.push({ cells: at(320, right[i]), gap: 6 });
    });
    // The file has the whole left list first
    const items = placed(lines).sort(
      (a, b) => (a.transform[4] > 300) - (b.transform[4] > 300),
    );
    const text = pagesAsMarkdown([items])[0].markdown;
    expect(text).toContain("| State | Code | Number |");
    expect(text).toContain("| Alaska | AK | 2 |");
    expect(text).toContain("| Country | Code | Number |");
    expect(text).toContain("| Qatar | QA | 70 |");
  });

  test("rows named by date and time stay under their place", () => {
    const place = (name) => ({ cells: [[name, 130, 280]], gap: 16 });
    const sample = (...cells) => ({ ...row(...cells), gap: 12 });
    const text = tableOf([
      row("Date", "Time", "Calcium", "Chlo-"),
      { cells: [["ride", 320, 360]], gap: 12 },
      place("Upper Lake"),
      sample("6/9/2004", "1430", "6.6", "0.48"),
      sample("7/14/2004", "1200", "7.1", "0.41"),
      place("Lower Lake"),
      sample("6/9/2004", "1530", "9.0", "0.61"),
      sample("7/14/2004", "1630", "8.7", "0.63"),
    ]);
    expect(text).toContain("| Date Time | Calcium | Chloride |");
    expect(text).toMatch(
      /\| Upper Lake \|.*\n\| 6\/9\/2004 1430 \| 6.6 \| 0.48 \|/,
    );
    expect(text).toMatch(
      /\| Lower Lake \|.*\n\| 6\/9\/2004 1530 \| 9.0 \| 0.61 \|/,
    );
  });

  describe("a table drawn with characters", () => {
    // All characters are 6 wide, in a font of size 10
    const typed = (texts) =>
      texts.flatMap((text, i) =>
        [...text.matchAll(/\S+/g)].map(({ 0: str, index }) => ({
          str,
          fontName: "typed",
          transform: [10, 0, 0, 10, 40 + index * 6, 700 - i * 12],
          width: str.length * 6,
          hasEOL: true,
        })),
      );
    const block = (name, more, values) => [
      `${name.padEnd(12)}: 05/11   ${values[0]}`,
      `${more.padEnd(12)}: 05/18   ${values[1]}`,
      `            :YR AGO   ${values[2]}`,
      "            :",
    ];
    const lines = [
      "COMMODITY   : END-  :STANDING :EXPORTS:",
      "            : ING   : SALES   :       :",
      "---------------------------------------",
      ...block("HARD WINTER", "  WHEAT", [
        " 755.4    104.6",
        " 702.5    155.3",
        " 711.2    263.6",
      ]),
      ...block("BARLEY", "", [
        "   5.8      9.3",
        "   5.8     33.1",
        "  36.1      2.5",
      ]),
      ...block("CORN", "", [
        "6940.7    649.5",
        "6979.2    888.5",
        "7533.5   1265.4",
      ]),
    ];

    test("colons above each other are lines, and a block names its rows", () => {
      const text = pagesAsMarkdown([typed(lines)])[0].markdown;
      expect(text).toContain("| COMMODITY ENDING | STANDING SALES | EXPORTS |");
      expect(text).toContain("| HARD WINTER WHEAT 05/11 | 755.4 | 104.6 |");
      expect(text).toContain("| HARD WINTER WHEAT 05/18 | 702.5 | 155.3 |");
      expect(text).toContain("| BARLEY YR AGO | 36.1 | 2.5 |");
    });

    test("names between bars are for the columns in the same order", () => {
      const goods = (name, ...rows) =>
        ["05/11", "05/18", "YR AGO"].map(
          (label, i) =>
            `${name[i]?.padEnd(12) ?? " ".repeat(12)}:${label === "YR AGO" ? "" : " "}${label.padEnd(8)}${rows[i].map((v) => v.padStart(9)).join("")}`,
        );
      const rule = "-".repeat(66);
      const head = [
        rule,
        "            : WEEK : ON     :WEEKLY  :SENT THIS SEASON   : TOTAL",
        "   GOODS    : END- : ORDER  :DELIV-  :                   : BOOKED",
        "            : ING  :        :ERIES   :                   :",
        rule,
        "            :          1000            THOUSAND  MILLION   1000",
        "            :       -- CRATES ------   CRATES    PIECES   CRATES",
      ];
      const pots = goods(
        ["CLAY POTS"],
        ["512.4", "36.2", "1830.7", "71.5", "2343.1"],
        ["498.9", "41.8", "1872.5", "73.1", "2371.4"],
        ["467.3", "38.6", "1790.2", "69.9", "2257.5"],
      );
      const jars = goods(
        ["LARGE GLASS", "   JARS"],
        ["284.1", "17.4", "903.6", "35.3", "1187.7"],
        ["271.6", "22.9", "926.5", "36.2", "1198.1"],
        ["250.8", "19.3", "1011.4", "39.5", "1262.2"],
      );
      const tins = goods(
        ["TIN BUCKETS"],
        ["733.5", "58.7", "2204.8", "86.1", "2938.3"],
        ["640.2", "97.4", "2302.2", "89.9", "2942.4"],
        ["588.1", "62.5", "2417.6", "94.4", "3005.7"],
      );
      const pages = pagesAsMarkdown([
        typed([...head, ...pots, "            :", ...jars]),
        typed([...tins, rule]),
      ]);
      const [first, second] = pages.map(({ markdown }) => markdown);
      const names =
        "| GOODS WEEK ENDING | ON ORDER | WEEKLY DELIVERIES | SENT THIS SEASON THOUSAND CRATES | SENT THIS SEASON MILLION PIECES | TOTAL BOOKED |";
      expect(first).toContain(names);
      expect(first).not.toContain(": WEEK");
      expect(first).toContain("| LARGE GLASS JARS 05/11 | 284.1 | 17.4 |");
      expect(second).toContain(names);
      expect(second).toContain("| TIN BUCKETS 05/11 | 733.5 | 58.7 |");
    });

    test("a bar keeps cells apart that are close together", () => {
      const text = pagesAsMarkdown([
        typed([
          "|INCIDENT  |UNIT|ST|  SIZE| CREW|",
          "|TWIN BUTTE| CRD|CO| 1,500|    7|",
          "|HATCHET   | GJD|CO|   500|    1|",
          "|MOOSEHEAD | CRD|UT|   200|    2|",
        ]),
      ])[0].markdown;
      expect(text).toContain("| INCIDENT | UNIT | ST | SIZE | CREW |");
      expect(text).toContain("| TWIN BUTTE | CRD | CO | 1,500 | 7 |");
    });

    test("the colons of times are not lines", () => {
      const times = Array.from(
        { length: 10 },
        (_, i) => `RUN ${i}   23:4${i}:00   ${10 + i}.5   7${i}`,
      );
      const [page] = pagesAsMarkdown([
        typed(["NAME    START      LOAD   TEMP", ...times]),
      ]);
      expect(page.markdown).toContain("23:41:00");
      expect(page.markdown).not.toMatch(/23 \| 4/);
    });
  });

  test("a line with a page number is no row of the table on the page", () => {
    const table = (first, page) =>
      placed([
        {
          cells: [
            ["Report 12", 50, 100],
            [`Page ${page} of 9`, 400, 440],
          ],
        },
        row("Cover", "Limit", "Excess", "Fee", "Tax"),
        row(first, "500", "50", "900", "20"),
        row("Glass", "150", "80", "400", "30"),
        row("Storm", "700", "90", "800", "40"),
      ]);
    const pages = pagesAsMarkdown([table("Theft", 3), table("Flood", 4)]);
    for (const { markdown } of pages) {
      expect(markdown).not.toMatch(/\| Report 12/);
    }
  });

  describe("a title above the table stays out of the column names", () => {
    const names = { ...row("Peril", "Limit", "Excess", "Fee", "Tax"), gap: 14 };
    test.each([
      [
        "with its number",
        [
          ["1.", 40, 48],
          ["Limits", 58, 90],
        ],
      ],
      ["named as a table", [["Table I.1", 50, 95]]],
    ])("%s", (_, cells) => {
      const text = tableOf([{ cells }, names, ...rows]);
      expect(text).toContain("| Peril | Limit | Excess | Fee | Tax |");
      expect(text).toContain("| Theft | 500 | 50 | 900 | 20 |");
    });
  });

  test("a word above every column is only its own column's name", () => {
    const text = tableOf(
      [
        {
          cells: [
            ["Losses", 170, 270],
            ["Claims", 330, 430],
          ],
        },
        { ...row("", "Yearly", "Mean", "Yearly", "Mean"), gap: 12 },
        { ...row("Peril", "sum", "cost", "sum", "cost"), gap: 12 },
        ...rows,
      ].map((line) => ({ ...line, cells: line.cells.filter(([t]) => t) })),
    );
    expect(text).toContain(
      "| Peril | Losses Yearly sum | Losses Mean cost | Claims Yearly sum | Claims Mean cost |",
    );
  });

  test("units in a column without a name leave the other names", () => {
    const text = tableOf([
      {
        cells: [
          ["Jan", 240, 280],
          ["Feb", 320, 360],
          ["Mar", 400, 440],
        ],
      },
      row("Rain", "mm", "12", "30", "41"),
      row("Snow", "mm", "50", "33", "9"),
      row("Wind", "km", "24", "20", "28"),
    ]);
    expect(text).toContain("|  |  | Jan | Feb | Mar |");
    expect(text).toContain("| Snow | mm | 50 | 33 | 9 |");
  });

  test("the title of the next table is not a row of this one", () => {
    const block = (name, first) => [
      {
        cells: [
          [name, 50, 110],
          [`At the start: ${first}`, 230, 370],
        ],
        gap: 24,
      },
      { ...row("Item", "Jan", "Feb", "Mar", "Apr"), gap: 24 },
      { ...row("Inflow", "1.5", "1.6", "3.2", "6.2"), gap: 12 },
      { ...row("Outflow", "2.5", "2.6", "4.2", "7.2"), gap: 12 },
      { ...row("Loss", "0.5", "0.6", "0.2", "0.1"), gap: 12 },
    ];
    const text = tableOf([
      ...block("Upper Lake", "6.0 tons"),
      ...block("Lower Lake", "0.7 tons"),
    ]);
    expect(text).toMatch(
      /\| Loss \| 0\.5 .*\n\nLower Lake At the start: 0\.7 tons\n\n\| Item \| Jan/,
    );
  });

  test("a row's name on two lines is one name", () => {
    const two = (name, a, b) => ({
      cells: [
        [name, 50, 150],
        [a, 240, 280],
        [b, 320, 360],
      ],
      gap: 12,
    });
    const alone = (name) => ({ cells: [[name, 50, 150]], gap: 12 });
    const text = tableOf([
      two("Dollars in Millions", "2003", "2002"),
      alone("Assets"),
      two("Cash", "$4,029", "$806"),
      alone("Interest receivable on"),
      two("and other assets, net", "483", "553"),
      alone("Liabilities for:"),
      two("Litigation losses", "204", "25"),
      two("Other", "10", "7"),
    ]);
    expect(text).toContain("| Assets |  |  |");
    expect(text).toContain(
      "| Interest receivable on and other assets, net | 483 | 553 |",
    );
    expect(text).toContain("| Liabilities for: |  |  |");
    expect(text).toContain("| Litigation losses | 204 | 25 |");
  });

  test("two amounts in one text are two cells", () => {
    const text = tableOf([
      row("Peril", "2003", "2004", "2005", "2006"),
      row("Theft", "11,500", "12,500", "13,500", "14,500"),
      {
        cells: [
          ["Glass", 50, 90],
          ["21,500", 160, 200],
          ["22,500 23,500 24,500", 240, 440],
        ],
      },
      row("Storm", "31,500", "32,500", "33,500", "34,500"),
    ]);
    expect(text).toContain("| Glass | 21,500 | 22,500 | 23,500 | 24,500 |");
  });

  test("columns that can't be told apart get no name", () => {
    const text = tableOf([
      {
        cells: [
          ["Standard", 190, 250],
          ["Premium", 350, 410],
        ],
      },
      { ...row("Cover", "Limit", "Limit", "Limit", "Limit"), gap: 12 },
      ...rows,
    ]);
    expect(text).not.toMatch(/\| (Standard|Premium) Limit \|/);
    expect(text).toContain("|  |  |  |  |  |\n| --- |");
    expect(text).toContain("| Theft | 500 | 50 | 900 | 20 |");
  });

  // As laid out in public reports: [name, left, right] per cell
  test("a long name that reaches under the next column", () => {
    const row = (name, kind, a, b) => ({
      cells: [
        [name, 50, 50 + name.length * 5],
        ...(kind ? [[kind, 160, 190]] : []),
        [a, 260, 290],
        [b, 360, 390],
      ],
    });
    const text = tableOf([
      {
        cells: [
          ["Client", 50, 80],
          ["Product", 160, 195],
          ["Net sales", 255, 295],
          ["Labor", 360, 390],
        ],
      },
      row("Andean Growers", "Beans", "5,298", "433"),
      row("Lima Export", "Pottery", "3,126", "118"),
      row("Association of Producers Cereals", "", "6,594", "280"),
      row("Rome Foods", "Potato", "2,207", "207"),
      row("Northern Farms", "Peanut", "2,106", "160"),
    ]);
    expect(text).toContain("| Client | Product | Net sales | Labor |");
    expect(text).toContain("| Rome Foods | Potato | 2,207 | 207 |");
    expect(text).toContain(
      "| Association of Producers Cereals |  | 6,594 | 280 |",
    );
  });

  test("names on different heights, each over its own column", () => {
    const text = tableOf([
      {
        cells: [
          ["Site", 50, 70],
          ["Sample", 160, 200],
        ],
      },
      {
        gap: 6,
        cells: [
          ["Date", 245, 275],
          ["Field pH", 315, 365],
          ["Flow", 400, 440],
        ],
      },
      {
        gap: 6,
        cells: [
          ["Number", 50, 85],
          ["type", 170, 190],
        ],
      },
      row("CC1", "Spring", "4/25/97", "3.06", "0.22"),
      row("CC2", "Stream", "9/2/94", "3.77", "0.03"),
      row("CC3", "Stream", "9/9/94", "6.72", "0.19"),
    ]);
    expect(text).toContain(
      "| Site Number | Sample type | Date | Field pH | Flow |",
    );
  });

  test("words in a typewriter font are one cell", () => {
    const typed = (str, x) => [str, x, x + str.length * 6];
    const line = (...cells) => ({ cells });
    const text = tableOf([
      line(typed("Region", 50), typed("Limit", 200), typed("Excess", 300)),
      line(
        typed("United", 50),
        typed("Kingdom", 92),
        typed("500", 200),
        typed("50", 300),
      ),
      line(
        typed("Euro", 50),
        typed("Area", 80),
        typed("150", 200),
        typed("80", 300),
      ),
      line(typed("Asia", 50), typed("700", 200), typed("90", 300)),
    ]);
    expect(text).toContain("| United Kingdom | 500 | 50 |");
    expect(text).toContain("| Euro Area | 150 | 80 |");
  });

  test("a second line of a text in another column", () => {
    const text = tableOf([
      row("Site", "Place", "Flow", "Depth"),
      row("M27", "Mineral Creek", "27", "4.9"),
      { gap: 11, cells: [["at the bridge", 160, 200]] },
      row("M34", "Silver Lake", "48", "6.9"),
      row("M35", "Cement Creek", "10", "4.8"),
    ]);
    expect(text).toContain("| M27 | Mineral Creek at the bridge | 27 | 4.9 |");
  });

  test("a currency sign in a column of its own stays with its amount", () => {
    const money = (name, limit, excess) => ({
      cells: [
        [name, 50, 90],
        ["$", 160, 166],
        [limit, 185, 205],
        ["$", 260, 266],
        [excess, 285, 305],
      ],
    });
    const text = tableOf([
      {
        cells: [
          ["Cover", 50, 90],
          ["Limit", 180, 205],
          ["Excess", 270, 305],
        ],
      },
      money("Theft", "500", "50"),
      money("Glass", "150", "80"),
      money("Storm", "700", "90"),
    ]);
    expect(text).toContain("| Theft | $500 | $50 |");
  });

  test("plain numbers that go up evenly are column names", () => {
    const [caption, label, names] = [
      { cells: [["Table 2. Errors in km for the storm Mira", 50, 260]] },
      { gap: 24, cells: [["Hours ahead", 260, 320]] },
      { ...row("Model", "12", "24", "36", "48"), gap: 12 },
    ];
    const body = [
      row("AXON", "31 (9)", "52 (8)", "88 (7)", "131 (6)"),
      row("BORA", "24 (9)", "41 (8)", "63 (7)", "79 (6)"),
      row("CIRA", "36 (9)", "67 (8)", "95 (7)", "120 (6)"),
    ];
    const header = "| Model | 12 | 24 | 36 | 48 |\n";
    expect(tableOf([caption, names, ...body])).toContain(header);

    // The label can be drawn after the first name
    const items = placed([caption, label, names, ...body]);
    [items[1], items[2]] = [items[2], items[1]];
    const [{ markdown }] = pagesAsMarkdown([items]);
    expect(markdown).toContain(
      "| Model | Hours ahead 12 | Hours ahead 24 | Hours ahead 36 |",
    );
  });

  test("amounts that only happen to go up are no column names", () => {
    const lines = [
      row("Theft", "13", "20", "37", "41"),
      row("Glass", "10", "21", "30", "44"),
      row("Storm", "15", "26", "33", "48"),
    ];
    // Without column names, nothing says what the amounts are
    expect(pagesAsMarkdown([placed(lines)])).toEqual([null]);
  });

  test("a title's second line, and years under the names", () => {
    const text = tableOf([
      {
        cells: [
          ["Commodity", 50, 105],
          ["Lamb", 160, 185],
          ["(1000 MT)(1000", 320, 392],
        ],
      },
      { gap: 12, cells: [["HEAD)", 320, 350]] },
      {
        gap: 18,
        cells: ["Old", "New", "Old", "New"].map((name, i) => [
          name,
          175 + i * 80,
          200 + i * 80,
        ]),
      },
      {
        gap: 12,
        cells: [
          ["2009", 209, 231],
          ["2010", 369, 391],
        ],
      },
      ...rows,
    ]);
    expect(text).toContain("Commodity Lamb (1000 MT)(1000 HEAD)");
    expect(text).toContain("|  | 2009 Old | 2009 New | 2010 Old | 2010 New |");
  });

  test("texts in the middle of a row's height are one row", () => {
    const xs = [150, 200, 250, 300];
    const values = (texts, half = 10) =>
      texts.map((text, i) => [text, xs[i] - half, xs[i] + half]);
    const amounts = (name, second, texts, unit) => [
      {
        gap: 13,
        cells: [
          [name, 50, 90],
          ["(1000", 350, 375],
        ],
      },
      { gap: 6, cells: values(texts) },
      {
        gap: 6,
        cells: [
          [second, 50, 90],
          [unit, 350, 375],
        ],
      },
    ];
    const text = tableOf([
      {
        cells: [
          ["2006", 138, 162],
          ["Revised", 185, 215],
          ["2007", 238, 262],
          ["Forecast", 283, 317],
          ["UOM", 350, 372],
        ],
      },
      {
        gap: 14,
        cells: [
          ["Post", 190, 210],
          ["Post", 290, 310],
        ],
      },
      {
        gap: 6,
        cells: [
          ["Official", 135, 165],
          ["Official", 235, 265],
        ],
      },
      {
        gap: 6,
        cells: [
          ["Estimate", 183, 217],
          ["Estimate", 283, 317],
        ],
      },
      ...amounts("Slaughter", "(total)", ["80", "81", "86", "92"], "HEAD)"),
      ...amounts("Beginning", "stocks", ["11", "12", "13", "14"], "MT)"),
      ...amounts("Whole,", "imports", ["21", "22", "23", "24"], "MT)"),
    ]);
    expect(text).toContain(
      "|  | 2006 Revised Official | 2006 Revised Post Estimate | 2007 Forecast Official | 2007 Forecast Post Estimate | UOM |",
    );
    expect(text).toContain(
      "| Slaughter (total) | 80 | 81 | 86 | 92 | (1000 HEAD) |",
    );
    expect(text).toContain(
      "| Beginning stocks | 11 | 12 | 13 | 14 | (1000 MT) |",
    );
  });

  test("a year is over the names under it, however wide their amounts", () => {
    const names = ["Official", "Old", "New", "Official", "Old", "New"];
    const text = tableOf([
      {
        cells: [
          ["2006", 187, 211],
          ["2007", 337, 361],
        ],
      },
      {
        gap: 12,
        cells: names.map((name, i) => [name, 130 + i * 50, 168 + i * 50]),
      },
      ...["Stocks", "Output", "Imports"].map((name, r) => ({
        cells: [
          [name, 50, 90],
          ...names.map((_, i) => [`${i + 1 + r}`, 164 + i * 50, 169 + i * 50]),
        ],
      })),
    ]);
    expect(text).toContain(
      "|  | 2006 Official | 2006 Old | 2006 New | 2007 Official | 2007 Old | 2007 New |",
    );
  });

  test('a name that ends in "Dom." goes on under it', () => {
    const text = tableOf(
      [
        row("Cover", "Limit", "Excess"),
        row("Imports", "500", "50"),
        row("Exports", "150", "80"),
        row("Total Dom.", "700", "90"),
        { cells: [["Consumption", 50, 100]] },
        row("Stocks", "800", "95"),
        row("Supply", "810", "96"),
      ].map((line) => ({ ...line, gap: 11.5 })),
    );
    expect(text).toContain("| Total Dom. Consumption | 700 | 90 |");
    expect(text).toContain("| Stocks | 800 | 95 |");
  });

  test("lists side by side whose only numbers come first", () => {
    const xs = [50, 110, 180, 300, 360, 430];
    const line = (...texts) => ({
      gap: 13,
      cells: texts.map((text, i) => [text, xs[i], xs[i] + 40]),
    });
    const text = tableOf([
      line("code", "name", "unit", "code", "name", "unit"),
      line("41026", "Aldmoor", "QA QALD", "42015", "Ilverton", "QC QILV"),
      line("41071", "Brinford", "QA QBRI", "42040", "Jorvale", "QD QJOR"),
      line("41098", "Cape Lorn", "QA QCAP", "42077", "Kelby", "QD QKEL"),
      line("41133", "Dunmere", "QB QDUN"),
    ]);
    expect(text).toContain("| code | name | unit |\n");
    expect(text).toContain("| 41026 | Aldmoor | QA QALD |");
    expect(text).toContain("| 42015 | Ilverton | QC QILV |");
  });

  test("the header of the next page is no part of the last row", () => {
    const next = (page) => [
      {
        cells: [
          ["Regional Test, local", 160, 260],
          [page, 400, 406],
        ],
      },
      { gap: 12, cells: [["List of means", 170, 250]] },
    ];
    const [first] = pagesAsMarkdown([
      placed([row("Cover", "Limit", "Excess", "Limit 2", "Excess 2"), ...rows]),
      placed([...next("2"), { ...rows[0], gap: 60 }, ...rows.slice(1)]),
    ]);
    expect(first.markdown).toContain("| Storm | 700 | 90 | 800 | 40 |");
  });

  test("the next page repeats only the first line of the column names", () => {
    const groups = {
      cells: [
        ["Men", 210, 230],
        ["Women", 365, 395],
      ],
    };
    const names = {
      ...row("Work", "People", "Share", "People", "Share"),
      gap: 12,
    };
    // Over the first of its two columns
    const over = {
      cells: [
        ["Men", 160, 200],
        ["Women", 320, 360],
      ],
    };
    const [, second] = pagesAsMarkdown([
      placed([groups, names, ...rows]),
      placed([
        over,
        row("None", "71", "37", "12", "58"),
        row("Total", "95", "99", "23", "98"),
      ]),
    ]);
    expect(second.markdown).toContain(
      "| Work | Men People | Men Share | Women People | Women Share |",
    );
    expect(second.markdown).toContain("| None | 71 | 37 | 12 | 58 |");
  });

  test("two names of a list side by side that are close together", () => {
    const line = (...cells) => ({ gap: 14, cells });
    const list = (x, [code, name, area, unit]) => [
      [code, x, x + 30],
      [name, x + 45, x + 85],
      [area, x + 130, x + 146],
      [unit, x + 160, x + 185],
    ];
    const row = (a, b) => line(...list(50, a), ...list(280, b));
    const names = ["code", "name", "area", "unit"];
    const header = [...list(50, names).slice(0, 2), ...list(280, names)];
    const text = tableOf([
      line(...header, ["area", 180, 203], ["unit", 206, 225]),
      row(
        ["41026", "Aldmoor", "QA", "QALD"],
        ["42015", "Ilverton", "QC", "QILV"],
      ),
      row(
        ["41071", "Brinford", "QA", "QBRI"],
        ["42040", "Jorvale", "QD", "QJOR"],
      ),
      row(["41098", "Cape", "QA", "QCAP"], ["42077", "Kelby", "QD", "QKEL"]),
    ]);
    expect(text).toContain("| code | name | area | unit |\n");
    expect(text).toContain("| 41026 | Aldmoor | QA | QALD |");
    expect(text).toContain("| 42015 | Ilverton | QC | QILV |");
  });

  test("a long name in a list that nearly touches the next column", () => {
    const item = (str, x, y, width) => ({
      str,
      width,
      height: 12,
      transform: [12, 0, 0, 12, x, y],
    });
    const names = ["Aldmoor", "Brinford", "Cape Lorn", "Dunmere", "Eastwick"];
    const codes = ["QALD", "QBRI", "QCAP", "QDUN", "QEAS"];
    const page = (long) => [
      item("code", 72, 700, 23),
      item("name", 117, 700, 26),
      item("area unit", 207, 700, 46),
      ...names.flatMap((name, i) => {
        const y = 686 - 14 * i;
        const isLong = long && i === 3;
        return [
          item(`4102${i}`, 72, y, 30),
          ...(isLong
            ? [item("Upper Dale Beck QA", 117, y, 107)]
            : [item(name, 117, y, 6 * name.length), item("QA", 207, y, 17)]),
          item(codes[i], 234, y, 32),
        ];
      }),
    ];
    for (const long of [false, true]) {
      const [{ markdown }] = pagesAsMarkdown([page(long)]);
      expect(markdown).toContain("| code | name | area | unit |");
      expect(markdown).toContain("| 41022 | Cape Lorn | QA | QCAP |");
      const name = long ? "Upper Dale Beck" : "Dunmere";
      expect(markdown).toContain(`| 41023 | ${name} | QA | QDUN |`);
    }
  });

  test("a total whose first word ends where the next column starts", () => {
    const item = (str, x, y, width) => ({
      str,
      width,
      height: 10,
      transform: [10, 0, 0, 10, x, y],
    });
    const amounts = (y, texts) =>
      texts.map((text, i) => item(text, 240 + 80 * i, y, 40));
    const names = ["Timber", "Paper", "Glass", "Tools", "Bricks"];
    const page = (left) => [
      item("Product", left, 700, 35),
      ...amounts(700, ["Imports", "Exports", "Balance"]),
      // "Total" is about 24 wide
      item("Total Craft and Building Trade", 72, 686, 135),
      ...amounts(686, ["135,504", "120,553", "76,748"]),
      ...names.flatMap((name, i) => {
        const y = 672 - 14 * i;
        return [
          item(`0${i + 1}`, 72, y, 10),
          item(name, left, y, 5 * name.length),
          ...amounts(y, [`2${i},866`, `3${i},095`, `1${i},248`]),
        ];
      }),
    ];
    for (const left of [92, 95, 97, 99, 101, 105]) {
      const [{ markdown }] = pagesAsMarkdown([page(left)]);
      expect(markdown).toContain("| Product | Imports | Exports | Balance |");
      expect(markdown).toContain(
        "| Total Craft and Building Trade | 135,504 |",
      );
      expect(markdown).toContain("| 02 Paper | 21,866 | 31,095 | 11,248 |");
    }
  });

  test("numbers of rows in a column without a name are part of the row's name", () => {
    const amounts = (...texts) =>
      texts.map((text, i) => [text, 190 + i * 80, 230 + i * 80]);
    const numbered = (number, name, ...texts) => ({
      gap: 14,
      cells: [[number, 50, 61], [name, 73, 125], ...amounts(...texts)],
    });
    const lines = (first) => [
      { cells: [...first, ["Product", 73, 107], ...amounts("2008", "2009")] },
      {
        cells: [
          ["Total Craft Trade", 50, 130],
          ...amounts("135,504", "120,553"),
        ],
      },
      numbered("01", "Sawn Timber", "25,866", "30,095"),
      numbered("02", "Paper, Card", "17,430", "18,735"),
      numbered("03", "Hand Tools", "29,550", "23,425"),
    ];
    const text = tableOf(lines([]));
    expect(text).toContain("| Product | 2008 | 2009 |");
    expect(text).toContain("| Total Craft Trade | 135,504 | 120,553 |");
    expect(text).toContain("| 01 Sawn Timber | 25,866 | 30,095 |");

    const [header, , ...body] = lines([["No.", 50, 64]]);
    expect(tableOf([header, ...body])).toContain(
      "| 01 | Sawn Timber | 25,866 | 30,095 |",
    );
  });

  test("row names that go on under their amounts, from the first row", () => {
    const line = (name, end, ...amounts) => ({
      gap: 14,
      cells: [
        [name, 50, end],
        ...amounts.map((a, i) => [a, 190 + i * 80, 230 + i * 80]),
      ],
    });
    const rest = (text, x = 50) => ({ gap: 11, cells: [[text, x, x + 30]] });
    const text = tableOf([
      line("Product", 90, "2008", "2009"),
      {
        ...line("Total Craft and Building", 170, "135,504", "120,553"),
        gap: 30,
      },
      rest("Trade"),
      line("01 Sawn Timber", 120, "25,866", "30,095"),
      line("02 Bowls of Wood and", 160, "17,430", "18,735"),
      rest("Bamboo", 56),
      line("03 Hand Tools", 110, "29,550", "23,425"),
      line("04 Cotton Yarn", 115, "22,490", "21,173"),
    ]);
    expect(text).toContain("| Product | 2008 | 2009 |");
    expect(text).toContain(
      "| Total Craft and Building Trade | 135,504 | 120,553 |",
    );
    expect(text).toContain("| 02 Bowls of Wood and Bamboo | 17,430 | 18,735 |");
  });

  test("a name for the rows under it is no part of the row above", () => {
    const lines = placed(
      [
        row("Offence", "Total", "Rate"),
        { cells: [["Mean", 90, 110]] },
        row("Theft", "500", "50"),
        row("Other", "150", "80"),
        { cells: [["Median", 90, 120]] },
        row("Theft", "700", "90"),
        row("Other", "800", "95"),
      ].map((line) => ({ ...line, gap: 12 })),
    );
    expect(JSON.stringify(pagesAsMarkdown([lines]))).not.toContain(
      "Other Median",
    );
  });
});

describe("headings", () => {
  test("pages that look like tables but aren't one take no time", () => {
    const pages = Array.from({ length: 150 }, (_, p) =>
      page(
        Array.from({ length: 40 }, (_, r) =>
          Array.from(
            { length: 4 },
            (_, c) => `${"x".repeat(r % 5)}${p + r * c} a`,
          ),
        ).map((text, r) => ({ text, gap: r % 3 ? 14 : 19 })),
        { top: 780 },
      ),
    );
    const started = Date.now();
    pagesAsMarkdown(pages);
    expect(Date.now() - started).toBeLessThan(5000);
  });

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

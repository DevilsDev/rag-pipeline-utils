/**
 * Codes in a list belong to the thing in their row, wherever the column of
 * the codes stands and whether they are numbers or letters.
 */

const { checkAnswer } = require("../../../src/grounding/check-answer");

const grounded = async (source, answer) =>
  (await checkAnswer({ answer, sources: [source], evaluate: false })).grounded;

const table = (header, rows) =>
  `| ${header.join(" | ")} |\n|${" --- |".repeat(header.length)}\n${rows
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n")}`;

const HEADER = ["code", "name", "area", "unit"];
const ROWS = [
  ["41026", "Aldmoor", "QA", "QALD"],
  ["41071", "Brinford", "QA", "QBRI"],
  ["41098", "Cape Lorn", "QB", "QCAP"],
  ["41133", "Lorn", "QB", "QLOR"],
];
const STATIONS = table(HEADER, ROWS);
const NOTE =
  "\n\nAldmoor took over the readings of station 41071 in 2004. Cape Lorn lies in the EU.";

describe.each([
  ["first", [0, 1, 2, 3]],
  ["second", [1, 0, 2, 3]],
  ["last", [1, 2, 3, 0]],
  ["beside the name only", [0, 1]],
])("the code %s", (_, order) => {
  const pick = (row) => order.map((i) => row[i]);
  test.each([
    (name, code) => `The code of ${name} is ${code}.`,
    (name, code) => `${name} has the code ${code}.`,
  ])("wording %#", async (say) => {
    const source = table(pick(HEADER), ROWS.map(pick));
    for (const [own, name] of ROWS) {
      for (const [code] of ROWS) {
        const answer = say(name, code);
        expect([answer, await grounded(source, answer)]).toEqual([
          answer,
          code === own,
        ]);
      }
    }
  });
});

const FLIGHTS = table(
  ["Flight", "To", "Gate"],
  [
    ["BA 117", "New York", "B22"],
    ["LH400", "Frankfurt", "A15"],
    ["AF1381", "Paris", "B31"],
  ],
);
const ROOMS = table(
  ["Room", "Teacher", "Seats"],
  [
    ["12", "Ms Reed", "28"],
    ["14", "Mr Hall", "30"],
    ["21", "Ms Ortiz", "12"],
  ],
);
const PRODUCTS = table(
  ["Product", "SKU"],
  [
    ["Desk lamp", "TK-40"],
    ["Desk lamp XL", "TK-41"],
    ["Chair", "TK-52"],
  ],
);

test.each([
  [STATIONS, "The unit of Aldmoor is QALD.", true],
  [STATIONS, "The unit of Aldmoor is QBRI.", false],
  [STATIONS, "Aldmoor and Brinford are both in area QA.", true],
  [STATIONS, "Aldmoor is in area QB.", false],
  [STATIONS, "Aldmoor is 41026 and Brinford is 41071.", true],
  [STATIONS, "Aldmoor is 41071 and Brinford is 41026.", false],
  [
    STATIONS + NOTE,
    "Aldmoor took over the readings of station 41071 in 2004.",
    true,
  ],
  [STATIONS + NOTE, "Cape Lorn lies in the EU.", true],
  [FLIGHTS, "The flight to Paris leaves from gate B31.", true],
  [FLIGHTS, "The flight to Paris leaves from gate A15.", false],
  [FLIGHTS, "LH400 goes to Paris.", false],
  [ROOMS, "Ms Reed teaches in room 12.", true],
  [ROOMS, "Ms Reed teaches in room 14.", false],
  [ROOMS, "Ms Ortiz has 12 seats in room 21.", true],
  [PRODUCTS, "The SKU of the desk lamp is TK-40.", true],
  [PRODUCTS, "The SKU of the desk lamp is TK-41.", false],
  [PRODUCTS, "The SKU of the desk lamp XL is TK-40.", false],
  [PRODUCTS, "The desk lamp (TK-40) goes with the chair (TK-52).", true],
])("%#: %s %s", async (source, answer, right) => {
  expect(await grounded(source, answer)).toBe(right);
});

const inSources = async (sources, answer) =>
  (await checkAnswer({ answer, sources, evaluate: false })).grounded;

test("a list that goes on in another source", async () => {
  for (const at of [1, 2, 3]) {
    const sources = [ROWS.slice(0, at), ROWS.slice(at)].map(
      (rows) => `# STATIONS\n\n${table(HEADER, rows)}`,
    );
    for (const [own, name] of ROWS) {
      for (const [code] of ROWS) {
        const answer = `The code of ${name} is ${code}.`;
        expect([at, answer, await inSources(sources, answer)]).toEqual([
          at,
          answer,
          code === own,
        ]);
      }
    }
  }
});

const FEES = ["Class", "Yearly fee", "Entry fee"];
const YOUTH = `# YOUTH\n\n${table(FEES, [
  ["Pottery", "EUR 140", "EUR 20"],
  ["Wood carving", "EUR 80", "EUR 10"],
  ["Book binding", "EUR 120", "EUR 25"],
])}`;
const ADULTS = `# ADULTS\n\n${table(FEES, [["Book binding", "EUR 80", "EUR 10"]])}`;

test.each([
  "The yearly fee for book binding is EUR 80 for adults.",
  "The entry fee for book binding is EUR 10 for adults.",
  "The yearly fee for book binding is EUR 120 for youth.",
])("a single row after a page break: %s", async (answer) => {
  expect(await inSources([YOUTH, ADULTS], answer)).toBe(true);
});

test("a code beside the name in a single row of another table", async () => {
  const rooms = ["Class", "Room"];
  const youth = table(rooms, [
    ["Pottery", "B12"],
    ["Drawing", "B14"],
  ]);
  const adults = table(rooms, [["Pottery", "B14"]]);
  expect(await inSources([youth, adults], "Pottery is in room B14.")).toBe(
    true,
  );
  expect(await inSources([youth, adults], "Drawing is in room B12.")).toBe(
    false,
  );
});

test("a long list is read quickly", async () => {
  const rows = Array.from({ length: 5000 }, (_, i) => [
    String(41000 + i),
    `Place ${String.fromCharCode(65 + (i % 26))}abc${i}`,
  ]);
  const { otherRowsCode } = require("../../../src/grounding/listed-codes");
  const source = table(["code", "name"], rows);
  const started = Date.now();
  expect(
    otherRowsCode("The code of Place Aabc0 is 41071.", [source]),
  ).toMatchObject({ code: "41071" });
  expect(Date.now() - started).toBeLessThan(2000);
});

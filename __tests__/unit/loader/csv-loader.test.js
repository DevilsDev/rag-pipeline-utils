"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { CSVLoader } = require("../../../src/loader/csv-loader");

let dir;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "csv-loader-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

async function chunks(name, content) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  const [doc] = await new CSVLoader().load(file);
  return doc.chunk();
}

const table = (header, row) =>
  [header, header.map(() => "---"), row]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");

describe("CSVLoader", () => {
  test("one chunk per row with the column names, with quoted fields, a BOM and CRLF line endings", async () => {
    await expect(
      chunks("people.csv", '﻿name,team\r\nAna,Sales\r\n"Bo, Jr",Ops\r\n'),
    ).resolves.toEqual([
      table(["name", "team"], ["Ana", "Sales"]),
      table(["name", "team"], ["Bo, Jr", "Ops"]),
    ]);
  });

  test("a __proto__ header does not touch Object.prototype (GHSA-8cw4-87c7-c6xx)", async () => {
    await expect(
      chunks("proto.csv", "__proto__,name\npolluted,x\n"),
    ).resolves.toEqual([table(["__proto__", "name"], ["polluted", "x"])]);
    expect({}.polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("name");
  });

  test("columns keep the file's order and repeated names", async () => {
    await expect(
      chunks("years.csv", "region,2024,2023,2023\nNorth,5,4,3\n"),
    ).resolves.toEqual([
      table(["region", "2024", "2023", "2023"], ["North", "5", "4", "3"]),
    ]);
  });

  test("semicolons or tabs separate columns when the first line has no comma", async () => {
    const expected = [table(["ticket", "price"], ["Adult", "1,50 euros"])];
    await expect(
      chunks("semicolon.csv", "ticket;price\nAdult;1,50 euros\n"),
    ).resolves.toEqual(expected);
    await expect(
      chunks("tab.csv", "ticket\tprice\nAdult\t1,50 euros\n"),
    ).resolves.toEqual(expected);
  });

  test("one column gives its values, and sentences give 'column: value' lines", async () => {
    await expect(chunks("one.csv", "quote\nHello there\n")).resolves.toEqual([
      "Hello there",
    ]);
    await expect(
      chunks(
        "faq.csv",
        "question,answer\nReturns?,Within 14 days. Shipping is not refunded.\n",
      ),
    ).resolves.toEqual([
      "question: Returns?\nanswer: Within 14 days. Shipping is not refunded.",
    ]);
  });

  test("a pipe, a line break and an empty row in the file keep the table whole", async () => {
    await expect(chunks("odd.csv", 'a,b\nx|y,"1\n2"\n,\n')).resolves.toEqual([
      table(["a", "b"], ["x\\|y", "1 2"]),
    ]);
    await expect(chunks("header.csv", "a,b\n")).resolves.toEqual([]);
  });

  test("a malformed file reports the path", async () => {
    await expect(chunks("bad.csv", 'a,b\n"unclosed,1\n')).rejects.toThrow(
      /CSV parsing failed for .*bad\.csv/,
    );
  });
});

"use strict";

const { normalizeText } = require("../../../src/evaluate/normalize-text");

describe("a number and its unit without a space", () => {
  test.each([
    ["14kg, 2.5m and 10-12cm", "14 kg, 2.5 m and 10-12 cm"],
    ["1,400kg at -5kg", "1,400 kg at -5 kg"],
    ["50km/h, 9m², 30mins", "50 km/h, 9 m2, 30 mins"],
    ["12EUR, EUR12 and 12euros", "12 EUR, EUR 12 and 12 euros"],
    ["10h or 7.5 h, 50 km/h", "10 hours or 7.5 hours, 50 km/h"],
    ["a 4m x 3m room (60kWh)", "a 4 m x 3 m room (60 kWh)"],
  ])("%s", (text, spaced) => {
    expect(normalizeText(text)).toBe(spaced);
  });
  test.each([
    "5G and 4K",
    "B12m",
    "XPS-13m",
    "$14m and €2.5m",
    "2nd",
    "IL-2g",
    "8h30",
  ])("%s stays as it is", (text) => {
    expect(normalizeText(text)).toBe(text);
  });
  test("a long run of digits is read quickly", () => {
    const started = Date.now();
    normalizeText("1".repeat(200000) + "1-".repeat(100000));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("dates, times and names of a table read from a PDF", () => {
  test.each([
    ["| 6/9/2004 1430 | 12 |", "| 6/9/2004 14:30 | 12 |"],
    ["| 2004-06-09 930 | 12 |", "| 2004-06-09 9:30 | 12 |"],
    ["Moss.Lake.(site.5)", "Moss Lake (site 5)"],
    [
      "Moss.River.2.5.kilometers.above.mouth",
      "Moss River 2.5 kilometers above mouth",
    ],
  ])("%s", (text, spaced) => {
    expect(normalizeText(text)).toBe(spaced);
  });
  test.each([
    "On 6/9/2004 1430 people came",
    "the U.S.A. and J.R.R. Tolkien",
    "Node.js 1.2.3",
    "https://Docs.example.com/a",
  ])("%s stays as it is", (text) => {
    expect(normalizeText(text)).toBe(text);
  });
});

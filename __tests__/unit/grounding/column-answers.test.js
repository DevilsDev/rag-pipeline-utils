/**
 * Answers on 32 tables that word a column their own way ("You get £120 back
 * when you return the sander"), each with the right amount and with that of
 * the other column. The limits are the errors left: lower them when a change
 * does better.
 */

const { checkAnswer } = require("../../../src/grounding/check-answer");
const tables = require("../../fixtures/grounding/column-answers.json");

const capital = (text) => text[0].toUpperCase() + text.slice(1);
const line = (cells) => `| ${cells.join(" | ")} |`;

function asRows({ title, head, columns, rows }) {
  return [
    `# ${title}\n`,
    line([head, ...columns]),
    "| --- | --- | --- |",
    ...rows.map(({ label, values }) => line([label, ...values])),
  ].join("\n");
}

function onItsSide({ title, head, columns, rows }) {
  return [
    `# ${title}\n`,
    line([head, ...rows.map((r) => r.label)]),
    `|${" --- |".repeat(rows.length + 1)}`,
    ...columns.map((c, i) => line([c, ...rows.map((r) => r.values[i])])),
  ].join("\n");
}

async function errors(layout) {
  let passes = 0;
  let flagged = 0;
  for (const table of tables) {
    const sources = [{ id: "table", content: layout(table) }];
    for (const { phrase, values } of table.rows) {
      for (const column of [0, 1]) {
        for (const words of table.say[column]) {
          for (const shown of [0, 1]) {
            const answer = capital(
              words
                .replace("{r}", phrase)
                .replace("{R}", capital(phrase))
                .replace(/\{V\}|\{v\}/, values[shown]),
            );
            const { grounded } = await checkAnswer({
              answer,
              sources,
              evaluate: false,
            });
            if (shown === column && !grounded) flagged++;
            if (shown !== column && grounded) passes++;
          }
        }
      }
    }
  }
  return { passes, flagged };
}

test.each([
  // On 4.7.2: 280 and 36 of 624 each
  ["a row per thing", asRows, 28, 36],
  // On 4.7.2: 268 and 42 of 624 each
  ["a column per thing", onItsSide, 56, 42],
])("%s", async (_, layout, passes, flagged) => {
  const found = await errors(layout);
  expect(found.passes).toBeLessThanOrEqual(passes);
  expect(found.flagged).toBeLessThanOrEqual(flagged);
});

/**
 * Runs the code shown on the docs-site homepage against the current source,
 * so the first code a visitor copies keeps working.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const HOMEPAGE = path.join(ROOT, "docs-site/src/pages/index.js");

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

function runSnippet(name) {
  const source = fs.readFileSync(HOMEPAGE, "utf8");
  const match = source.match(new RegExp(`const ${name} = \`([\\s\\S]*?)\`;`));
  expect(match).not.toBeNull();

  const code = match[1].replace(
    /import\s*\{([\s\S]*?)\}\s*from\s*"@devilsdev\/rag-pipeline-utils";/,
    "const {$1} = __load();",
  );
  expect(code).toContain("__load()");

  const logged = [];
  return new AsyncFunction("__load", "console", code)(
    () => require(path.join(ROOT, "src/index.js")),
    { log: (value) => logged.push(value) },
  ).then(() => logged);
}

describe("docs-site homepage quick start", () => {
  beforeAll(() => jest.useRealTimers());

  test("checkAnswer example flags both sentences", async () => {
    const logged = await runSnippet("CHECK_ANSWER");
    expect(logged[0]).toBe(false);
    expect(logged[1]).toEqual([
      "Full-time employees receive thirty days of paid vacation per year.",
      "Remote work is allowed two days per week.",
    ]);
  });

  test("runs and retrieves the expected document", async () => {
    expect(await runSnippet("QUICK_START")).toEqual(["vacation"]);
  });

  test("hero grounding example shows checkAnswer's real output", async () => {
    const example = JSON.parse(
      fs.readFileSync(
        path.join(ROOT, "docs-site/src/data/heroExample.json"),
        "utf8",
      ),
    );
    const { checkAnswer } = require(path.join(ROOT, "src/index.js"));
    const sources = example.sources.map((s) => ({
      id: s.id,
      content: s.content,
    }));

    for (const answer of example.answers) {
      const result = await checkAnswer({ answer: answer.text, sources });
      expect(result.groundedness).toBeCloseTo(answer.groundedness, 2);
      expect(result.grounded).toBe(answer.groundedness >= 0.5);

      const cited = [
        ...new Set(
          result.citations.flatMap((c) => c.sources.map((s) => s.docId)),
        ),
      ].sort();
      expect(cited).toEqual([...answer.citedSources].sort());
    }
  });
});

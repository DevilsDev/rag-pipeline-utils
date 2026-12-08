/**
 * The scoped packages' entries (src/packages/): subsets of the main entry,
 * the same objects, with no export in two packages. scripts/build-packages.js
 * bundles them; scripts/test-packages.js installs and runs the result.
 */
const main = require("../../../src/index");

const ENTRIES = {
  core: require("../../../src/packages/core"),
  connectors: require("../../../src/packages/connectors"),
  eval: require("../../../src/packages/eval"),
  guardrails: require("../../../src/packages/guardrails"),
};

test.each(Object.entries(ENTRIES))(
  "%s exports the main entry's objects",
  (_name, entry) => {
    expect(Object.keys(entry).length).toBeGreaterThan(0);
    for (const [key, value] of Object.entries(entry)) {
      expect(value).toBe(main[key]);
    }
  },
);

// Exports kept in a second package so its importers don't break: rag-core
// gained LocalEmbedder in 4.3 so that it alone runs the README pipeline, and
// rag-connectors still re-exports it (the same class, checked above).
const ALSO_IN = { LocalEmbedder: ["core", "connectors"] };

test("no export is in two packages", () => {
  const seen = new Map();
  for (const [name, entry] of Object.entries(ENTRIES)) {
    for (const key of Object.keys(entry)) {
      if (ALSO_IN[key] && ALSO_IN[key].includes(name)) continue;
      expect([key, seen.get(key)]).toEqual([key, undefined]);
      seen.set(key, name);
    }
  }
});

test("the allowed duplicates are in exactly their packages", () => {
  for (const [key, names] of Object.entries(ALSO_IN)) {
    const holders = Object.entries(ENTRIES)
      .filter(([, entry]) => key in entry)
      .map(([name]) => name);
    expect(holders).toEqual(names);
  }
});

test("the packages cover the pipeline, connectors, evaluation and guardrails", () => {
  expect(ENTRIES.core.createRagPipeline).toBe(main.createRagPipeline);
  expect(ENTRIES.connectors.AnthropicConnector).toBe(main.AnthropicConnector);
  expect(ENTRIES.eval.computeFaithfulness).toBe(main.computeFaithfulness);
  expect(ENTRIES.guardrails.detectInjection).toBe(main.detectInjection);
});

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

// jsdom becomes an optional peer in 4.0 (SEMVER.md: one minor of warnings
// first). Each test loads the loader fresh, so warnOnce's per-process memory
// starts empty.
describe("HTMLLoader warns that jsdom becomes an optional peer in 4.0", () => {
  let dir;
  let cwd;
  let emit;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-jsdom-dep-"));
    fs.writeFileSync(
      path.join(dir, "page.html"),
      "<html><body><p>Hello there.</p></body></html>",
    );
    cwd = process.cwd();
    process.chdir(dir);
    emit = jest.spyOn(process, "emitWarning").mockImplementation(() => {});
  });

  afterEach(() => {
    emit.mockRestore();
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const freshLoader = () => {
    let HTMLLoader;
    jest.isolateModules(() => {
      ({ HTMLLoader } = require("../../../src/loader/html-loader"));
    });
    return new HTMLLoader();
  };

  const jsdomWarnings = () =>
    emit.mock.calls.filter(([, opts]) => opts?.code === "RAG_DEP_JSDOM_PEER");

  test("warns once per process when an HTML file is read", async () => {
    const loader = freshLoader();
    expect(jsdomWarnings()).toHaveLength(0);

    const docs = await loader.load(path.join(dir, "page.html"));
    await loader.load(path.join(dir, "page.html"));

    expect(docs.flatMap((d) => d.chunk())).toEqual(["Hello there."]);
    const warnings = jsdomWarnings();
    expect(warnings).toHaveLength(1);
    expect(warnings[0][0]).toMatch(/From 4\.0 jsdom is an optional peer/);
    expect(warnings[0][0]).toMatch(/npm install jsdom/);
    expect(warnings[0][1].type).toBe("DeprecationWarning");
  });

  test.each(["dependencies", "devDependencies", "optionalDependencies"])(
    "stays quiet when the project lists jsdom in %s",
    async (field) => {
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: "app", [field]: { jsdom: "^26.1.0" } }),
      );
      await freshLoader().load(path.join(dir, "page.html"));
      expect(jsdomWarnings()).toHaveLength(0);
    },
  );

  test("still warns when package.json is unreadable", async () => {
    fs.writeFileSync(path.join(dir, "package.json"), "{ not json");
    await freshLoader().load(path.join(dir, "page.html"));
    expect(jsdomWarnings()).toHaveLength(1);
  });

  test("importing the loader does not warn", () => {
    freshLoader();
    expect(jsdomWarnings()).toHaveLength(0);
  });
});

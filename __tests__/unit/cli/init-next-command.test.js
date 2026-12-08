/**
 * init prints the next command the way it was run (F-014, F-031 of the
 * new-user test runs): after a one-off `npx -p @devilsdev/rag-pipeline-utils`
 * a bare `npx rag-pipeline` is an npm 404.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { nextCommand } = require("../../../src/cli/handlers/init-handler");

describe("init's Next: command", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-init-next-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("installed: rag-pipeline", () => {
    expect(nextCommand({}, dir)).toBe("rag-pipeline");
  });

  test("npx in a project that has the package: npx rag-pipeline", () => {
    const bin = path.join(dir, "node_modules", ".bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "rag-pipeline"), "");
    const sub = path.join(dir, "docs");
    fs.mkdirSync(sub);
    expect(nextCommand({ npm_command: "exec" }, dir)).toBe("npx rag-pipeline");
    expect(nextCommand({ npm_command: "exec" }, sub)).toBe("npx rag-pipeline");
  });

  test("one-off npx -p in an empty folder: the -p form again", () => {
    expect(nextCommand({ npm_command: "exec" }, dir)).toBe(
      "npx -p @devilsdev/rag-pipeline-utils rag-pipeline",
    );
  });
});

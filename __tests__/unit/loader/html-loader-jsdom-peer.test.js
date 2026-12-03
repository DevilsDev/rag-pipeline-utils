"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

// Since 4.0 jsdom is an optional peer dependency (deprecated in 3.10 with
// RAG_DEP_JSDOM_PEER): HTML loading works when it is installed and fails
// with MISSING_DEPENDENCY when it isn't.
describe("HTMLLoader and the optional jsdom peer (4.0)", () => {
  let dir;
  let file;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpu-jsdom-peer-"));
    file = path.join(dir, "page.html");
    fs.writeFileSync(file, "<html><body><p>Hello there.</p></body></html>");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  afterEach(() => jest.dontMock("jsdom"));

  const freshLoader = () => {
    let HTMLLoader;
    jest.isolateModules(() => {
      ({ HTMLLoader } = require("../../../src/loader/html-loader"));
    });
    return new HTMLLoader();
  };

  test("loads HTML when jsdom is installed, without a deprecation warning", async () => {
    const emit = jest
      .spyOn(process, "emitWarning")
      .mockImplementation(() => {});
    try {
      const docs = await freshLoader().load(file);
      expect(docs.flatMap((d) => d.chunk())).toEqual(["Hello there."]);
      expect(
        emit.mock.calls.filter(([, o]) => o?.code === "RAG_DEP_JSDOM_PEER"),
      ).toHaveLength(0);
    } finally {
      emit.mockRestore();
    }
  });

  test("rejects with MISSING_DEPENDENCY and the install command when jsdom is missing", async () => {
    jest.doMock("jsdom", () => {
      const error = new Error("Cannot find module 'jsdom'");
      error.code = "MODULE_NOT_FOUND";
      throw error;
    });
    const loader = freshLoader();
    await expect(loader.load(file)).rejects.toMatchObject({
      code: "MISSING_DEPENDENCY",
      message: expect.stringMatching(/npm install jsdom/),
    });
  });

  test("a failure inside jsdom is passed through unchanged", async () => {
    jest.doMock("jsdom", () => {
      const error = new Error("Cannot find module 'whatwg-url'");
      error.code = "MODULE_NOT_FOUND";
      throw error;
    });
    await expect(freshLoader().load(file)).rejects.toMatchObject({
      code: "MODULE_NOT_FOUND",
      message: expect.stringMatching(/whatwg-url/),
    });
  });

  test("importing the loader does not load jsdom", () => {
    jest.doMock("jsdom", () => {
      throw new Error("jsdom loaded on import");
    });
    expect(() => freshLoader()).not.toThrow();
  });
});

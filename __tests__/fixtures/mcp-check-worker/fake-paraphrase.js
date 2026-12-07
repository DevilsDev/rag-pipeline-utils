"use strict";

// The real check worker with a stand-in ParaphraseChecker, so the server's
// --paraphrase path runs without downloading the model. The stand-in
// entails any sentence that starts with "Staff", and fails a check if the
// worker didn't load it first.
const path = require("path");

const library = require(
  path.join(__dirname, "../../../packages/rag-mcp-server/lib/library"),
);

class FakeParaphraseChecker {
  constructor(options = {}) {
    this.threshold = 0.8;
    this.model = `fake:${JSON.stringify(options)}`; // options: workerData.paraphrase
    this.loaded = false;
  }

  async load() {
    this.loaded = true;
  }

  async entailment(pairs) {
    if (!this.loaded) throw new Error("load() was not called first");
    return pairs.map(([, hypothesis]) =>
      /^Staff\b/.test(hypothesis) ? 0.95 : 0.1,
    );
  }
}

library.ParaphraseChecker = FakeParaphraseChecker;
require("../../../packages/rag-mcp-server/lib/check-worker");

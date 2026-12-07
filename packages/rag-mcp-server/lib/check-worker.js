"use strict";

/**
 * Runs checkAnswer (or repairAnswer) for check-runner.js in a worker thread,
 * so a check that runs too long can be stopped. Posts { ready: true } once
 * loaded, then one reply per check: { ok: true, check, heapUsed } or
 * { ok: false, message, heapUsed }, heapUsed being this worker's heap in
 * bytes after the check.
 *
 * A message is checkAnswer's params, with `op: "repair"` for repairAnswer.
 * When workerData.paraphrase is set (the server's --paraphrase), the worker
 * loads a ParaphraseChecker with those options before it posts ready, so
 * loading the model doesn't count toward a check's time limit, and passes
 * it to every check.
 */

const v8 = require("v8");
const { parentPort, workerData } = require("worker_threads");
const { checkAnswer, repairAnswer, ParaphraseChecker } = require("./library");

const heapUsed = () => v8.getHeapStatistics().used_heap_size;

async function start() {
  let paraphrase;
  if (workerData && workerData.paraphrase) {
    paraphrase = new ParaphraseChecker(workerData.paraphrase);
    await paraphrase.load();
  }
  parentPort.on("message", async ({ op = "check", ...params }) => {
    try {
      const run = op === "repair" ? repairAnswer : checkAnswer;
      const check = await run(paraphrase ? { ...params, paraphrase } : params);
      parentPort.postMessage({ ok: true, check, heapUsed: heapUsed() });
    } catch (error) {
      parentPort.postMessage({
        ok: false,
        message: error.message,
        heapUsed: heapUsed(),
      });
    }
  });
  parentPort.postMessage({ ready: true });
}

start().catch((error) => {
  // Fails the worker: the runner reports it to the check waiting for it
  setImmediate(() => {
    throw error;
  });
});

/**
 * Resuming a DAG from a checkpoint: a run with enableCheckpoints and a
 * checkpointId saves what finished, also when the run fails, and
 * resume(loadCheckpoint(id)) runs only the nodes that have no saved result.
 */

const { DAG } = require("../../../src/dag/dag-engine.js");

const CHECKPOINT = { enableCheckpoints: true, checkpointId: "run" };

/** fetch -> summarise -> publish, where summarise fails on its first run */
function chain() {
  const dag = new DAG();
  const calls = [];
  let failures = 1;
  dag.addNode("fetch", (seed) => {
    calls.push("fetch");
    return `doc(${seed})`;
  });
  dag.addNode("summarise", (input) => {
    calls.push("summarise");
    if (failures-- > 0) throw new Error("rate limited");
    return `summary(${input})`;
  });
  dag.addNode("publish", (input) => {
    calls.push("publish");
    return `published(${input})`;
  });
  dag.connect("fetch", "summarise");
  dag.connect("summarise", "publish");
  return { dag, calls };
}

test("a failed run saves a checkpoint, and resuming it skips the finished nodes", async () => {
  const { dag, calls } = chain();
  await expect(dag.execute("q", CHECKPOINT)).rejects.toThrow("rate limited");
  expect(dag.listCheckpoints()).toEqual([
    expect.objectContaining({ id: "run", resultCount: 1, errorCount: 1 }),
  ]);

  calls.length = 0;
  const results = await dag.resume(dag.loadCheckpoint("run"));
  expect(calls).toEqual(["summarise", "publish"]);
  expect(Object.fromEntries(results)).toEqual({
    fetch: "doc(q)",
    summarise: "summary(doc(q))",
    publish: "published(summary(doc(q)))",
  });
});

test("resuming a run that completed runs nothing again", async () => {
  const dag = new DAG();
  const run = jest.fn(() => undefined); // no return value is still finished
  dag.addNode("only", run);
  await dag.execute(CHECKPOINT);
  const results = await dag.resume(dag.loadCheckpoint("run"));
  expect(run).toHaveBeenCalledTimes(1);
  expect(results.has("only")).toBe(true);
});

test("a source node that failed gets the original seed when resumed", async () => {
  const dag = new DAG();
  const seeds = [];
  dag.addNode("source", (seed) => {
    seeds.push(seed);
    if (seeds.length === 1) throw new Error("offline");
    return seed;
  });
  await expect(dag.execute("q", CHECKPOINT)).rejects.toThrow("offline");
  await dag.resume(dag.loadCheckpoint("run"));
  expect(seeds).toEqual(["q", "q"]);
});

test("a run in which several nodes fail saves a checkpoint too", async () => {
  const dag = new DAG();
  const ok = jest.fn(() => "ok");
  dag.addNode("ok", ok);
  for (const id of ["b", "c"]) {
    dag.addNode(id, () => {
      throw new Error(`${id} failed`);
    });
    dag.connect("ok", id);
  }
  await expect(dag.execute(CHECKPOINT)).rejects.toThrow(
    "Multiple execution errors",
  );
  const checkpoint = dag.loadCheckpoint("run");
  expect([...checkpoint.results.keys()]).toEqual(["ok"]);
  expect([...checkpoint.errors.keys()]).toEqual(["b", "c"]);
  await dag.resume(checkpoint);
  expect(ok).toHaveBeenCalledTimes(1);
});

test("a run stopped by the timeout keeps what had finished", async () => {
  const dag = new DAG();
  let release;
  dag.addNode("fast", () => "fast");
  dag.addNode("slow", () => new Promise((resolve) => (release = resolve)));
  dag.connect("fast", "slow");
  await expect(
    dag.execute("q", { ...CHECKPOINT, timeout: 50 }),
  ).rejects.toThrow("Execution timeout");
  release("late");
  await new Promise((resolve) => setImmediate(resolve));
  expect([...dag.loadCheckpoint("run").results]).toEqual([["fast", "fast"]]);
});

test("resuming leaves the saved checkpoint as it was", async () => {
  const { dag } = chain();
  await expect(dag.execute("q", CHECKPOINT)).rejects.toThrow();
  await dag.resume(dag.loadCheckpoint("run"));
  expect([...dag.loadCheckpoint("run").results.keys()]).toEqual(["fetch"]);
});

test("without checkpoints a failed run saves nothing", async () => {
  const { dag } = chain();
  await expect(dag.execute("q")).rejects.toThrow("rate limited");
  expect(dag.listCheckpoints()).toEqual([]);
});

describe("hand-made checkpoint data", () => {
  test("plain results with a completed list still work", async () => {
    const { dag, calls } = chain();
    const results = await dag.resume({
      completed: ["fetch", "summarise"],
      results: { fetch: "f", summarise: "s" },
    });
    expect(calls).toEqual(["publish"]);
    expect(results.get("publish")).toBe("published(s)");
  });

  test("without a completed list, the nodes with a result are the finished ones", async () => {
    const { dag, calls } = chain();
    await dag.resume({ results: { fetch: "f", summarise: "s" } });
    expect(calls).toEqual(["publish"]);
  });

  test("a completed list decides when it leaves out a node with a result", async () => {
    const { dag, calls } = chain();
    await dag.resume({
      completed: ["fetch"],
      results: new Map([
        ["fetch", "f"],
        ["summarise", "old"],
      ]),
    });
    expect(calls).toEqual(["summarise", "publish"]);
  });
});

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
  await expect(dag.resume(checkpoint)).rejects.toThrow(
    "Multiple execution errors",
  );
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

test("a checkpoint object isn't changed by resuming it", async () => {
  const { dag } = chain();
  await expect(dag.execute("q", CHECKPOINT)).rejects.toThrow();
  const checkpoint = dag.loadCheckpoint("run");
  await dag.resume(checkpoint);
  expect([...checkpoint.results.keys()]).toEqual(["fetch"]);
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
    const { dag, counts } = pipeline();
    const results = await dag.resume({
      completed: ["load", "embed"],
      results: new Map([
        ["load", "l"],
        ["embed", "e"],
        ["index", "old"],
      ]),
    });
    expect(counts).toEqual({ load: 0, embed: 0, index: 1, report: 1 });
    expect(results.get("report")).toBe("report(index(e))");
  });
});

/** load -> embed -> index -> report; `fails` lists the runs of a node that fail */
function pipeline(fails = {}) {
  const dag = new DAG();
  const counts = { load: 0, embed: 0, index: 0, report: 0 };
  const ids = Object.keys(counts);
  for (const id of ids) {
    dag.addNode(id, (input) => {
      counts[id] += 1;
      if (fails[id]?.includes(counts[id])) throw new Error(`${id} failed`);
      return `${id}(${input})`;
    });
  }
  ids.slice(1).forEach((id, i) => dag.connect(ids[i], id));
  return { dag, counts };
}
const resume = (dag, options) => dag.resume(dag.loadCheckpoint("run"), options);

describe("a failure while resuming", () => {
  test("rejects as execute() does, and the nodes after it don't run", async () => {
    const { dag, counts } = pipeline({ index: [1, 2] });
    const error = await dag.execute("q", CHECKPOINT).catch((e) => e);
    await expect(resume(dag)).rejects.toMatchObject({
      message: error.message,
      nodeId: "index",
    });
    expect(counts).toEqual({ load: 1, embed: 1, index: 2, report: 0 });
  });

  test("rejects when only the last node fails", async () => {
    const { dag } = pipeline({ index: [1], report: [1] });
    await expect(dag.execute("q", CHECKPOINT)).rejects.toThrow("index failed");
    await expect(resume(dag)).rejects.toThrow("report failed");
  });

  test("rejects with hand-made data too", async () => {
    const { dag, counts } = pipeline({ index: [1] });
    await expect(
      dag.resume({ results: { load: "l", embed: "e" }, seed: "q" }),
    ).rejects.toThrow("Node index execution failed");
    expect(counts.report).toBe(0);
    expect(dag.listCheckpoints()).toEqual([]);
  });

  test("of an optional node doesn't stop the others", async () => {
    const dag = new DAG();
    dag.addNode("extra", () => {
      throw new Error("no extra");
    }).optional = true;
    dag.addNode("main", () => "main");
    dag.addNode("join", (inputs) => inputs);
    dag.connect("extra", "join");
    dag.connect("main", "join");
    const results = await dag.resume({ results: { main: "saved" } });
    expect(results.has("extra")).toBe(false);
    expect(results.get("join")).toEqual([undefined, "saved"]);
  });

  test("of one of several final nodes is treated as in execute(): no result, no rejection", async () => {
    const dag = new DAG();
    dag.addNode("load", () => "l");
    dag.addNode("good", () => "g");
    dag.addNode("bad", () => {
      throw new Error("bad failed");
    });
    dag.connect("load", "good");
    dag.connect("load", "bad");
    await expect(dag.execute(CHECKPOINT)).resolves.toBe("g");
    const results = await resume(dag);
    expect([...results.keys()]).toEqual(["load", "good"]);
    expect([...dag.loadCheckpoint("run").errors.keys()]).toEqual(["bad"]);
  });

  test("a node that runs again and fails doesn't keep its old result", async () => {
    const { dag } = pipeline({ index: [1] });
    await expect(
      dag.resume({
        completed: ["load", "embed"],
        results: { load: "l", embed: "e", index: "old", report: "old" },
        options: CHECKPOINT,
      }),
    ).rejects.toThrow("index failed");
    expect([...dag.loadCheckpoint("run").results.keys()]).toEqual([
      "load",
      "embed",
    ]);
  });
});

describe("resuming more than once", () => {
  test("a resume saves its progress, so the next one skips it", async () => {
    const { dag, counts } = pipeline({ index: [1], report: [1] });
    await expect(dag.execute("q", CHECKPOINT)).rejects.toThrow();
    await expect(resume(dag)).rejects.toThrow("report failed");
    expect(dag.listCheckpoints()).toEqual([
      expect.objectContaining({ resultCount: 3, errorCount: 1 }),
    ]);
    const results = await resume(dag);
    expect(counts).toEqual({ load: 1, embed: 1, index: 2, report: 2 });
    expect(results.get("report")).toBe("report(index(embed(load(q))))");
    await resume(dag); // finished: nothing left to run
    expect(counts).toEqual({ load: 1, embed: 1, index: 2, report: 2 });
  });

  test("a checkpoint saved with saveCheckpoint() is updated too", async () => {
    const { dag } = pipeline();
    dag.saveCheckpoint("run", {
      results: new Map([["load", "l"]]),
      errors: new Map(),
    });
    await resume(dag);
    expect(dag.loadCheckpoint("run").results.size).toBe(4);
  });
});

describe("the options of the run", () => {
  test("apply to the resume as well", async () => {
    const dag = new DAG();
    let attempts = 0;
    dag.addNode("flaky", () => {
      attempts += 1;
      if (attempts <= 3) throw new Error("again");
      return "ok";
    });
    await expect(
      dag.execute("q", {
        ...CHECKPOINT,
        retryFailedNodes: true,
        maxRetries: 1,
      }),
    ).rejects.toThrow("again");
    expect((await resume(dag)).get("flaky")).toBe("ok"); // runs 3 and 4
  });

  test("can be replaced for the resume, such as a timeout that was too short", async () => {
    const dag = new DAG();
    dag.addNode(
      "slow",
      () => new Promise((resolve) => setTimeout(() => resolve("done"), 150)),
    );
    const run = { ...CHECKPOINT, timeout: 30 };
    await expect(dag.execute("q", run)).rejects.toThrow("Execution timeout");
    await expect(resume(dag)).rejects.toThrow("Execution timeout");
    const results = await resume(dag, { timeout: 5000 });
    expect(results.get("slow")).toBe("done");
  });
});

test("resuming a checkpoint that was never saved says so", async () => {
  const { dag, counts } = pipeline();
  await expect(dag.resume(dag.loadCheckpoint("nope"))).rejects.toThrow(
    "No checkpoint to resume",
  );
  expect(counts.load).toBe(0);
});

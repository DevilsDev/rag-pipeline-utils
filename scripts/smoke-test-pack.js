#!/usr/bin/env node

/**
 * Consumer smoke test for the published tarball.
 *
 * Packs the package, installs it into a fresh temp project (production deps
 * only, so devDependencies cannot mask a missing runtime dependency), then
 * checks that require(), import() and the CLI all work and that importing the
 * package prints nothing.
 *
 * Usage: node scripts/smoke-test-pack.js [--keep]
 */

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const keep = process.argv.includes("--keep");
const isWin = process.platform === "win32";
const npm = isWin ? "npm.cmd" : "npm";

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    // npm is a .cmd shim on Windows and needs a shell; node does not (and its
    // path may contain spaces, which a shell would split).
    shell: isWin && cmd === npm,
  });
}

/** Run node with args; return stdout and stderr (throws on non-zero exit). */
function runCapture(args, cwd) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    const error = new Error(result.stderr || `exit ${result.status}`);
    error.stderr = result.stderr;
    throw error;
  }
  return { stdout: result.stdout, stderr: result.stderr };
}

function check(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    return true;
  } catch (error) {
    const detail = (error.stderr || error.stdout || error.message || "")
      .toString()
      .trim()
      .split("\n")
      .slice(0, 8)
      .join("\n      ");
    console.error(`  ❌ ${name}\n      ${detail}`);
    return false;
  }
}

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-smoke-"));
console.log(`📦 Packing into ${workDir}`);
const packOutput = run(
  npm,
  ["pack", "--silent", "--pack-destination", workDir],
  root,
);
const tarball = path.join(workDir, packOutput.trim().split("\n").pop());

// The scoped packages the main package depends on (built by its prepack),
// from their tarballs: a release publishes them first.
const { PACKAGES: SCOPED, OUT: SCOPED_DIR } = require("./build-packages");
const scopedTarballs = Object.fromEntries(
  SCOPED.map(({ name }) => {
    const dir = path.join(SCOPED_DIR, name.split("/")[1]);
    const file = run(
      npm,
      ["pack", "--silent", "--pack-destination", workDir],
      dir,
    )
      .trim()
      .split("\n")
      .pop();
    return [name, `file:${path.join(workDir, file)}`];
  }),
);

const consumerDir = path.join(workDir, "consumer");
fs.mkdirSync(consumerDir);
fs.writeFileSync(
  path.join(consumerDir, "package.json"),
  JSON.stringify({
    name: "smoke-consumer",
    version: "1.0.0",
    private: true,
    overrides: scopedTarballs,
  }),
);
console.log("📥 Installing tarball into a clean consumer project");
run(
  npm,
  [
    "install",
    "--omit=dev",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    tarball,
  ],
  consumerDir,
);

const pkg = require(path.join(root, "package.json"));
const pkgName = pkg.name;
const results = [
  // --ignore-scripts above hides install-time scripts, so check for them:
  // a postinstall that calls a dev tool (husky) makes `npm install` fail
  // for everyone who doesn't have that tool installed globally.
  check("the package ships the bundles, not src/", () => {
    const installed = path.join(
      consumerDir,
      "node_modules",
      ...pkgName.split("/"),
    );
    if (fs.existsSync(path.join(installed, "src"))) {
      throw new Error("src/ was published; the CLI and library run from dist/");
    }
    for (const file of ["dist/index.cjs", "dist/cli.cjs", "bin/cli.js"]) {
      if (!fs.existsSync(path.join(installed, file))) {
        throw new Error(`${file} is missing from the package`);
      }
    }
  }),
  check("the CLI's prompts and colours are bundled, not installed", () => {
    const installed = path.join(
      consumerDir,
      "node_modules",
      ...pkgName.split("/"),
    );
    const notices = path.join(installed, "dist", "cli.cjs.LICENSES.txt");
    if (!fs.existsSync(notices)) {
      throw new Error("dist/cli.cjs.LICENSES.txt is missing");
    }
    const text = fs.readFileSync(notices, "utf8");
    for (const name of [
      "inquirer",
      "chalk",
      "commander",
      "ora",
      "cli-table3",
    ]) {
      if (fs.existsSync(path.join(consumerDir, "node_modules", name))) {
        throw new Error(`${name} was installed; dist/cli.cjs bundles it`);
      }
      if (!text.includes(`- ${name}@`)) {
        throw new Error(`${name} is missing from cli.cjs.LICENSES.txt`);
      }
    }
  }),
  check("the scoped packages are installed once and re-exported", () => {
    const script = [
      `const main = require('${pkgName}');`,
      "const core = require('@devilsdev/rag-core');",
      "const evals = require('@devilsdev/rag-eval');",
      "const connectors = require('@devilsdev/rag-connectors');",
      "const guardrails = require('@devilsdev/rag-guardrails');",
      "const same = [",
      "  [main.createRagPipeline, core.createRagPipeline],",
      "  [main.MemoryRetriever, core.MemoryRetriever],",
      "  [main.CitationTracker, evals.CitationTracker],",
      "  [main.AnthropicConnector, connectors.AnthropicConnector],",
      "  [main.GuardrailsPipeline, guardrails.GuardrailsPipeline],",
      "];",
      "same.forEach(([a, b], i) => { if (!a || a !== b) throw new Error('not the same object, pair ' + i); });",
    ].join("\n");
    runCapture(["-e", script], consumerDir);
    for (const { name } of SCOPED) {
      const nested = path.join(
        consumerDir,
        "node_modules",
        ...pkgName.split("/"),
        "node_modules",
        ...name.split("/"),
      );
      if (fs.existsSync(nested)) throw new Error(`a second copy of ${name}`);
    }
  }),
  check("no install-time scripts run in users' projects", () => {
    const installed = require(
      path.join(consumerDir, "node_modules", pkgName, "package.json"),
    );
    const found = ["preinstall", "install", "postinstall"].filter(
      (name) => installed.scripts && installed.scripts[name],
    );
    if (found.length > 0) {
      throw new Error(
        `the package runs ${found.map((n) => `"${n}": "${installed.scripts[n]}"`).join(", ")} on install`,
      );
    }
  }),
  check(
    "optional peers are not installed; OpenAIConnector and telemetry say so",
    () => {
      for (const peer of Object.keys(pkg.peerDependencies || {})) {
        if (fs.existsSync(path.join(consumerDir, "node_modules", peer))) {
          throw new Error(`optional peer "${peer}" was installed`);
        }
      }
      const script = [
        `const { OpenAIConnector, createRagPipeline } = require('${pkgName}');`,
        "try { createRagPipeline({ telemetry: true }); console.error('telemetry without @opentelemetry/api did not throw'); process.exit(1); }",
        "catch (e) { if (e.code !== 'MISSING_DEPENDENCY') { console.error(e); process.exit(1); } }",
        "new OpenAIConnector({ apiKey: 'k' }).generate('q').then(",
        "  () => { console.error('generate resolved'); process.exit(1); },",
        "  (e) => {",
        "    if (e.code !== 'MISSING_DEPENDENCY' || !/npm install openai/.test(e.message)) {",
        "      console.error(e); process.exit(1);",
        "    }",
        "  },",
        ");",
      ].join("\n");
      runCapture(["-e", script], consumerDir);
    },
  ),
  check("require() loads with no console output or warnings", () => {
    const { stdout, stderr } = runCapture(
      [
        "-e",
        `const m=require('${pkgName}');` +
          "if(typeof m.createRagPipeline!=='function')throw new Error('createRagPipeline missing');",
      ],
      consumerDir,
    );
    if (stdout.trim() || stderr.trim()) {
      throw new Error(`unexpected output:\n${stdout}${stderr}`);
    }
  }),
  check(
    "experimental entry: require/import, one class copy, not in the main entry",
    () => {
      const script = [
        `const main = require('${pkgName}');`,
        `const exp = require('${pkgName}/experimental');`,
        "if (typeof exp.TenantManager !== 'function') throw new Error('missing TenantManager');",
        "new exp.TenantManager();",
        "new exp.PluginSandbox(); // constructs without the optional isolated-vm",
        "const leaked = Object.keys(exp).filter((name) => name in main);",
        "if (leaked.length) throw new Error('main entry exports ' + leaked.join(', '));",
        `import('${pkgName}').then(async (esmMain) => {`,
        "  const leakedEsm = Object.keys(exp).filter((name) => name in esmMain);",
        "  if (leakedEsm.length) throw new Error('ESM main entry exports ' + leakedEsm.join(', '));",
        `  const esm = await import('${pkgName}/experimental');`,
        "  if (esm.TenantManager !== exp.TenantManager) throw new Error('ESM/CJS mismatch');",
        "}).catch((e) => { console.error(e); process.exit(1); });",
      ].join("\n");
      const { stdout, stderr } = runCapture(["-e", script], consumerDir);
      if (stdout.trim() || stderr.trim()) {
        throw new Error(`unexpected output:\n${stdout}${stderr}`);
      }
    },
  ),
  check("testing entry: require/import, shares the main classes", () => {
    const script = [
      `const main = require('${pkgName}');`,
      `const testing = require('${pkgName}/testing');`,
      "testing.createTestPipeline().then(async ({ pipeline, retriever, llm }) => {",
      "  if (!(retriever instanceof main.MemoryRetriever)) throw new Error('two copies of MemoryRetriever');",
      "  const r = await pipeline.run({ query: 'How many vacation days?' });",
      "  if (r.results[0].id !== 'vacation' || llm.calls.length !== 1) throw new Error('unexpected result');",
      `  const esm = await import('${pkgName}/testing');`,
      "  if (esm.EchoLLM !== testing.EchoLLM) throw new Error('ESM/CJS mismatch');",
      "  const report = await testing.checkContract('retriever', () => new main.MemoryRetriever());",
      "  if (!report.passed) throw new Error('contract kit: ' + JSON.stringify(report.results));",
      "}).catch((e) => { console.error(e); process.exit(1); });",
    ].join("\n");
    const { stdout, stderr } = runCapture(["-e", script], consumerDir);
    if (stdout.trim() || stderr.trim()) {
      throw new Error(`unexpected output:\n${stdout}${stderr}`);
    }
  }),
  check("edge entry: import() runs a pipeline, quietly", () => {
    const script = [
      `const edge = await import('${pkgName}/edge');`,
      "const embedder = new edge.LocalEmbedder();",
      "const docs = [{ id: 'vacation', content: 'Employees get twenty vacation days.' }];",
      "embedder.train(docs);",
      "const retriever = new edge.MemoryRetriever();",
      "await retriever.store([{ ...docs[0], vector: await embedder.embed(docs[0].content) }]);",
      "const r = await edge.createRagPipeline({ embedder, retriever }).run({ query: 'vacation days' });",
      "if (!r.success || r.results[0].id !== 'vacation') throw new Error(JSON.stringify(r));",
      "if ('OpenAIConnector' in edge) throw new Error('edge exports OpenAIConnector');",
      "const notices = new URL('./edge.mjs.LICENSES.txt', import.meta.resolve('" +
        pkgName +
        "/edge'));",
      "if (!(await import('node:fs')).readFileSync(notices, 'utf8').includes('- axios@')) throw new Error('edge.mjs.LICENSES.txt');",
    ].join("\n");
    const { stdout, stderr } = runCapture(
      ["--input-type=module", "-e", script],
      consumerDir,
    );
    if (stdout.trim() || stderr.trim()) {
      throw new Error(`unexpected output:\n${stdout}${stderr}`);
    }
  }),
  check("import() loads", () => {
    run(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const m=await import('${pkgName}');` +
          "if(typeof m.createRagPipeline!=='function')throw new Error('createRagPipeline missing');",
      ],
      consumerDir,
    );
  }),
  check("CLI --help runs", () => {
    const binPath = path.join(
      consumerDir,
      "node_modules",
      ...pkgName.split("/"),
      "bin",
      "cli.js",
    );
    run(process.execPath, [binPath, "--help"], consumerDir);
    // Every command group loads its modules (catches undeclared deps)
    for (const command of [
      "init",
      "ingest",
      "query",
      "run",
      "serve",
      "doctor",
      "validate",
      "config",
      "info",
      "hub",
      "ai",
    ]) {
      run(process.execPath, [binPath, command, "--help"], consumerDir);
    }
  }),
  check("CLI init -> ingest -> query works offline", () => {
    const binPath = path.join(
      consumerDir,
      "node_modules",
      ...pkgName.split("/"),
      "bin",
      "cli.js",
    );
    const docsDir = path.join(consumerDir, "docs");
    fs.mkdirSync(docsDir);
    fs.writeFileSync(
      path.join(docsDir, "policy.md"),
      "# Leave\n\nEmployees receive twenty days of paid vacation per year.\n",
    );
    fs.writeFileSync(
      path.join(docsDir, "notes.html"),
      "<p>Remote work is allowed.</p>",
    );
    run(process.execPath, [binPath, "init", "--no-interactive"], consumerDir);
    // jsdom is an optional peer since 4.0 and isn't installed here: an HTML
    // file fails the ingest with the install command, and the rest works
    // once it is gone.
    const html = spawnSync(process.execPath, [binPath, "ingest", "docs"], {
      cwd: consumerDir,
      encoding: "utf8",
    });
    if (
      html.status === 0 ||
      !/npm install jsdom/.test(html.stdout + html.stderr)
    ) {
      throw new Error(
        `ingesting HTML without jsdom did not ask for it:\n${html.stdout}${html.stderr}`,
      );
    }
    fs.rmSync(path.join(docsDir, "notes.html"));
    run(process.execPath, [binPath, "ingest", "docs"], consumerDir);
    const out = run(
      process.execPath,
      [binPath, "query", "paid vacation days"],
      consumerDir,
    );
    if (!out.includes("docs/policy.md")) {
      throw new Error(`query did not return the indexed document:\n${out}`);
    }
  }),
  check("type declarations compile", () => {
    const experimentalNames = Object.keys(
      require(path.join(root, "src", "experimental.js")),
    );
    // Uses the repo's TypeScript and @types/node; the consumer only has
    // production dependencies installed.
    fs.writeFileSync(
      path.join(consumerDir, "check.ts"),
      [
        `import { createRagPipeline, CitationTracker, GuardrailsPipeline } from "${pkgName}";`,
        "const pipeline = createRagPipeline({});",
        "const tracker = new CitationTracker({ similarityThreshold: 0.5 });",
        "const score: number = tracker.track('answer', []).groundednessScore;",
        "new GuardrailsPipeline(pipeline, { strict: true });",
        `import { MemoryCache, RedisCache } from "${pkgName}";`,
        "const cached = createRagPipeline({ cache: { embeddings: new MemoryCache({ maxEntries: 10 }), generation: true } });",
        "const stats = cached.cacheStats();",
        "void RedisCache; void stats;",
        `import { packContext } from "${pkgName}";`,
        "const packed = packContext([{ id: 'a', content: 'twenty days' }], { maxTokens: 50 });",
        "const kept: Array<string | number> = packed.kept;",
        "const traced = createRagPipeline({ telemetry: { recordContent: false } }); void traced;",
        // Every built-in component is accepted where the pipeline takes one.
        `import { MemoryRetriever, FileVectorStore, QdrantRetriever, PgVectorRetriever, LocalEmbedder, AnthropicConnector, OllamaConnector, ScoringReranker, EmbeddingReranker, CascadeReranker, createModelRouter } from "${pkgName}";`,
        "const embedder = new LocalEmbedder();",
        "for (const retriever of [new MemoryRetriever(), new FileVectorStore({ path: 'x.json' }), new QdrantRetriever({ collection: 'c' }), new PgVectorRetriever({ connectionString: 'postgres://x' })]) {",
        "  createRagPipeline({ embedder, retriever, llm: new AnthropicConnector({ apiKey: 'k' }), reranker: new ScoringReranker() });",
        "}",
        "createRagPipeline({ embedder: new OllamaConnector(), retriever: new MemoryRetriever(), llm: new OllamaConnector(), reranker: new EmbeddingReranker({ embedder }) });",
        "createRagPipeline({ embedder, retriever: new MemoryRetriever(), reranker: new CascadeReranker([new ScoringReranker()]) });",
        "createRagPipeline({ embedder, retriever: new MemoryRetriever(), llm: createModelRouter({ routes: [{ model: 'claude-haiku-4-5', llm: new AnthropicConnector({ apiKey: 'k' }) }] }) });",
        "void kept; void createRagPipeline({}).run({ query: 'q', options: { maxContextTokens: 100, countTokens: (t: string) => t.length } });",
        `import { TenantManager, SSOManager } from "${pkgName}/experimental";`,
        `import { createTestPipeline, EchoLLM } from "${pkgName}/testing";`,
        "const echo: InstanceType<typeof EchoLLM> = new EchoLLM({ answer: 'x' });",
        "void createTestPipeline({ llm: echo });",
        `import { checkContract } from "${pkgName}/testing";`,
        "void checkContract('llm', () => echo).then((r) => r.passed);",
        "const tenants: typeof TenantManager = TenantManager;",
        "let sso: InstanceType<typeof SSOManager> | undefined;",
        "export { score, tenants, sso };",
        // the experimental classes are declared only by ./experimental
        `import * as main from "${pkgName}";`,
        `type Leaked = Extract<keyof typeof main, ${experimentalNames
          .map((name) => JSON.stringify(name))
          .join(" | ")}>;`,
        "const noLeaks: [Leaked] extends [never] ? true : false = true;",
        "void noLeaks;",
      ].join("\n"),
    );
    // "node" resolution reads typesVersions; "node16" reads the exports map
    for (const [moduleKind, resolution] of [
      ["commonjs", "node"],
      ["node16", "node16"],
    ]) {
      run(
        process.execPath,
        [
          require.resolve("typescript/bin/tsc", { paths: [root] }),
          "--noEmit",
          "--strict",
          "--module",
          moduleKind,
          "--moduleResolution",
          resolution,
          "--esModuleInterop",
          "--typeRoots",
          path.join(root, "node_modules", "@types"),
          "--types",
          "node",
          "check.ts",
        ],
        consumerDir,
      );
    }
  }),
  check("type declarations compile with the latest @types/node", () => {
    // The repo pins @types/node 22; developers get the latest. 25 and later
    // rejected `EventEmitter<[never]>` in the generated declarations.
    run(
      npm,
      ["install", "--no-save", "--no-audit", "--no-fund", "@types/node@latest"],
      consumerDir,
    );
    run(
      process.execPath,
      [
        require.resolve("typescript/bin/tsc", { paths: [root] }),
        "--noEmit",
        "--strict",
        "--module",
        "node16",
        "--moduleResolution",
        "node16",
        "--esModuleInterop",
        "--typeRoots",
        path.join(consumerDir, "node_modules", "@types"),
        "--types",
        "node",
        "check.ts",
      ],
      consumerDir,
    );
  }),
  check("plugins written to the declared contracts work", () => {
    // Each component is typed only by the published interfaces. If the
    // declarations drift from what createRagPipeline calls, either this
    // stops compiling or the assertions below fail.
    fs.writeFileSync(
      path.join(consumerDir, "contracts.ts"),
      `
import {
  createRagPipeline, logger, loadConfig, validateRagrc, normalizeConfig,
  pluginRegistry, BatchProcessor, RateLimiter, retry, withRetry,
  ConnectionPoolManager, JWTValidator, PluginSignatureVerifier, validateInput,
  DAG, DAGEngine, scoreAnswer, computeBLEU, computeROUGE, evaluateRagDataset,
  createHotReloadManager, createDevServer, AuditLogger, PluginHub, metrics,
  eventLogger, ParallelProcessor, createError, wrapError, ERROR_CODES,
  type EmbedderPlugin, type RetrieverPlugin, type RerankerPlugin,
  type LLMPlugin, type PipelineRunResult, type SearchResult,
  type GuardDetector, PostGenerationGuard, patternPIIDetector,
  toLangfuseScores, evaluationScores, type TelemetryOptions,
  fromAnthropicCitations, verifyCitations,
} from "${pkgName}";

const docs: SearchResult[] = [
  { id: "a", score: 0.9, content: "Employees get 25 paid vacation days." },
  { id: "b", score: 0.5, content: "The office opens at 9." },
];
const calls: string[] = [];
const embedder: EmbedderPlugin = {
  embed(text) { calls.push("embed:" + text); return [1, 0]; },
};
const retriever: RetrieverPlugin = {
  retrieve({ query, queryVector, topK }) {
    calls.push("retrieve:" + query + ":" + (queryVector || []).join(",") + ":" + topK);
    return docs.slice(0, topK);
  },
};
const reranker: RerankerPlugin = {
  rerank(query, documents) { calls.push("rerank:" + query); return [...documents].reverse(); },
};
const llm: LLMPlugin = {
  generate(query, documents) { return query + " -> " + documents.map((d) => d.id).join(","); },
};

async function main(): Promise<void> {
  const pipeline = createRagPipeline({ embedder, retriever, reranker, llm });
  const result: PipelineRunResult = await pipeline.run({ query: "vacation", options: { topK: 2 } });
  const expected = ["embed:vacation", "retrieve:vacation:1,0:2", "rerank:vacation"];
  if (!result.success) throw new Error("run failed: " + result.error);
  if (result.answer !== "vacation -> b,a") throw new Error("answer: " + result.answer);
  if (calls.join("|") !== expected.join("|")) throw new Error("calls: " + calls.join("|"));
  const stream = await pipeline.run({ query: "vacation", options: { stream: true } });
  if (!(Symbol.asyncIterator in stream)) throw new Error("stream: not iterable");
  let streamed = "";
  for await (const chunk of stream) streamed += chunk.token;
  if (streamed !== "vacation -> b,a") throw new Error("stream: " + streamed);
  const names: GuardDetector = {
    name: "names",
    kind: "pii",
    async detect(text) {
      const matches = text.includes("Jane") ? [{ label: "person", text: "Jane" }] : [];
      return { flagged: matches.length > 0, matches };
    },
  };
  const builtIn: GuardDetector = patternPIIDetector();
  const guard = new PostGenerationGuard({ detectors: [names, builtIn], builtIn: false, enableGroundednessCheck: false });
  const guarded = await guard.checkAsync("Ask Jane at jane@example.com.");
  if (guarded.sanitizedOutput !== "Ask [REDACTED] at [REDACTED].") throw new Error("detectors: " + guarded.sanitizedOutput);
  logger.debug("contracts ok");
}

// Type-checked only, never called: typical calls to the rest of the API
// must compile under --strict.
async function surface(): Promise<void> {
  const telemetry: TelemetryOptions = {
    logger: { emit(record) { void record; } },
    logs: undefined,
  };
  const traced: PipelineRunResult = await createRagPipeline({ embedder, retriever, llm, telemetry }).run({
    query: "vacation",
    options: { evaluate: true, citations: true },
  });
  const traceId: string | undefined = traced.telemetry?.traceId;
  const generationSpan: string | undefined = traced.telemetry?.spans.generation;
  const langfuseScores = toLangfuseScores(traced, { traceId });
  const firstName: string | undefined = langfuseScores[0]?.name;
  const listed: number = evaluationScores(traced).length;
  void generationSpan; void firstName; void listed;
  const cited = await verifyCitations(fromAnthropicCitations({ content: [] }));
  const citedOk: boolean = cited.verified;
  void citedOk;
  const config = loadConfig(".");
  const checked = validateRagrc({ pipeline: [] });
  const normalized = normalizeConfig({ pipeline: [] });
  const names: string[] = pluginRegistry.list("llm");
  const batches = new BatchProcessor({ maxItemsPerBatch: 10 });
  await batches.processBatches(["a"], async (texts) => texts);
  const limiter = new RateLimiter({ maxAttempts: 10 });
  const allowed: boolean = limiter.allowRequest("ip").allowed;
  await retry(async () => 1, { retries: 2 });
  await withRetry(async () => 1, { retries: 1 });
  new ConnectionPoolManager({ maxSockets: 5 }).destroy();
  const jwt = new JWTValidator({ secret: "s".repeat(32) });
  jwt.verify(jwt.sign({ sub: "u" }));
  new PluginSignatureVerifier({});
  const valid: boolean = validateInput("x").valid;
  const dag = new DAG();
  dag.addNode("a", async (x: number) => x + 1);
  dag.addNode("b", async (x: number) => x * 2);
  dag.connect("a", "b");
  await dag.execute(1);
  new DAGEngine();
  const scores = scoreAnswer("an answer", "the answer");
  const bleu: number = computeBLEU(["a"], ["a"]) + computeROUGE(["a"], ["a"]);
  await evaluateRagDataset("dataset.json", {});
  await createHotReloadManager({ watchPaths: [] }).stop();
  await createDevServer({ port: 0 }).stop();
  await new AuditLogger().logDataAccess({});
  await new PluginHub().searchPlugins("pdf");
  new metrics.Counter("requests").inc();
  new eventLogger.PipelineEventLogger().clearHistory();
  const slot = new ParallelProcessor.Semaphore(2);
  await slot.acquire();
  slot.release();
  logger.info("message", { a: 1 });
  logger.logger.warn("message");
  const error = wrapError(createError(ERROR_CODES.CONFIG_NOT_FOUND, { path: "x" }), "UNKNOWN_ERROR");
  void [config, checked, normalized, names, allowed, valid, scores, bleu, error.code];
}
void surface;
main().catch((error) => { console.error(error); process.exit(1); });
`,
    );
    run(
      process.execPath,
      [
        require.resolve("typescript/bin/tsc", { paths: [root] }),
        "--strict",
        "--module",
        "node16",
        "--moduleResolution",
        "node16",
        "--typeRoots",
        path.join(root, "node_modules", "@types"),
        "--types",
        "node",
        "--outDir",
        "out",
        "contracts.ts",
      ],
      consumerDir,
    );
    run(process.execPath, [path.join("out", "contracts.js")], consumerDir);
  }),
];

if (keep) {
  console.log(`🗂️  Kept ${workDir}`);
} else {
  fs.rmSync(workDir, { recursive: true, force: true });
}

if (results.every(Boolean)) {
  console.log("\n✅ Smoke test passed");
} else {
  console.error("\n❌ Smoke test failed");
  process.exit(1);
}

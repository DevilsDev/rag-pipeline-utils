#!/usr/bin/env node

/**
 * Measure the installed size of each published package, as a clean
 * `npm install` without optional peers leaves it: the apparent size of
 * node_modules (the sum of file sizes, not disk blocks). The README's
 * "Take only what you need" table and docs-site/docs/Packages.md quote
 * these figures; run this before a release and update them.
 *
 *   node scripts/measure-install-size.js            # latest on npm
 *   node scripts/measure-install-size.js 4.3.0      # a given version
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const version = process.argv[2] || "latest";
const PACKAGES = [
  ["@devilsdev/rag-pipeline-utils"],
  ["@devilsdev/rag-core"],
  ["@devilsdev/rag-connectors"],
  ["@devilsdev/rag-eval"],
  ["@devilsdev/rag-guardrails"],
  [
    "@devilsdev/rag-core",
    "@devilsdev/rag-connectors",
    "@devilsdev/rag-eval",
    "@devilsdev/rag-guardrails",
  ],
  ["@devilsdev/rag-mcp-server"],
];

function apparentSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += apparentSize(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
for (const names of PACKAGES) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-size-"));
  try {
    fs.writeFileSync(path.join(dir, "package.json"), "{}\n");
    execFileSync(
      npm,
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--silent",
        ...names.map((name) => `${name}@${version}`),
      ],
      { cwd: dir, stdio: "inherit", shell: process.platform === "win32" },
    );
    const mb = apparentSize(path.join(dir, "node_modules")) / 1e6;
    const label = names.length > 1 ? "all four small packages" : names[0];
    console.log(`${label.padEnd(32)} ${mb.toFixed(1)} MB`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The built app in Chromium: checkAnswer in a browser engine (what the iOS
// and Android web views run), and the on-device path with a stand-in model.
// A stand-in for Capacitor's iOS bridge plays the phone: the plugin's calls
// go through Capacitor's native path (nativePromise) exactly as in the app,
// and the stand-in answers them. Needs Playwright with Chromium
// (npm install --no-save playwright && npx playwright install chromium).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};
// Serves dist/ only: a path that resolves outside it is a 404.
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://localhost").pathname;
  const path = resolve(root, "." + (name === "/" ? "/index.html" : name));
  if (!path.startsWith(root)) return res.writeHead(404).end();
  let body;
  try {
    body = await readFile(path);
  } catch {
    return res.writeHead(404).end();
  }
  res.writeHead(200, {
    "content-type": types[extname(path)] ?? "application/octet-stream",
  });
  res.end(body);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch();
const errors = [];

async function open(fakePhone) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  if (fakePhone) await page.addInitScript(fakePhone);
  await page.goto(url);
  await page.waitForFunction(
    () => !/Checking/.test(document.getElementById("model-status").textContent),
  );
  return page;
}

async function askIn(page, question, answer) {
  await page.locator("#question textarea").fill(question);
  if (answer !== undefined)
    await page.locator("#typed-answer textarea").fill(answer);
  await page.locator("#ask").click();
  await page.waitForFunction(() => {
    const v = document.getElementById("verdict").textContent;
    return v && !v.startsWith("Answering");
  });
  return {
    verdict: await page.locator("#verdict").textContent(),
    unsupported: await page.locator("#answer .unsupported").allTextContents(),
  };
}

try {
  // In a browser: no model, so the app checks a typed answer.
  const web = await open();
  assert.match(
    await page(web, "#model-status"),
    /only in the iOS and Android app/,
  );
  assert.equal(await web.locator("#result").isHidden(), true);
  assert.equal(await web.locator("#typed-answer-item").isVisible(), true);
  let r = await askIn(
    web,
    "How many vacation days do I get?",
    "Full-time employees get twenty days of paid vacation per year.",
  );
  assert.match(r.verdict, /all 1 sentence supported/);
  r = await askIn(
    web,
    "Can I work from another country?",
    "You can work abroad for up to four weeks a year. Core hours are 10:00 to 15:00.",
  );
  assert.match(r.verdict, /1 of 2 sentences not supported/);
  assert.deepEqual(
    r.unsupported.map((s) => s.trim()),
    ["You can work abroad for up to four weeks a year."],
  );
  console.log("web: typed answers checked in the browser");

  // On a "phone" whose model invents a number.
  const phone = await open(() => {
    window.__prompts = [];
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    const methods = [
      "systemAvailability",
      "download",
      "prompt",
      "endSession",
      "warmup",
    ];
    window.Capacitor = {
      PluginHeaders: [
        {
          name: "LocalLLM",
          methods: methods.map((name) => ({ name, rtype: "promise" })),
        },
      ],
      async nativePromise(plugin, method, options) {
        if (plugin !== "LocalLLM") throw new Error(`unexpected ${plugin}`);
        if (method === "systemAvailability") return { status: "available" };
        if (method === "prompt") {
          window.__prompts.push(options);
          return {
            text: "Full-time employees get twenty-five days of paid vacation per year. Unused days carry over until the end of March.",
          };
        }
        throw new Error(`unexpected ${method}`);
      },
    };
  });
  assert.match(await page(phone, "#model-status"), /On-device model ready/);
  assert.equal(await phone.locator("#typed-answer-item").isHidden(), true);
  r = await askIn(phone, "How many vacation days do I get?");
  assert.match(r.verdict, /1 of 2 sentences not supported/);
  assert.match(r.unsupported[0], /twenty-five days/);
  const [sent] = await phone.evaluate(() => window.__prompts);
  assert.match(sent.prompt, /twenty days of paid vacation/);
  assert.match(sent.instructions, /using only the numbered passages/);
  assert.equal(sent.options.maximumOutputTokens, 256);
  console.log("phone: model answer generated through LocalLLM and checked");

  assert.deepEqual(errors, []);
  console.log("ok");
} finally {
  await browser.close();
  server.close();
}

async function page(p, selector) {
  return p.locator(selector).textContent();
}

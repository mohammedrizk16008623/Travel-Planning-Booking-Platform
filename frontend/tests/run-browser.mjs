import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSandbox } from "./sandbox.mjs";

const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(frontend, "coverage", "browser");
const localRequire = createRequire(path.join(frontend, "package.json"));
let playwright;
try {
  playwright = localRequire("playwright/test");
} catch {
  const prefix = process.env.PLAYWRIGHT_PREFIX ?? path.join(os.tmpdir(), "travel-frontend-browser-tests");
  const externalRequire = createRequire(path.join(prefix, "package.json"));
  playwright = externalRequire("playwright/test");
}
const { chromium } = playwright;
const expect = playwright.expect.configure({ timeout: 20_000 });

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForNext(url, child) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Next exited with ${child.exitCode}; inspect coverage/browser/next.log`);
    try {
      const response = await fetch(`${url}/login`, { signal: AbortSignal.timeout(10_000) });
      if (response.ok) return;
    } catch { /* The server may still be starting or compiling. */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Next did not serve /login within three minutes; inspect coverage/browser/next.log");
}

let sandbox;
let browser;
let next;
let log;
let closing;
const close = () => closing ??= (async () => {
  if (browser) await browser.close();
  if (next?.pid && next.exitCode === null) {
    if (process.platform === "win32") {
      // Terminate only the process tree launched by this harness.
      spawnSync("taskkill", ["/PID", String(next.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } else {
      try { process.kill(-next.pid, "SIGTERM"); } catch { /* Already exited. */ }
    }
  }
  if (log !== undefined) closeSync(log);
  if (sandbox) await sandbox.close();
})();
process.once("SIGINT", () => { void close().finally(() => process.exit(130)); });
process.once("SIGTERM", () => { void close().finally(() => process.exit(143)); });

try {
  assert(existsSync(path.join(frontend, "../backend/dist/app.module.js")), "Build the backend before running browser tests: npm --prefix backend run build");
  await mkdir(output, { recursive: true });
  console.log("Starting disposable API sandbox...");
  sandbox = await createSandbox();
  const port = await freePort();
  const url = `http://localhost:${port}`;
  log = openSync(path.join(output, "next.log"), "w");
  next = spawn(process.execPath, [localRequire.resolve("next/dist/bin/next"), "dev", "--port", String(port), "--hostname", "localhost"], {
    cwd: frontend,
    env: { ...process.env, NODE_ENV: "development", BACKEND_URL: sandbox.url, NEXT_TELEMETRY_DISABLED: "1" },
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["ignore", log, log],
  });
  next.on("error", (error) => { console.error(error.message); });
  console.log("Waiting for Next.js...");
  await waitForNext(url, next);
  const channel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
  browser = await chromium.launch({ channel, headless: true });
  const results = [];
  const testFiles = (await readdir(path.join(frontend, "tests"))).filter((name) => name.endsWith(".scenarios.mjs")).sort();
  const scenarios = (await Promise.all(testFiles.map((name) => import(new URL(name, import.meta.url))))).flatMap((module) => module.scenarios);
  for (const [name, run] of scenarios) {
    const context = await browser.newContext({ baseURL: url, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(60_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const started = Date.now();
    try {
      await run({ page, context, sandbox, expect, assert, url });
      assert.deepEqual(errors, [], "No uncaught browser errors");
      results.push({ name, status: "passed", durationMs: Date.now() - started });
      console.log(`PASS ${name}`);
    } catch (error) {
      const file = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      await page.screenshot({ path: path.join(output, `${file}.png`), fullPage: true }).catch(() => {});
      await writeFile(path.join(output, `${file}.html`), await page.content().catch(() => ""));
      results.push({ name, status: "failed", durationMs: Date.now() - started, error: error.message, pageErrors: errors });
      console.error(`FAIL ${name}: ${error.message}`);
    } finally {
      await context.close();
    }
  }
  await writeFile(path.join(output, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
  const failures = results.filter((result) => result.status === "failed");
  console.log(`${results.length - failures.length}/${results.length} browser scenarios passed. Results: frontend/coverage/browser/results.json`);
  if (failures.length) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await close();
}

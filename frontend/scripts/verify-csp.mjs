#!/usr/bin/env node
/**
 * Verifies the Content-Security-Policy of the static export in a real browser.
 *
 * A policy that is wrong in a subtle way looks fine until it blocks the app: the inline scripts
 * Next.js emits carry the React payload, so a single stale hash and the page renders as a blank
 * shell. This check proves three things in Chrome:
 *
 *   1. the page loads with no policy violation,
 *   2. the inline scripts the export really contains still run,
 *   3. an inline script that is not in the hash list is blocked.
 *
 * Usage: node scripts/verify-csp.mjs [--browser <path>]
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "./static-server.mjs";

const FRONTEND_ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = join(FRONTEND_ROOT, "out");

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const PORT = 9333;
const SERVER_PORT = 4322;

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function targetSocket() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // The browser is still starting.
    }
    await sleep(250);
  }
  throw new Error("Chrome did not expose a debugging target");
}

function connect(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  const events = [];
  let nextId = 1;
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    } else if (message.method) {
      events.push(message);
    }
  });
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve);
    socket.addEventListener("error", reject);
  });
  const send = async (method, params = {}) => {
    await ready;
    const id = nextId++;
    const answer = new Promise((resolve) => pending.set(id, resolve));
    socket.send(JSON.stringify({ id, method, params }));
    return answer;
  };
  return { send, events, close: () => socket.close() };
}

async function evaluate(session, expression) {
  const answer = await session.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return answer.result?.result?.value;
}

async function visit(url) {
  const session = connect(await targetSocket());
  await session.send("Runtime.enable");
  await session.send("Log.enable");
  await session.send("Page.enable");
  await session.send("Page.navigate", { url });
  await sleep(3500);

  const violations = session.events
    .filter((event) => event.method === "Log.entryAdded")
    .map((event) => event.params?.entry?.text ?? "")
    .filter((text) => /violates the following Content Security Policy|Refused to/i.test(text));

  // The RSC payload is delivered by an inline script; if the hashes were wrong, it would not
  // have run and the page would stay an empty shell.
  const flight = await evaluate(session, "Array.isArray(window.__next_f)");
  const probeRan = await evaluate(session, "window.__CSP_PROBE_RAN === true");

  session.close();
  return { violations, flight, probeRan };
}

const chromePath = findChrome();
if (!chromePath) {
  console.error("No Chrome or Chromium found. Set CHROME_PATH to run this check.");
  process.exit(1);
}

const profile = mkdtempSync(join(tmpdir(), "masroof-csp-"));
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "about:blank",
  ],
  { stdio: "ignore" },
);

// A copy of the real page with one extra inline script that is not in the hash list.
const probePath = join(OUT_DIR, "csp-probe.html");
const page = readFileSync(join(OUT_DIR, "index.html"), "utf8");
writeFileSync(probePath, page.replace("</head>", "<script>window.__CSP_PROBE_RAN=true;</script></head>"), "utf8");

const server = await startStaticServer(OUT_DIR, SERVER_PORT);

let results;
try {
  results = {
    page: await visit(`http://localhost:${SERVER_PORT}/`),
    probe: await visit(`http://localhost:${SERVER_PORT}/csp-probe.html`),
  };
} finally {
  chrome.kill();
  server.close();
  rmSync(probePath, { force: true });
  // Windows keeps the profile locked for a moment after Chrome exits; a leftover temp
  // directory is not worth failing the check over.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Left behind in the temp directory.
  }
}

console.log(JSON.stringify(results, null, 2));

const problems = [];
if (results.page.violations.length > 0) problems.push(`the page reports ${results.page.violations.length} policy violation(s)`);
if (results.page.flight !== true) problems.push("the inline React payload did not run, so the hashes are wrong");
if (results.page.probeRan !== false) problems.push("the page executed a script it should not have");
if (results.probe.probeRan !== false) problems.push("an unhashed inline script was not blocked");
if (results.probe.flight !== true) problems.push("the probe page did not run its own inline scripts");

if (problems.length > 0) {
  console.error(`FAILED: ${problems.join("; ")}`);
  process.exit(1);
}
console.log("CSP verified in Chrome: the page loads clean, its inline scripts run, and an unhashed inline script is blocked.");

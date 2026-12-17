#!/usr/bin/env node
/**
 * Injects a Content-Security-Policy into every page of the static export.
 *
 * Why a build step rather than a header: a static export is served straight from the CDN, and
 * the hash of an inline script changes with every build. A policy written by hand would be wrong
 * after the next deploy, and a policy with 'unsafe-inline' would not block an injected script at
 * all. This script hashes the inline scripts each page actually contains and writes the policy
 * into that page, so the hashes are always correct and nobody has to maintain them.
 *
 * The policy travels as a `<meta http-equiv="Content-Security-Policy">`, which every browser
 * honours. A meta policy cannot carry `frame-ancestors` or `report-uri`, and the browser logs an
 * error for `frame-ancestors`; framing is stopped by `X-Frame-Options: DENY` in render.yaml
 * instead.
 *
 * Usage: node scripts/inject-csp.mjs [--check]
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const FRONTEND_ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = join(FRONTEND_ROOT, "out");

const META_TAG = "content-security-policy";

/**
 * The API origin the browser talks to. Baked into the bundle at build time.
 *
 * `next build` loads `.env` itself, so this script has to read the same file to agree with the
 * bundle: a policy that allowed a different origin would break every API call in the page.
 */
function readApiOrigin() {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  try {
    const env = readFileSync(join(FRONTEND_ROOT, ".env"), "utf8");
    for (const line of env.split(/\r?\n/)) {
      const match = line.match(/^\s*NEXT_PUBLIC_API_URL\s*=\s*(.+?)\s*$/);
      if (match) return match[1].replace(/^["']|["']$/g, "");
    }
  } catch {
    // No .env file: the platform supplies the variable, or the default below applies.
  }
  return "http://127.0.0.1:3001";
}

const API_ORIGIN = readApiOrigin();

/** Every `.html` file in the export. */
function htmlFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...htmlFiles(full));
    } else if (entry.endsWith(".html")) {
      out.push(full);
    }
  }
  return out;
}

/**
 * The inline scripts in a document, in source order.
 *
 * The content is the raw text between the tags. The HTML parser normalises line endings before
 * the browser sees them, so the hash is computed over the normalised text - otherwise a file
 * written with CRLF would hash differently from what the browser hashes.
 */
function inlineScripts(html) {
  const scripts = [];
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const attributes = match[1] ?? "";
    // A script with a `src` is covered by 'self' and carries no inline content.
    if (/\bsrc\s*=/i.test(attributes)) continue;
    scripts.push(match[2].replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
  }
  return scripts;
}

function hashOf(content) {
  return `'sha256-${createHash("sha256").update(content, "utf8").digest("base64")}'`;
}

/**
 * The policy for one page.
 *
 * `script-src` carries the hashes of that page's own inline scripts and nothing else: there is
 * no 'unsafe-inline', so a script injected into the markup is blocked.
 */
function policyFor(hashes) {
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `script-src 'self' ${hashes.join(" ")}`,
    // The app styles elements with inline style attributes, which style-src governs.
    "style-src 'self' 'unsafe-inline'",
    // Receipt evidence is served from signed Supabase Storage URLs.
    "img-src 'self' data: blob: https://*.supabase.co",
    "font-src 'self' data:",
    `connect-src 'self' ${API_ORIGIN}`,
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
  ];
  // Only meaningful when the API is reached over TLS; it would break a local http:// preview.
  if (API_ORIGIN.startsWith("https://")) directives.push("upgrade-insecure-requests");
  // The trailing semicolon matters: the policy is terminated, so the last directive is never
  // read as part of the one before it.
  return `${directives.join("; ")};`;
}

function metaTagFor(policy) {
  return `<meta http-equiv="${META_TAG}" content="${policy.replace(/"/g, "&quot;")}"/>`;
}

/** Removes a policy this script added earlier, so a rebuild is idempotent. */
function stripInjectedMeta(html) {
  return html.replace(new RegExp(`<meta http-equiv="${META_TAG}"[^>]*\\/>`, "g"), "");
}

function main() {
  const check = process.argv.includes("--check");
  let files;
  try {
    files = htmlFiles(OUT_DIR);
  } catch {
    console.error(`No export found at ${OUT_DIR}. Run "next build" first.`);
    process.exit(1);
  }

  let injected = 0;
  const problems = [];

  for (const file of files) {
    const original = readFileSync(file, "utf8");
    const hashes = [...new Set(inlineScripts(original).map(hashOf))];
    const policy = policyFor(hashes);
    const stripped = stripInjectedMeta(original);

    if (check) {
      // The policy must already be in the file, and it must be the policy this page needs.
      if (!original.includes(metaTagFor(policy))) {
        problems.push(relative(FRONTEND_ROOT, file));
      }
      continue;
    }

    const headIndex = stripped.indexOf("<head>");
    if (headIndex === -1) {
      problems.push(`${relative(FRONTEND_ROOT, file)}: no <head> to inject into`);
      continue;
    }
    const insertAt = headIndex + "<head>".length;
    const next = stripped.slice(0, insertAt) + metaTagFor(policy) + stripped.slice(insertAt);
    writeFileSync(file, next, "utf8");
    injected += 1;
  }

  if (check) {
    if (problems.length > 0) {
      console.error(`Content-Security-Policy missing or stale in ${problems.length} page(s):`);
      for (const problem of problems.slice(0, 10)) console.error(`  ${problem}`);
      process.exit(1);
    }
    console.log(`Content-Security-Policy present and current in ${files.length} pages.`);
    return;
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`Injected a Content-Security-Policy into ${injected} pages.`);
  console.log(`connect-src allows ${API_ORIGIN}.`);
}

main();

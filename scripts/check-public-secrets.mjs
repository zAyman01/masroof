#!/usr/bin/env node
/**
 * Fails the build when Supabase secret material reaches somewhere it can be published.
 *
 * The frontend is a static export: every `NEXT_PUBLIC_*` value is inlined into a public bundle.
 * A Supabase secret key in one of those variables bypasses Row Level Security and grants full
 * read/write on the database and Storage - and the variable name would say "anon".
 *
 * Two rules:
 *   1. No tracked file may contain Supabase secret material.
 *   2. No `NEXT_PUBLIC_*` variable may hold secret material, in a tracked file or in a local
 *      `.env` (the local rule catches the mistake before it is ever committed).
 *
 * The patterns are assembled from fragments so this file does not match itself.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const SECRET_PREFIX = ["sb", "secret", ""].join("_");
const ROLE_MARKER = ["service", "role"].join("_");
const PUBLIC_PREFIX = "NEXT_PUBLIC_";

// A modern Supabase secret key: `sb_secret_` followed by a long opaque suffix.
const MODERN_SECRET = new RegExp(`${SECRET_PREFIX}[A-Za-z0-9_-]{20,}`);
// A legacy JWT: three base64url segments.
const LEGACY_JWT = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
// A `NEXT_PUBLIC_` assignment.
const PUBLIC_ASSIGNMENT = new RegExp(`${PUBLIC_PREFIX}[A-Z0-9_]*\\s*=\\s*([^\\s#]+)`, "g");

const TEXT_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".jsonc",
  ".md", ".mdx", ".txt", ".yml", ".yaml", ".toml", ".env", ".example",
  ".sh", ".ps1", ".html", ".css", ".svg",
]);

const SKIP_DIRECTORIES = new Set([
  ".git", "node_modules", ".next", "out", "coverage", ".turbo", ".vitest-cache", ".pnpm-store",
]);

/** True when the text holds Supabase secret material. */
function holdsSecret(text) {
  if (MODERN_SECRET.test(text)) return true;
  for (const jwt of text.match(LEGACY_JWT) ?? []) {
    try {
      const payload = jwt.split(".")[1];
      const decoded = Buffer.from(payload, "base64url").toString("utf8");
      if (decoded.includes(ROLE_MARKER)) return true;
    } catch {
      // A malformed segment is not a Supabase key; ignore it.
    }
  }
  return false;
}

/** True when a `NEXT_PUBLIC_` variable on this line holds secret material. */
function publicVarHoldsSecret(text) {
  for (const match of text.matchAll(PUBLIC_ASSIGNMENT)) {
    if (holdsSecret(match[1] ?? "")) return true;
  }
  return false;
}

function isTextFile(path) {
  const extension = extname(path);
  if (path.endsWith(".env") || path.endsWith(".env.example") || path.endsWith(".env.local")) return true;
  if (TEXT_EXTENSIONS.has(extension)) return true;
  // Extensionless files such as `Dockerfile` and `LICENSE`.
  try {
    return statSync(path).size < 512 * 1024;
  } catch {
    return false;
  }
}

function trackedFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
    return out.split("\0").filter(Boolean);
  } catch {
    return [];
  }
}

const violations = [];

/**
 * @param file    path shown in the report
 * @param contents the file text
 * @param forbidAnySecret when true, any secret material is a violation. This is the rule for
 *   tracked files: a published repository must not carry secret material at all. It is false
 *   for local `.env` files, where the server-side secret key legitimately lives.
 */
function scan(file, contents, forbidAnySecret) {
  if (!isTextFile(file)) return;
  const lines = contents.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (forbidAnySecret && holdsSecret(line)) {
      violations.push({ file, line: index + 1, reason: "Supabase secret material" });
    } else if (publicVarHoldsSecret(line)) {
      violations.push({ file, line: index + 1, reason: `${PUBLIC_PREFIX} variable holds secret material` });
    }
  });
}

for (const relativePath of trackedFiles()) {
  const absolute = join(ROOT, relativePath);
  if (relativePath.split(/[\\/]/).some((part) => SKIP_DIRECTORIES.has(part))) continue;
  try {
    scan(relativePath, readFileSync(absolute, "utf8"), true);
  } catch {
    // A file that disappeared mid-scan is not a violation.
  }
}

// Local env files: gitignored, so git ls-files never sees them, but this is where the mistake
// actually happens. Only the PUBLIC_ rule applies here: backend/.env is exactly where the
// server-side secret key belongs. The check runs in CI too, where these files do not exist.
for (const candidate of ["frontend/.env", "frontend/.env.local", "backend/.env", "backend/.env.local"]) {
  const absolute = join(ROOT, candidate);
  try {
    scan(candidate, readFileSync(absolute, "utf8"), false);
  } catch {
    // Not present.
  }
}

if (violations.length > 0) {
  console.error("\nSecret material found where it can be published:\n");
  for (const violation of violations) {
    console.error(`  ${violation.file}:${violation.line}  ${violation.reason}`);
  }
  console.error(
    "\nSupabase secret keys bypass Row Level Security. Rotate the key, remove it from the file,\n" +
      "and keep it out of every NEXT_PUBLIC_ variable.\n",
  );
  process.exit(1);
}

console.log("No Supabase secret material in tracked files or local env files.");

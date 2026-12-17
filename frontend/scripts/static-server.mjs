#!/usr/bin/env node
/**
 * Serves the static export over HTTP, for the CSP check and for local previews.
 *
 * Usage: node scripts/static-server.mjs [dir] [port]
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.argv[2] ?? join(fileURLToPath(new URL("..", import.meta.url)), "out");
const PORT = Number(process.argv[3] ?? 4321);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

export function startStaticServer(root = ROOT, port = PORT) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    // A trailing slash names the same route as the path without it.
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "").replace(/[\\/]+$/, "");
    let path = join(root, relative);

    // A Next.js static export writes both `login.html` and a `login/` directory that holds only
    // the client-side navigation payloads. The page is the `.html` file, so it is looked for
    // first; the directory is the fallback for a route that really is a directory.
    if (!existsSync(path) || statSync(path).isDirectory()) {
      const asHtml = `${path}.html`;
      if (existsSync(asHtml) && statSync(asHtml).isFile()) {
        path = asHtml;
      } else if (existsSync(path) && statSync(path).isDirectory()) {
        path = join(path, "index.html");
      }
    }

    if (!existsSync(path) || !statSync(path).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
    createReadStream(path).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(port, () => resolve({ server, port, close: () => server.close() }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = process.argv[2] ?? ROOT;
  const port = Number(process.argv[3] ?? PORT);
  const { port: actual } = await startStaticServer(root, port);
  console.log(`serving ${root} on http://localhost:${actual}`);
}

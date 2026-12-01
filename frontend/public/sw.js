// Masroof service worker: app shell only. Mirrors src/lib/sw-policy.ts (keep in sync).
// Never caches /api/* or app pages, so nothing private is readable after sign-out.
const CACHE_VERSION = "v1";
const CACHE = `masroof-shell-${CACHE_VERSION}`;
const PRECACHE = ["/offline", "/icons/icon-192.png", "/icons/icon-512.png"];

function shouldCache(url, method) {
  if (method !== "GET" || url.origin !== self.location.origin) return false;
  const p = url.pathname;
  return p === "/offline" || p.startsWith("/_next/static/") || p.startsWith("/icons/") || p.startsWith("/brand/");
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode === "navigate") {
    // Network first; only a failed network (offline) falls back to the cached offline page.
    event.respondWith(fetch(req).catch(() => caches.match("/offline")));
    return;
  }
  const url = new URL(req.url);
  if (!shouldCache(url, req.method)) return;
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

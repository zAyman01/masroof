/**
 * What the service worker may cache. Only the offline page and static, non-personal assets:
 * never `/api/*` and never an app page, so nothing private survives sign-out.
 * `public/sw.js` re-implements this rule (it cannot import TypeScript); keep them in sync.
 */
export function shouldCache(url: URL, method: string, origin?: string): boolean {
  if (method !== "GET") return false;
  if (origin !== undefined && url.origin !== origin) return false;
  const p = url.pathname;
  return p === "/offline" || p.startsWith("/_next/static/") || p.startsWith("/icons/") || p.startsWith("/brand/");
}

const PUBLIC = new Set(["/", "/login", "/auth/confirm", "/lang", "/offline", "/manifest.webmanifest", "/sw.js"]);

/** Paths a signed-out visitor may load. Everything else requires a session. */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC.has(pathname);
}

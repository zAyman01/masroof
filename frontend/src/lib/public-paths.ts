const PUBLIC = new Set([
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/auth/confirm",
  "/lang",
  "/offline",
  "/manifest.webmanifest",
  "/sw.js",
]);

const AUTH_ENTRY = new Set(["/login", "/signup", "/forgot-password", "/reset-password"]);

/** Paths a signed-out visitor may load. Everything else requires a session. */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC.has(pathname);
}

/** Auth entry pages that a normally signed-in user should be redirected away from to /dashboard. */
export function isAuthEntryPath(pathname: string): boolean {
  return AUTH_ENTRY.has(pathname);
}

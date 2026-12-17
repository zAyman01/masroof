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
  // An unknown path is treated as public. The router does not know the path on the first render
  // of a statically exported page, and a profile probe fired at that moment would answer 401
  // and sign the visitor out.
  return pathname === "" || PUBLIC.has(pathname);
}

/** Auth entry pages that a normally signed-in user should be redirected away from to /dashboard. */
export function isAuthEntryPath(pathname: string): boolean {
  return AUTH_ENTRY.has(pathname);
}

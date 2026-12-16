/**
 * Allowed browser origins. One list serves both the CORS allowlist and the origin check that
 * cookie-authenticated requests must pass, so the two can never drift apart.
 */
export function originsFromEnv(value = process.env.FRONTEND_ORIGINS): string[] {
  const list = (value ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length > 0 ? list : ["http://localhost:3000"];
}

/** True when the request carries an Origin header that is on the allowlist. */
export function isAllowedOrigin(
  origin: string | undefined | null,
  allowed: string[] = originsFromEnv(),
): boolean {
  if (!origin) return false;
  return allowed.includes(origin);
}

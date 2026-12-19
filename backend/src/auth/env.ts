/**
 * Environment semantics shared by the auth layer.
 *
 * `NODE_ENV` is deliberately fail-closed: only an explicit `development` relaxes a production
 * control. An unset `NODE_ENV` - the state a hosting platform can leave a service in - therefore
 * behaves like production, so a missing variable can never quietly downgrade a security control.
 */
export function isProduction(): boolean {
  return process.env.NODE_ENV !== "development";
}

/** Minimum length of the HS256 signing secret (bytes of UTF-8). */
export const JWT_SECRET_MIN_CHARS = 32;

/**
 * The HS256 key for access tokens. Fail closed: a missing or short secret is a startup-time
 * error, never a silently weak key.
 */
export function jwtSecret(env: NodeJS.ProcessEnv = process.env): Uint8Array {
  const raw = env.JWT_SECRET;
  if (!raw || raw.length < JWT_SECRET_MIN_CHARS) {
    throw new Error(`JWT_SECRET must be set to at least ${JWT_SECRET_MIN_CHARS} characters`);
  }
  return new TextEncoder().encode(raw);
}

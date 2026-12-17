import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * Verifies a bearer token and returns the auth id (`sub`) plus the account email when the token
 * carries one. Throws on any failure.
 */
export type VerifyToken = (token: string) => Promise<{ authId: string; email?: string | null }>;

/** The signing keys could not be fetched (network, timeout, bad JWKS response): not the token's fault. */
export class AuthUnavailableError extends Error {
  constructor() {
    super("auth key set unavailable");
    this.name = "AuthUnavailableError";
  }
}

export function createVerifier(opts: { issuer: string; jwks: JWTVerifyGetKey }): VerifyToken {
  return async (token) => {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, opts.jwks, {
        issuer: opts.issuer,
        audience: "authenticated",
        algorithms: ["ES256", "RS256"],
        // Absorbs clock skew between this server and Supabase.
        clockTolerance: 30,
      }));
    } catch (e) {
      // jose reports token problems as JOSEErrors; anything else (or a JWKS fetch failure) means
      // the key set is unreachable, which must not look like an expired session to the client.
      if (e instanceof errors.JWKSTimeout || e instanceof errors.JWKSInvalid || !(e instanceof errors.JOSEError)) {
        throw new AuthUnavailableError();
      }
      throw e;
    }
    if (typeof payload.sub !== "string" || payload.sub === "") throw new errors.JWTInvalid("token has no sub");
    return { authId: payload.sub, email: typeof payload.email === "string" ? payload.email : null };
  };
}

/** Verifier for Supabase Auth access tokens, checked against the project's JWKS. */
export function supabaseVerifier(env: NodeJS.ProcessEnv = process.env): VerifyToken {
  const url = env.SUPABASE_URL?.replace(/\/+$/, "");
  if (!url) throw new Error("SUPABASE_URL not set");
  const issuer = `${url}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  return createVerifier({ issuer, jwks });
}

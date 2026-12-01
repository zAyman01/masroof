import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/** Verifies a bearer token and returns the auth id (`sub`). Throws on any failure. */
export type VerifyToken = (token: string) => Promise<{ authId: string }>;

export function createVerifier(opts: { issuer: string; jwks: JWTVerifyGetKey }): VerifyToken {
  return async (token) => {
    const { payload } = await jwtVerify(token, opts.jwks, {
      issuer: opts.issuer,
      audience: "authenticated",
      algorithms: ["ES256", "RS256"],
    });
    if (typeof payload.sub !== "string" || payload.sub === "") throw new Error("token has no sub");
    return { authId: payload.sub };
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

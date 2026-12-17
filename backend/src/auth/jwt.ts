import { errors, jwtVerify, SignJWT } from "jose";
import { jwtSecret } from "./env";

/**
 * Access tokens are our own HS256 JWTs: short-lived, verified with a single server-side key.
 * The browser never sees them in JS (httpOnly cookie); the token carries the AuthAccount id
 * (`sub`) and the AuthSession row (`sid`) so a revoked session can be rejected immediately.
 */
export const ACCESS_TOKEN_TTL_SEC = 15 * 60;
export const JWT_ISSUER = "masroof-api";
export const JWT_AUDIENCE = "masroof";

export type AccessTokenClaims = { authAccountId: string; sessionId: string };

export type AccessTokenOptions = { nowSec?: number; secret?: Uint8Array };

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export async function signAccessToken(claims: AccessTokenClaims, options: AccessTokenOptions = {}): Promise<string> {
  const now = options.nowSec ?? nowSeconds();
  const secret = options.secret ?? jwtSecret();
  return new SignJWT({ sid: claims.sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.authAccountId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + ACCESS_TOKEN_TTL_SEC)
    .sign(secret);
}

/** Throws on a bad signature, wrong issuer/audience/algorithm, expiry, or missing claims. */
export async function verifyAccessToken(
  token: string,
  options: { secret?: Uint8Array } = {},
): Promise<AccessTokenClaims> {
  const { payload } = await jwtVerify(token, options.secret ?? jwtSecret(), {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    algorithms: ["HS256"],
    clockTolerance: 30,
  });
  if (typeof payload.sub !== "string" || payload.sub === "") throw new errors.JWTInvalid("token has no sub");
  if (typeof payload.sid !== "string" || payload.sid === "") throw new errors.JWTInvalid("token has no sid");
  return { authAccountId: payload.sub, sessionId: payload.sid };
}

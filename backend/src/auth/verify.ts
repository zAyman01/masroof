import { errors } from "jose";
import type { Db } from "../db/types";
import { jwtSecret } from "./env";
import { verifyAccessToken } from "./jwt";
import { isSessionActive } from "./sessions";

/**
 * Verifies one of our access tokens and returns the AuthAccount id (`sub`) plus its current email.
 * Throws on any failure.
 */
export type VerifyToken = (token: string) => Promise<{ authAccountId: string; email?: string | null; sessionId?: string }>;

/** Auth could not be checked for a reason that is not the token's fault (config, database). */
export class AuthUnavailableError extends Error {
  constructor() {
    super("auth unavailable");
    this.name = "AuthUnavailableError";
  }
}

/**
 * The production verifier: checks the HS256 signature, then proves the session row is still
 * active (revoked sessions and the 90-day absolute cap are rejected immediately) and that the
 * account still exists. The email is read from the account so a handler never trusts a stale
 * claim.
 *
 * The secret is resolved lazily so a missing `JWT_SECRET` surfaces as 503 rather than as a 401
 * that would silently sign everyone out.
 */
export function sessionVerifier(getDb: () => Promise<Db>, options: { secret?: Uint8Array } = {}): VerifyToken {
  let secret = options.secret;
  return async (token) => {
    if (!secret) {
      try {
        secret = jwtSecret();
      } catch {
        throw new AuthUnavailableError();
      }
    }
    // A bad signature, expiry, issuer/audience or missing claim is a token problem: let it reject.
    const claims = await verifyAccessToken(token, { secret });

    let db: Db;
    try {
      db = await getDb();
    } catch {
      throw new AuthUnavailableError();
    }

    let active: boolean;
    try {
      active = await isSessionActive(db, claims.sessionId);
    } catch {
      throw new AuthUnavailableError();
    }
    if (!active) throw new errors.JWTInvalid("session is not active");

    let account: Awaited<ReturnType<Db["getAuthAccountById"]>>;
    try {
      account = await db.getAuthAccountById(claims.authAccountId);
    } catch {
      throw new AuthUnavailableError();
    }
    if (!account) throw new errors.JWTInvalid("account is gone");

    return { authAccountId: claims.authAccountId, email: account.email, sessionId: claims.sessionId };
  };
}

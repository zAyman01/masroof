import type { AuthSessionRow, Db } from "../db/types";
import { signAccessToken } from "./jwt";
import { hashToken, newId, newOpaqueToken } from "./tokens";

/**
 * Session model: a short-lived access JWT (15 min) plus a rotating refresh token inside a
 * family. Each rotation revokes the presented row and inserts its successor in the same family;
 * presenting an already-rotated token revokes the entire family (reuse detection). Refresh
 * expiry slides 30 days per rotation, capped at 90 days from the first sign-in.
 */
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;
export const ABSOLUTE_SESSION_TTL_SEC = 90 * 24 * 60 * 60;

export type SessionTokens = { accessToken: string; refreshToken: string };

export type SessionContext = {
  userAgent?: string | null;
  ip?: string | null;
  nowSec?: number;
  secret?: Uint8Array;
  /** Accept a just-rotated token for this many seconds so overlapping tabs do not revoke the family. */
  reuseGraceSec?: number;
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Starts a new session (new rotation family) and returns the first token pair. */
export async function createSession(db: Db, authAccountId: string, context: SessionContext = {}): Promise<SessionTokens> {
  const now = context.nowSec ?? nowSeconds();
  const sessionId = newId();
  const refreshToken = newOpaqueToken();
  await db.insertAuthSession({
    id: sessionId,
    authAccountId,
    familyId: newId(),
    refreshTokenHash: hashToken(refreshToken),
    userAgent: context.userAgent ?? null,
    ip: context.ip ?? null,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: now + REFRESH_TOKEN_TTL_SEC,
    absoluteExpiresAt: now + ABSOLUTE_SESSION_TTL_SEC,
    revokedAt: null,
  });
  const accessToken = await signAccessToken({ authAccountId, sessionId }, { nowSec: now, secret: context.secret });
  return { accessToken, refreshToken };
}

/**
 * Exchanges a refresh token for a new pair, or returns null (unknown, expired, or reused).
 * Presenting a token whose row is already revoked revokes its whole family.
 */
export async function rotateSession(
  db: Db,
  rawRefreshToken: string,
  context: SessionContext = {},
): Promise<SessionTokens | null> {
  const now = context.nowSec ?? nowSeconds();
  const current = await db.getAuthSessionByTokenHash(hashToken(rawRefreshToken));
  if (!current) return null;
  if (current.revokedAt !== null) {
    const graceSec = context.reuseGraceSec ?? 0;
    if (graceSec > 0 && (current.revokedAt ?? 0) >= now - graceSec) {
      const successor = await db.getActiveAuthSessionByFamily(current.familyId);
      if (successor) {
        const accessToken = await signAccessToken(
          { authAccountId: successor.authAccountId, sessionId: successor.id },
          { nowSec: now, secret: context.secret },
        );
        return { accessToken, refreshToken: rawRefreshToken };
      }
    }
    await db.revokeAuthSessionFamily(current.familyId, now);
    return null;
  }
  if (current.expiresAt <= now || current.absoluteExpiresAt <= now) {
    await db.revokeAuthSessionIfActive(current.id, now);
    return null;
  }

  return db.transaction(async (tx) => {
    const revoked = await tx.revokeAuthSessionIfActive(current.id, now);
    if (!revoked) {
      const graceSec = context.reuseGraceSec ?? 0;
      if (graceSec > 0) {
        const latest = await tx.getAuthSessionByTokenHash(hashToken(rawRefreshToken));
        if (latest?.revokedAt && latest.revokedAt >= now - graceSec) {
          const successor = await tx.getActiveAuthSessionByFamily(latest.familyId);
          if (successor) {
            const accessToken = await signAccessToken(
              { authAccountId: successor.authAccountId, sessionId: successor.id },
              { nowSec: now, secret: context.secret },
            );
            return { accessToken, refreshToken: rawRefreshToken };
          }
        }
      }
      // A concurrent request rotated this token first; treat it as reuse.
      await tx.revokeAuthSessionFamily(current.familyId, now);
      return null;
    }
    const nextId = newId();
    const refreshToken = newOpaqueToken();
    await tx.insertAuthSession({
      id: nextId,
      authAccountId: current.authAccountId,
      familyId: current.familyId,
      refreshTokenHash: hashToken(refreshToken),
      userAgent: context.userAgent ?? current.userAgent,
      ip: context.ip ?? current.ip,
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now + REFRESH_TOKEN_TTL_SEC,
      absoluteExpiresAt: current.absoluteExpiresAt,
      revokedAt: null,
    });
    const accessToken = await signAccessToken(
      { authAccountId: current.authAccountId, sessionId: nextId },
      { nowSec: now, secret: context.secret },
    );
    return { accessToken, refreshToken };
  });
}

/** Sign-out: revokes the rotation family the presented refresh token belongs to. */
export async function revokeSessionByRefreshToken(db: Db, rawRefreshToken: string, nowSec = nowSeconds()): Promise<void> {
  const current = await db.getAuthSessionByTokenHash(hashToken(rawRefreshToken));
  if (!current) return;
  await db.revokeAuthSessionFamily(current.familyId, nowSec);
}

/** The live session row a refresh token belongs to, or null when it is unknown or no longer valid. */
export async function sessionByRefreshToken(
  db: Db,
  rawRefreshToken: string,
  nowSec = nowSeconds(),
): Promise<AuthSessionRow | null> {
  const row = await db.getAuthSessionByTokenHash(hashToken(rawRefreshToken));
  if (!row || row.revokedAt !== null || row.expiresAt <= nowSec || row.absoluteExpiresAt <= nowSec) return null;
  return row;
}

/** The live rotation family of a refresh token, or null. */
export async function familyIdForRefreshToken(
  db: Db,
  rawRefreshToken: string,
  nowSec = nowSeconds(),
): Promise<string | null> {
  return (await sessionByRefreshToken(db, rawRefreshToken, nowSec))?.familyId ?? null;
}

/** Revokes every active session of an account, optionally sparing the current device's family. */
export async function revokeAccountSessions(
  db: Db,
  authAccountId: string,
  exceptFamilyId?: string,
  nowSec = nowSeconds(),
): Promise<number> {
  return db.revokeAuthAccountSessions(authAccountId, nowSec, exceptFamilyId);
}

/** True while the access token's session row exists and is neither revoked nor past its absolute cap. */
export async function isSessionActive(db: Db, sessionId: string, nowSec = nowSeconds()): Promise<boolean> {
  const row = await db.getAuthSessionById(sessionId);
  return row !== null && row.revokedAt === null && row.absoluteExpiresAt > nowSec;
}

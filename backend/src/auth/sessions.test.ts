import { describe, expect, it } from "vitest";
import { MemoryDb } from "../db/memory";
import { verifyAccessToken } from "./jwt";
import {
  ABSOLUTE_SESSION_TTL_SEC,
  createSession,
  familyIdForRefreshToken,
  isSessionActive,
  REFRESH_TOKEN_TTL_SEC,
  revokeAccountSessions,
  revokeSessionByRefreshToken,
  rotateSession,
} from "./sessions";
import { hashToken } from "./tokens";

const SECRET = new TextEncoder().encode("s".repeat(48));
const ACCOUNT = "acct-1";
const T0 = 1_800_000_000;

async function freshDb() {
  const db = new MemoryDb();
  await db.createAuthAccount({ id: ACCOUNT, email: "a@example.com", passwordHash: "h", nowSec: T0 });
  return db;
}

describe("sessions", () => {
  it("stores only the refresh token hash and signs a verifiable access token", async () => {
    const db = await freshDb();
    const tokens = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const claims = await verifyAccessToken(tokens.accessToken, { secret: SECRET });
    expect(claims.authAccountId).toBe(ACCOUNT);
    expect(await db.getAuthSessionByTokenHash(hashToken(tokens.refreshToken))).not.toBeNull();
    expect(await db.getAuthSessionByTokenHash(tokens.refreshToken)).toBeNull();
    expect(await isSessionActive(db, claims.sessionId, T0)).toBe(true);
  });

  it("rotates the refresh token and revokes the presented row", async () => {
    const db = await freshDb();
    const first = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const second = await rotateSession(db, first.refreshToken, { nowSec: T0 + 60, secret: SECRET });
    expect(second).not.toBeNull();
    expect(second!.refreshToken).not.toBe(first.refreshToken);
    expect(await db.getAuthSessionByTokenHash(hashToken(first.refreshToken))).toMatchObject({ revokedAt: T0 + 60 });
    const claims = await verifyAccessToken(second!.accessToken, { secret: SECRET });
    expect(await isSessionActive(db, claims.sessionId, T0 + 60)).toBe(true);
  });

  it("revokes the whole family when a rotated token is replayed outside the grace window", async () => {
    const db = await freshDb();
    const first = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const second = await rotateSession(db, first.refreshToken, { nowSec: T0 + 60, secret: SECRET });
    // The attacker replays the old token; the legitimate successor must die too.
    await expect(rotateSession(db, first.refreshToken, { nowSec: T0 + 90, secret: SECRET, reuseGraceSec: 10 })).resolves.toBeNull();
    await expect(rotateSession(db, second!.refreshToken, { nowSec: T0 + 120, secret: SECRET, reuseGraceSec: 10 })).resolves.toBeNull();
  });

  it("accepts a just-rotated token during the grace window so delayed tabs can catch up", async () => {
    const db = await freshDb();
    const first = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const second = await rotateSession(db, first.refreshToken, { nowSec: T0 + 60, secret: SECRET });
    const replay = await rotateSession(db, first.refreshToken, { nowSec: T0 + 65, secret: SECRET, reuseGraceSec: 60 });
    expect(replay).not.toBeNull();
    await expect(rotateSession(db, second!.refreshToken, { nowSec: T0 + 70, secret: SECRET, reuseGraceSec: 60 })).resolves.not.toBeNull();
  });

  it("slides the 30-day refresh expiry and caps the session at 90 days", async () => {
    const db = await freshDb();
    const first = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const later = await rotateSession(db, first.refreshToken, { nowSec: T0 + 20 * 24 * 3600, secret: SECRET });
    const row = await db.getAuthSessionByTokenHash(hashToken(later!.refreshToken));
    expect(row?.expiresAt).toBe(T0 + 20 * 24 * 3600 + REFRESH_TOKEN_TTL_SEC);
    expect(row?.absoluteExpiresAt).toBe(T0 + ABSOLUTE_SESSION_TTL_SEC);

    const pastCap = await rotateSession(db, later!.refreshToken, { nowSec: T0 + ABSOLUTE_SESSION_TTL_SEC + 1, secret: SECRET });
    expect(pastCap).toBeNull();
  });

  it("rejects an unknown or expired refresh token", async () => {
    const db = await freshDb();
    await expect(rotateSession(db, "unknown-token", { nowSec: T0, secret: SECRET })).resolves.toBeNull();
    const first = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    await expect(
      rotateSession(db, first.refreshToken, { nowSec: T0 + REFRESH_TOKEN_TTL_SEC + 1, secret: SECRET }),
    ).resolves.toBeNull();
  });

  it("revokes one family on sign-out without touching other devices", async () => {
    const db = await freshDb();
    const phone = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const laptop = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    await revokeSessionByRefreshToken(db, phone.refreshToken, T0 + 10);
    await expect(rotateSession(db, phone.refreshToken, { nowSec: T0 + 20, secret: SECRET })).resolves.toBeNull();
    await expect(rotateSession(db, laptop.refreshToken, { nowSec: T0 + 20, secret: SECRET })).resolves.not.toBeNull();
  });

  it("revokes every session except the current family", async () => {
    const db = await freshDb();
    const current = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const other = await createSession(db, ACCOUNT, { nowSec: T0, secret: SECRET });
    const keepFamily = await familyIdForRefreshToken(db, current.refreshToken, T0);
    const revoked = await revokeAccountSessions(db, ACCOUNT, keepFamily ?? undefined, T0 + 10);
    expect(revoked).toBe(1);
    await expect(rotateSession(db, other.refreshToken, { nowSec: T0 + 20, secret: SECRET })).resolves.toBeNull();
    await expect(rotateSession(db, current.refreshToken, { nowSec: T0 + 20, secret: SECRET })).resolves.not.toBeNull();
  });
});

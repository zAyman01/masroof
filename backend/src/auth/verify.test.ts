import { beforeEach, describe, expect, it } from "vitest";
import { MemoryDb } from "../db/memory";
import { ACCESS_TOKEN_TTL_SEC, signAccessToken, verifyAccessToken, type AccessTokenClaims } from "./jwt";
import { createSession } from "./sessions";
import { hashToken } from "./tokens";
import { AuthUnavailableError, sessionVerifier, type VerifyToken } from "./verify";

const SECRET = new TextEncoder().encode("s".repeat(48));
const OTHER_SECRET = new TextEncoder().encode("o".repeat(48));
const ACCOUNT = "00000000-0000-4000-8000-000000000001";
const NOW = Math.floor(Date.now() / 1000);

let db: MemoryDb;
let verify: VerifyToken;
let session: { accessToken: string; refreshToken: string };
let claims: AccessTokenClaims;

beforeEach(async () => {
  db = new MemoryDb();
  await db.createAuthAccount({
    id: ACCOUNT,
    email: "user@example.com",
    passwordHash: "hash",
    nowSec: NOW,
  });
  session = await createSession(db, ACCOUNT, { nowSec: NOW, secret: SECRET });
  // Recover the session id by verifying the token we just minted.
  claims = await verifyAccessToken(session.accessToken, { secret: SECRET });
  verify = sessionVerifier(async () => db, { secret: SECRET });
});

describe("sessionVerifier", () => {
  it("accepts a valid access token and returns the account id and current email", async () => {
    await expect(verify(session.accessToken)).resolves.toEqual({
      authAccountId: ACCOUNT,
      email: "user@example.com",
      sessionId: claims.sessionId,
    });
  });

  it("rejects a token signed with another key", async () => {
    const forged = await signAccessToken({ authAccountId: ACCOUNT, sessionId: claims.sessionId }, { nowSec: NOW, secret: OTHER_SECRET });
    await expect(verify(forged)).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });

  it("rejects an expired access token", async () => {
    const expired = await signAccessToken(
      { authAccountId: ACCOUNT, sessionId: claims.sessionId },
      { nowSec: NOW - ACCESS_TOKEN_TTL_SEC - 120, secret: SECRET },
    );
    await expect(verify(expired)).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });

  it("rejects a token whose session was revoked", async () => {
    await db.revokeAuthAccountSessions(ACCOUNT, NOW + 1);
    await expect(verify(session.accessToken)).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });

  it("rejects a token whose session row is gone", async () => {
    const orphan = await signAccessToken({ authAccountId: ACCOUNT, sessionId: "missing-session" }, { nowSec: NOW, secret: SECRET });
    await expect(verify(orphan)).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });

  it("rejects a token whose account no longer exists", async () => {
    const sessionId = "00000000-0000-4000-8000-0000000000aa";
    await db.insertAuthSession({
      id: sessionId,
      authAccountId: "00000000-0000-4000-8000-0000000000ff",
      familyId: "00000000-0000-4000-8000-0000000000ab",
      refreshTokenHash: hashToken("orphan-refresh"),
      userAgent: null,
      ip: null,
      createdAt: NOW,
      lastUsedAt: NOW,
      expiresAt: NOW + 3600,
      absoluteExpiresAt: NOW + 7200,
      revokedAt: null,
    });
    const token = await signAccessToken({ authAccountId: "00000000-0000-4000-8000-0000000000ff", sessionId }, { nowSec: NOW, secret: SECRET });
    await expect(verify(token)).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });

  it("rejects a malformed token as a bad token, not an outage", async () => {
    await expect(verify("not-a-jwt")).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });

  it("is AuthUnavailable when JWT_SECRET is missing or short (fail closed)", async () => {
    const previous = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    try {
      const unconfigured = sessionVerifier(async () => db);
      await expect(unconfigured(session.accessToken)).rejects.toBeInstanceOf(AuthUnavailableError);
    } finally {
      if (previous !== undefined) process.env.JWT_SECRET = previous;
    }
  });

  it("is AuthUnavailable when the database cannot be reached", async () => {
    class DownDb extends MemoryDb {
      override async getAuthSessionById(): Promise<never> {
        throw new Error("connection refused");
      }
    }
    const down = new DownDb();
    const unconfigured = sessionVerifier(async () => down, { secret: SECRET });
    await expect(unconfigured(session.accessToken)).rejects.toBeInstanceOf(AuthUnavailableError);
  });
});

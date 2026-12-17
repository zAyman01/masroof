import { describe, expect, it } from "vitest";
import { MemoryDb } from "../db/memory";
import {
  consumeEmailToken,
  EMAIL_SEND_LIMIT,
  EMAIL_SEND_WINDOW_SEC,
  EMAIL_TOKEN_TTL_SEC,
  issueEmailToken,
  pruneAuthTokens,
} from "./email-tokens";
import { hashToken } from "./tokens";

const ACCOUNT = "acct-1";
const T0 = 1_800_000_000;

async function freshDb() {
  const db = new MemoryDb();
  await db.createAuthAccount({
    id: ACCOUNT,
    email: "ahmed@example.com",
    passwordHash: "hash",
    nowSec: T0,
  });
  return db;
}

describe("issueEmailToken", () => {
  it("stores only the token hash with the per-purpose expiry", async () => {
    const db = await freshDb();
    const issued = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "verify_email", nowSec: T0 });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.expiresAt).toBe(T0 + EMAIL_TOKEN_TTL_SEC.verify_email);

    const stored = await db.findAuthTokenByHash(hashToken(issued.token));
    expect(stored).not.toBeNull();
    expect(stored?.expiresAt).toBe(T0 + 24 * 60 * 60);
    expect(await db.findAuthTokenByHash(issued.token)).toBeNull();

    const reset = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "reset_password", nowSec: T0 });
    if (!reset.ok) throw new Error("expected reset token");
    expect(reset.expiresAt).toBe(T0 + 30 * 60);
  });

  it("voids previous unused tokens of the same purpose when a fresh link is sent", async () => {
    const db = await freshDb();
    const first = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "verify_email", nowSec: T0 });
    const second = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "verify_email", nowSec: T0 + 60 });
    if (!first.ok || !second.ok) throw new Error("expected issue success");
    expect(await consumeEmailToken(db, { token: first.token, purpose: "verify_email", nowSec: T0 + 70 })).toBeNull();
    expect(await consumeEmailToken(db, { token: second.token, purpose: "verify_email", nowSec: T0 + 70 })).not.toBeNull();
  });

  it("caps sends at 5 per account per purpose per rolling 24 h", async () => {
    const db = await freshDb();
    for (let i = 0; i < EMAIL_SEND_LIMIT; i += 1) {
      const res = await issueEmailToken(db, {
        authAccountId: ACCOUNT,
        purpose: "verify_email",
        nowSec: T0 + i * 10,
      });
      expect(res.ok).toBe(true);
    }
    const blocked = await issueEmailToken(db, {
      authAccountId: ACCOUNT,
      purpose: "verify_email",
      nowSec: T0 + 100,
    });
    expect(blocked).toEqual({
      ok: false,
      reason: "rate_limit",
      retryAfterSec: EMAIL_SEND_WINDOW_SEC - 100,
    });

    // A different purpose has its own budget.
    const reset = await issueEmailToken(db, {
      authAccountId: ACCOUNT,
      purpose: "reset_password",
      nowSec: T0 + 100,
    });
    expect(reset.ok).toBe(true);

    // Once the oldest send leaves the 24 h window, sending is allowed again.
    const later = await issueEmailToken(db, {
      authAccountId: ACCOUNT,
      purpose: "verify_email",
      nowSec: T0 + EMAIL_SEND_WINDOW_SEC,
    });
    expect(later.ok).toBe(true);
  });
});

describe("consumeEmailToken", () => {
  it("redeems a token exactly once", async () => {
    const db = await freshDb();
    const issued = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "reset_password", nowSec: T0 });
    if (!issued.ok) throw new Error("expected issue success");
    const token = issued.token;
    expect(await consumeEmailToken(db, { token, purpose: "reset_password", nowSec: T0 + 10 })).not.toBeNull();
    expect(await consumeEmailToken(db, { token, purpose: "reset_password", nowSec: T0 + 20 })).toBeNull();
  });

  it("rejects expired tokens", async () => {
    const db = await freshDb();
    const issued = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "reset_password", nowSec: T0 });
    if (!issued.ok) throw new Error("expected issue success");
    expect(
      await consumeEmailToken(db, {
        token: issued.token,
        purpose: "reset_password",
        nowSec: T0 + EMAIL_TOKEN_TTL_SEC.reset_password + 1,
      }),
    ).toBeNull();
  });

  it("rejects a token presented for the wrong purpose without burning it", async () => {
    const db = await freshDb();
    const issued = await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "verify_email", nowSec: T0 });
    if (!issued.ok) throw new Error("expected issue success");
    expect(await consumeEmailToken(db, { token: issued.token, purpose: "reset_password", nowSec: T0 + 5 })).toBeNull();
    expect(await consumeEmailToken(db, { token: issued.token, purpose: "verify_email", nowSec: T0 + 10 })).not.toBeNull();
  });

  it("rejects empty and unknown tokens", async () => {
    const db = await freshDb();
    expect(await consumeEmailToken(db, { token: "", purpose: "verify_email" })).toBeNull();
    expect(await consumeEmailToken(db, { token: "nope", purpose: "verify_email" })).toBeNull();
  });
});

describe("pruneAuthTokens", () => {
  it("removes only tokens older than the send-cap window", async () => {
    const db = await freshDb();
    await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "verify_email", nowSec: T0 });
    await issueEmailToken(db, { authAccountId: ACCOUNT, purpose: "reset_password", nowSec: T0 + 1000 });
    expect(await pruneAuthTokens(db, T0 + 100)).toBe(0);
    expect(await pruneAuthTokens(db, T0 + 1000 + EMAIL_SEND_WINDOW_SEC)).toBe(1);
  });
});

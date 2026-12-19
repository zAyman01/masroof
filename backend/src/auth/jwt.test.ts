import { describe, expect, it } from "vitest";
import { jwtSecret } from "./env";
import { ACCESS_TOKEN_TTL_SEC, signAccessToken, verifyAccessToken } from "./jwt";

const SECRET = new TextEncoder().encode("x".repeat(48));
const OTHER = new TextEncoder().encode("y".repeat(48));
const NOW = Math.floor(Date.now() / 1000);

describe("access tokens", () => {
  it("round-trips the account and session ids", async () => {
    const token = await signAccessToken({ authAccountId: "acct-1", sessionId: "ses-1" }, { nowSec: NOW, secret: SECRET });
    await expect(verifyAccessToken(token, { secret: SECRET })).resolves.toEqual({
      authAccountId: "acct-1",
      sessionId: "ses-1",
    });
  });

  it("rejects an expired token", async () => {
    const token = await signAccessToken(
      { authAccountId: "acct-1", sessionId: "ses-1" },
      { nowSec: NOW - ACCESS_TOKEN_TTL_SEC - 120, secret: SECRET },
    );
    await expect(verifyAccessToken(token, { secret: SECRET })).rejects.toThrow();
  });

  it("rejects a token signed with another key", async () => {
    const token = await signAccessToken({ authAccountId: "acct-1", sessionId: "ses-1" }, { nowSec: NOW, secret: SECRET });
    await expect(verifyAccessToken(token, { secret: OTHER })).rejects.toThrow();
  });

  it("rejects a tampered payload", async () => {
    const token = await signAccessToken({ authAccountId: "acct-1", sessionId: "ses-1" }, { nowSec: NOW, secret: SECRET });
    const [header, payload, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), sub: "acct-2" })).toString("base64url");
    await expect(verifyAccessToken(`${header}.${forged}.${signature}`, { secret: SECRET })).rejects.toThrow();
  });

  it("rejects a non-JWT string", async () => {
    await expect(verifyAccessToken("not-a-token", { secret: SECRET })).rejects.toThrow();
  });
});

describe("jwtSecret", () => {
  it("fails closed when missing or short", () => {
    expect(() => jwtSecret({})).toThrow();
    expect(() => jwtSecret({ JWT_SECRET: "too-short" })).toThrow();
  });

  it("accepts a long enough secret", () => {
    expect(jwtSecret({ JWT_SECRET: "a".repeat(32) }).length).toBe(32);
  });
});

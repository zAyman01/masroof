import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  RECOVERY_COOKIE,
  RECOVERY_TTL_MS,
  clearRecoveryCookie,
  parseRecoveryCookie,
  readRecoveryTokens,
  recoveryCookieValue,
  setRecoveryCookie,
} from "./recovery";

const TOKENS = { accessToken: "recovery-access", refreshToken: "recovery-refresh" };

describe("recovery cookie", () => {
  it("round-trips the tokens and the expiry", () => {
    const now = 1_700_000_000_000;
    const raw = recoveryCookieValue(TOKENS, now);
    expect(parseRecoveryCookie(raw, now)).toBe("active");
    expect(parseRecoveryCookie(raw, now + RECOVERY_TTL_MS - 1)).toBe("active");
    expect(readRecoveryTokens(raw)).toEqual(TOKENS);
  });

  it("fails closed once the window has passed", () => {
    const now = 1_700_000_000_000;
    const raw = recoveryCookieValue(TOKENS, now);
    expect(parseRecoveryCookie(raw, now + RECOVERY_TTL_MS + 1)).toBe("expired");
  });

  it("treats a missing or malformed cookie as expired, never active", () => {
    expect(parseRecoveryCookie(undefined)).toBe("none");
    expect(parseRecoveryCookie("")).toBe("none");
    expect(parseRecoveryCookie("garbage")).toBe("expired");
    expect(parseRecoveryCookie("123")).toBe("expired");
    expect(parseRecoveryCookie(".payload")).toBe("expired");
  });

  it("returns null tokens for an unreadable payload", () => {
    expect(readRecoveryTokens("1700000000000.!!!not-base64!!!")).toBeNull();
    expect(readRecoveryTokens(undefined)).toBeNull();
  });

  it("sets and clears the cookie", async () => {
    const app = new Hono();
    app.get("/set", (c) => {
      setRecoveryCookie(c, TOKENS);
      return c.text("ok");
    });
    app.get("/clear", (c) => {
      clearRecoveryCookie(c);
      return c.text("ok");
    });
    const set = await app.request("/set");
    const cookie = set.headers.getSetCookie().find((x) => x.startsWith(`${RECOVERY_COOKIE}=`));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const cleared = await app.request("/clear");
    expect(cleared.headers.getSetCookie()[0]).toMatch(/Max-Age=0/i);
  });
});

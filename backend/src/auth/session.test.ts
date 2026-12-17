import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  REFRESH_COOKIE,
  SESSION_COOKIE,
  clearSessionCookies,
  needsRefresh,
  readJwtExpiry,
  readSessionTokens,
  setSessionCookies,
} from "./session";

function makeJwt(expSeconds: number): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc({ exp: expSeconds })}.sig`;
}

function cookieValue(setCookies: string[], name: string): string | null {
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq > 0 && pair.slice(0, eq).trim() === name) return decodeURIComponent(pair.slice(eq + 1));
  }
  return null;
}

describe("session cookies", () => {
  it("writes both cookies as httpOnly, Lax and path-scoped", async () => {
    const app = new Hono();
    app.get("/set", (c) => {
      setSessionCookies(c, { accessToken: "abc", refreshToken: "def" });
      return c.text("ok");
    });
    const res = await app.request("/set");
    const cookies = res.headers.getSetCookie();
    const session = cookies.find((x) => x.startsWith(`${SESSION_COOKIE}=`));
    const refresh = cookies.find((x) => x.startsWith(`${REFRESH_COOKIE}=`));
    expect(session).toBeDefined();
    expect(refresh).toBeDefined();
    expect(cookieValue(cookies, SESSION_COOKIE)).toBe("abc");
    expect(cookieValue(cookies, REFRESH_COOKIE)).toBe("def");
    for (const raw of cookies) {
      expect(raw).toMatch(/HttpOnly/i);
      expect(raw).toMatch(/SameSite=Lax/i);
      expect(raw).toMatch(/Path=\//i);
    }
  });

  it("reads the tokens back from the request cookies", async () => {
    const app = new Hono();
    let seen: { accessToken: string; refreshToken: string } | null = null;
    app.get("/read", (c) => {
      seen = readSessionTokens(c);
      return c.text("ok");
    });
    await app.request("/read", { headers: { cookie: `${SESSION_COOKIE}=abc; ${REFRESH_COOKIE}=def` } });
    expect(seen).toEqual({ accessToken: "abc", refreshToken: "def" });
  });

  it("returns null when only one of the two cookies is present", async () => {
    const app = new Hono();
    let seen: unknown = "unset";
    app.get("/read", (c) => {
      seen = readSessionTokens(c);
      return c.text("ok");
    });
    await app.request("/read", { headers: { cookie: `${SESSION_COOKIE}=abc` } });
    expect(seen).toBeNull();
  });

  it("clears both cookies", async () => {
    const app = new Hono();
    app.get("/clear", (c) => {
      clearSessionCookies(c);
      return c.text("ok");
    });
    const res = await app.request("/clear");
    const cookies = res.headers.getSetCookie();
    expect(cookies.length).toBe(2);
    for (const raw of cookies) expect(raw).toMatch(/Max-Age=0/i);
  });
});

describe("cookie Secure flag", () => {
  const original = process.env.NODE_ENV;

  afterEach(() => {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  });

  async function setCookieHeader(env: string | undefined): Promise<string> {
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
    const app = new Hono();
    app.get("/set", (c) => {
      setSessionCookies(c, { accessToken: "abc", refreshToken: "def" });
      return c.text("ok");
    });
    const res = await app.request("/set");
    return res.headers.getSetCookie().join("\n");
  }

  it("keeps Secure when NODE_ENV is unset, so a misconfigured host cannot strip it", async () => {
    expect(await setCookieHeader(undefined)).toMatch(/Secure/i);
  });

  it("keeps Secure outside an explicit development environment", async () => {
    expect(await setCookieHeader("production")).toMatch(/Secure/i);
    expect(await setCookieHeader("test")).toMatch(/Secure/i);
  });

  it("drops Secure only for an explicit development environment", async () => {
    expect(await setCookieHeader("development")).not.toMatch(/Secure/i);
  });
});

describe("jwt expiry", () => {
  it("reads the exp claim", () => {
    expect(readJwtExpiry(makeJwt(1_700_000_000))).toBe(1_700_000_000);
  });

  it("returns null for a token that is not a JWT", () => {
    expect(readJwtExpiry("not-a-jwt")).toBeNull();
    expect(readJwtExpiry("a.b")).toBeNull();
  });

  it("needs a refresh when the token is expired, unreadable or about to expire", () => {
    const now = 1_700_000_000_000;
    expect(needsRefresh(makeJwt(now / 1000 + 3600), now)).toBe(false);
    expect(needsRefresh(makeJwt(now / 1000 + 30), now)).toBe(true);
    expect(needsRefresh(makeJwt(now / 1000 - 10), now)).toBe(true);
    expect(needsRefresh("garbage", now)).toBe(true);
  });
});

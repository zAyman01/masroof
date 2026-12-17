import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { getDb, migrate, type Db } from "./db/client";
import { createUserForAuthAccount } from "./db/repo";
import { AuthUnavailableError, type VerifyToken } from "./auth/verify";

const fake: VerifyToken = async (t) => {
  if (!t.startsWith("ok:")) throw new Error("bad token");
  return { authAccountId: t.slice(3) };
};

let db: Db;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  app = createApp({ getDb: async () => db, verify: fake });
});

const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers });

describe("auth", () => {
  it("401 without an Authorization header", async () => {
    const res = await get("/api/dashboard");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });
  it("401 for a token the verifier rejects", async () => {
    expect((await get("/api/dashboard", { authorization: "Bearer bad" })).status).toBe(401);
  });
  it("401 for a non-Bearer scheme", async () => {
    expect((await get("/api/dashboard", { authorization: "Basic ok:x" })).status).toBe(401);
  });
  it("503 (not 401) when the key set cannot be fetched", async () => {
    const down = createApp({
      getDb: async () => db,
      verify: async () => {
        throw new AuthUnavailableError();
      },
    });
    const res = await down.request("/api/dashboard", { headers: { authorization: "Bearer ok:x" } });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "auth unavailable" });
  });
  it("/api/categories needs no token", async () => {
    const res = await get("/api/categories");
    expect(res.status).toBe(200);
    expect((await res.json()).categories.length).toBeGreaterThan(0);
  });
  it("/health needs no token", async () => {
    expect((await get("/health")).status).toBe(200);
  });
  it("a valid token passes auth", async () => {
    expect((await get("/api/profile", { authorization: "Bearer ok:new" })).status).not.toBe(401);
  });
});

describe("cors", () => {  const preflight = (origin: string) =>
    app.request("/api/dashboard", {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "GET" },
    });
  it("allows a listed origin", async () => {
    expect((await preflight("http://localhost:3000")).headers.get("access-control-allow-origin")).toBe(
      "http://localhost:3000",
    );
  });
  it("omits the header for an unlisted origin", async () => {
    expect((await preflight("https://evil.example")).headers.get("access-control-allow-origin")).toBeNull();
  });
  it("exposes Retry-After so a cross-origin client can read it on a 429", async () => {
    const res = await preflight("http://localhost:3000");
    expect(res.headers.get("access-control-expose-headers")?.toLowerCase()).toContain("retry-after");
  });

  it("answers a preflight without tripping the housekeeping sweep", async () => {
    // The CORS middleware answers a preflight and never calls the rest of the chain, so the
    // sweep must not run with no database behind it.
    const errors: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args);
    });
    const res = await preflight("http://localhost:3000");
    expect(res.status).toBe(204);
    expect(errors).toEqual([]);
    spy.mockRestore();
  });
});

describe("security headers", () => {
  it("sets the hardening headers on an API response", async () => {
    const res = await get("/api/categories");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  });

  it("marks an authenticated response as no-store", async () => {
    const res = await get("/api/profile", { authorization: "Bearer ok:new" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("leaves the public category list cacheable", async () => {
    const res = await get("/api/categories");
    expect(res.headers.get("cache-control")).toContain("public");
  });
});

describe("signed-in user with no profile", () => {
  const auth = { authorization: "Bearer ok:new" };
  it("GET /api/dashboard is 409 no profile", async () => {
    const res = await get("/api/dashboard", auth);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "no profile" });
  });
  it("GET /api/profile is { profile: null }", async () => {
    const res = await get("/api/profile", auth);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profile: null });
  });
});

describe("input guards", () => {
  const authed = { authorization: "Bearer ok:user-a" };

  it("400 for a malformed ?today= (never reaches the ledger)", async () => {
    await createUserForAuthAccount(db, "user-a", { name: "A", language: "en", salary: 100000, payDay: 1 });
    for (const path of ["/api/dashboard", "/api/ledger", "/api/insights"]) {
      expect((await get(`${path}?today=garbage`, authed)).status).toBe(400);
      expect((await get(`${path}?today=2026-02-30`, authed)).status).toBe(400);
    }
  });

  it("413 for a body above the upload cap", async () => {
    const res = await app.request("/api/settings", {
      method: "POST",
      headers: { ...authed, "content-type": "application/json", "content-length": String(11 * 1024 * 1024) },
      body: "{}",
    });
    expect(res.status).toBe(413);
  });
});

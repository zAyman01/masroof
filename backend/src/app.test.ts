import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { getDb, migrate, type Db } from "./db/client";
import { AuthUnavailableError, type VerifyToken } from "./auth/verify";

const fake: VerifyToken = async (t) => {
  if (!t.startsWith("ok:")) throw new Error("bad token");
  return { authId: t.slice(3) };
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

describe("cors", () => {
  const preflight = (origin: string) =>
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

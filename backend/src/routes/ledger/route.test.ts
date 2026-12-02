import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, insertTxns } from "@/db/repo";
import type { AppEnv } from "@/auth/middleware";
import { Hono } from "hono";
import { ledgerRoute } from "./route";

let db: Db;
let userId: number;
let groceriesId: number;

function makeApp(uid: number | null = userId) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("authId", "auth-a");
    c.set("userId", uid);
    await next();
  });
  app.route("/api/ledger", ledgerRoute);
  return app;
}

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  groceriesId = (await getCategories(db)).find((c) => c.key === "groceries")!.id;
  await insertTxns(db, userId, "hist-1", [
    { date: "2024-03-10", amount: 15_000, type: "expense", categoryId: groceriesId, merchantNorm: "Metro", note: "old", source: "text" },
    { date: "2025-11-05", amount: 20_000, type: "expense", categoryId: groceriesId, merchantNorm: "Carrefour", note: "last yr", source: "text" },
    { date: "2025-11-18", amount: 30_000, type: "expense", categoryId: groceriesId, merchantNorm: "Breadfast", note: "last yr 2", source: "text" },
    { date: "2026-12-01", amount: 12_000, type: "expense", categoryId: groceriesId, merchantNorm: "Seoudi", note: "recent", source: "text" },
  ]);
});

describe("GET /api/ledger", () => {
  it("returns all historical records across years and ensures current cycle salary", async () => {
    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { date: string; note: string; type: string }[] };
    const dates = body.rows.map((r) => r.date);
    expect(dates).toContain("2024-03-10");
    expect(dates).toContain("2025-11-05");
    expect(dates).toContain("2026-12-01");
    expect(body.rows.some((r) => r.type === "income")).toBe(true);
  });

  it("filters by year when ?year=YYYY is supplied", async () => {
    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02&year=2025");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { date: string }[] };
    expect(body.rows).toHaveLength(2);
    expect(body.rows.every((r) => r.date.startsWith("2025-"))).toBe(true);
  });

  it("filters by year and month when ?year=YYYY&month=MM are supplied", async () => {
    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02&year=2024&month=03");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { date: string; note: string }[] };
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0].note).toBe("old");
  });

  it.each([
    "/api/ledger?today=2026-12-02&year=26",
    "/api/ledger?today=2026-12-02&month=03",
    "/api/ledger?today=2026-12-02&year=2026&month=13",
    "/api/ledger?today=2026-12-02&year=2026&month=00",
  ])("rejects malformed %s with 400", async (url) => {
    const app = makeApp();
    expect((await app.request(url)).status).toBe(400);
  });
});

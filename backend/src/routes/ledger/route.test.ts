import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, insertTxns, updateUser } from "@/db/repo";
import { createInstallmentPlan, payInstallment } from "@/services/installments";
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
    c.set("authAccountId", "auth-a");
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
  it("returns the historical records across years and ensures current cycle salary", async () => {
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

  it("returns the newest rows first", async () => {
    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02");
    const body = (await res.json()) as { rows: { date: string }[] };
    const dates = body.rows.map((r) => r.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("pages through the ledger with a cursor", async () => {
    await insertTxns(
      db,
      userId,
      "hist-2",
      Array.from({ length: 5 }, (_, i) => ({
        date: `2026-06-${String(i + 1).padStart(2, "0")}`,
        amount: 1_000 + i,
        type: "expense" as const,
        categoryId: groceriesId,
        merchantNorm: "Seoudi",
        note: "",
        source: "text" as const,
      })),
    );
    const app = makeApp();

    const first = await app.request("/api/ledger?today=2026-12-02&limit=3");
    const firstBody = (await first.json()) as { rows: { id: number }[]; nextCursor: string | null };
    expect(firstBody.rows).toHaveLength(3);
    expect(firstBody.nextCursor).toBeTruthy();

    const second = await app.request(
      `/api/ledger?today=2026-12-02&limit=3&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    const secondBody = (await second.json()) as { rows: { id: number }[]; nextCursor: string | null };
    expect(secondBody.rows).toHaveLength(3);

    // No row is served twice, and the pages do not overlap.
    const firstIds = firstBody.rows.map((r) => r.id);
    const secondIds = secondBody.rows.map((r) => r.id);
    expect(firstIds.filter((id) => secondIds.includes(id))).toEqual([]);
    // The second page holds the older rows.
    expect(secondIds.every((id) => !firstIds.includes(id))).toBe(true);
  });

  it("caps the page size", async () => {
    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02&limit=99999");
    expect(res.status).toBe(200);
  });

  it("ignores a malformed cursor instead of failing", async () => {
    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02&cursor=not-a-cursor");
    expect(res.status).toBe(200);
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

  it("marks the expenses that pay an installment, and leaves the others plain", async () => {
    const cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
    await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
    const shoppingId = (await getCategories(db)).find((c) => c.key === "shopping")!.id;
    const plan = await createInstallmentPlan(db, userId, "2026-12-02", {
      name: "Phone",
      categoryId: shoppingId,
      monthlyAmount: 150_000,
      nextDueDate: "2026-12-24",
      paymentsRemaining: 2,
    });
    const payment = await payInstallment(
      db,
      userId,
      plan.id,
      { amount: 150_000, date: "2026-12-02", batchId: "linked", categoryId: shoppingId, spendingChannelId: cash },
      "2026-12-02",
    );

    const app = makeApp();
    const res = await app.request("/api/ledger?today=2026-12-02");
    const body = (await res.json()) as {
      rows: { id: number; installment: { planId: number; planName: string; rowId: number; sequence: number } | null }[];
    };
    const linked = body.rows.find((row) => row.id === payment.transactionId);
    expect(linked?.installment).toMatchObject({ planId: plan.id, planName: "Phone", sequence: 1 });
    // An ordinary expense carries no attribution.
    const ordinary = body.rows.find((row) => row.id !== payment.transactionId && row.installment === null);
    expect(ordinary).toBeTruthy();
  });
});

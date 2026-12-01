import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, getFeedback, getFindingStates, listTargets } from "@/db/repo";
import { generateKarim, loadLedger } from "@/db/seed-data";
import { getFindings } from "@/services/coach";
import { handleFindings, type FindingsDeps } from "./handler";

const TODAY = "2026-11-29";
let db: Db;
let userId: number | null;
const deps = (): FindingsDeps => ({ getDb: () => db, today: () => TODAY });

function post(body: unknown): Request {
  return new Request("http://localhost/api/findings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
const call = (body: unknown) => handleFindings(post(body), userId, deps());
const keyOf = async (type: string) => (await getFindings(db, userId!, TODAY)).findings.find((f) => f.type === type)!.key;
const typesOf = (body: { findings: { type: string }[] }) => body.findings.map((f) => f.type);

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await loadLedger(db, generateKarim(TODAY));
});

describe("POST /api/findings", async () => {
  it("dismiss returns the updated payload without the finding", async () => {
    const key = await keyOf("FixedDrift");
    const res = await call({ key, action: "dismiss" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typesOf(body)).not.toContain("FixedDrift");
    expect(body.findings).toHaveLength(6);
    expect(body.targets).toEqual([]);
    expect((await getFindingStates(db, userId!))[0]).toMatchObject({ findingKey: key, status: "dismissed" });
  });

  it("snooze works", async () => {
    const key = await keyOf("BurnRate");
    expect((await call({ key, action: "snooze" })).status).toBe(200);
    expect((await getFindingStates(db, userId!))[0]).toMatchObject({ status: "snoozed", untilCycle: "2026-12-18" });
  });

  it("not_helpful increments feedback for the finding's type and keeps it visible", async () => {
    const key = await keyOf("PriceIncrease");
    const body = await (await call({ key, action: "not_helpful" })).json();
    expect(await getFeedback(db, userId!)).toEqual({ PriceIncrease: 1 });
    expect(typesOf(body)).toContain("PriceIncrease");
  });

  it("accept converts EGP to piasters and writes target + accepted state", async () => {
    const key = await keyOf("CategoryTrend");
    const categoryId = (await getCategories(db)).find((c) => c.key === "eating_out")!.id;
    const res = await call({ key, action: "accept", target: { kind: "category_cap", categoryId, amount: "1,250.50" } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(await listTargets(db, userId!)).toMatchObject([{ findingKey: key, kind: "category_cap", categoryId, amount: 125_050 }]);
    expect(await getFindingStates(db, userId!)).toEqual([{ findingKey: key, status: "accepted", untilCycle: null }]);
    expect(body.targets).toHaveLength(1);
    expect(body.targets[0].progress).toMatchObject({ limit: 125_050, basis: "cycle" });
    expect(typesOf(body)).not.toContain("CategoryTrend");
  });

  it("accept validates the target", async () => {
    const key = await keyOf("CategoryTrend");
    const cases = [
      { key, action: "accept" },
      { key, action: "accept", target: { kind: "category_cap", amount: 100 } },
      { key, action: "accept", target: { kind: "category_cap", categoryId: 1 } },
      { key, action: "accept", target: { kind: "weekly_allowance" } },
      { key, action: "accept", target: { kind: "weekly_allowance", amount: 0 } },
      { key, action: "accept", target: { kind: "weekly_allowance", amount: -5 } },
      { key, action: "accept", target: { kind: "weekly_allowance", amount: "abc" } },
      { key, action: "accept", target: { kind: "weekly_allowance", amount: 1.234 } },
      { key, action: "accept", target: { kind: "nope", amount: 5 } },
    ];
    for (const c of cases) expect((await call(c)).status, JSON.stringify(c)).toBe(400);
    expect(await listTargets(db, userId!)).toEqual([]);
    expect(await getFindingStates(db, userId!)).toEqual([]);
  });

  it("accept rejects a missing or income category", async () => {
    const key = await keyOf("CategoryTrend");
    const salaryId = (await getCategories(db)).find((c) => c.key === "salary")!.id;
    expect((await call({ key, action: "accept", target: { kind: "category_cap", categoryId: 9999, amount: 5 } })).status).toBe(400);
    expect((await call({ key, action: "accept", target: { kind: "category_cap", categoryId: salaryId, amount: 5 } })).status).toBe(400);
    expect(await getFindingStates(db, userId!)).toEqual([]);
  });

  it("bill_review needs no amount", async () => {
    const key = await keyOf("FixedDrift");
    expect((await call({ key, action: "accept", target: { kind: "bill_review" } })).status).toBe(200);
    expect(await listTargets(db, userId!)).toMatchObject([{ kind: "bill_review", categoryId: null, amount: null }]);
  });

  it("404 for a key that is not a currently shown finding, including one already acted on", async () => {
    expect((await call({ key: "FixedDrift:electricity:1999-01-01", action: "dismiss" })).status).toBe(404);
    const key = await keyOf("FixedDrift");
    expect((await call({ key, action: "dismiss" })).status).toBe(200);
    expect((await call({ key, action: "dismiss" })).status).toBe(404);
  });

  it("a second accept of the same finding is a 404 and writes nothing more", async () => {
    const key = await keyOf("FixedDrift");
    await call({ key, action: "accept", target: { kind: "bill_review" } });
    expect((await call({ key, action: "accept", target: { kind: "bill_review" } })).status).toBe(404);
    expect(await listTargets(db, userId!)).toHaveLength(1);
  });

  it("400 for bad JSON, unknown action, empty or oversized key", async () => {
    const bad = new Request("http://localhost/api/findings", { method: "POST", body: "{nope" });
    expect((await handleFindings(bad, userId, deps())).status).toBe(400);
    expect((await call({ key: "x", action: "delete" })).status).toBe(400);
    expect((await call({ key: "", action: "dismiss" })).status).toBe(400);
    expect((await call({ key: "k".repeat(201), action: "dismiss" })).status).toBe(400);
    expect((await call({ action: "dismiss" })).status).toBe(400);
  });

  it("409 when there is no profile", async () => {
    userId = null;
    expect((await call({ key: "FixedDrift:electricity:2026-10-18", action: "dismiss" })).status).toBe(409);
  });

  it("brand-new user: nothing to act on, 404", async () => {
    db = await getDb(":memory:");
    await migrate(db);
    userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
    expect((await call({ key: "FixedDrift:electricity:2026-10-18", action: "dismiss" })).status).toBe(404);
  });
});

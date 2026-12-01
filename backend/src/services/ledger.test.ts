import { describe, expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { createUser, insertTxns, listTxns, softDeleteTxn } from "../db/repo";
import { generateKarim, loadLedger } from "../db/seed-data";
import { cycleFor } from "@masroof/domain/cycle";
import { affordCheck, goalPlan, safeToSpend } from "@masroof/domain/formulas";
import { getCategories, seedCategories } from "../db/categories";
import { buildSnapshot } from "./ledger";

const TODAY = "2026-11-29";

async function karim() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await loadLedger(db, generateKarim(TODAY));
  return { db, userId };
}

describe("buildSnapshot", () => {
  it("loads 6 past cycles, current cycle, categories, fixed items, goals", async () => {
    const { db, userId } = await karim();
    const s = await buildSnapshot(db, userId, TODAY);
    expect(s.today).toBe(TODAY);
    expect(s.salary).toBe(1_800_000);
    expect(s.past).toHaveLength(6);
    expect(s.past[0].cycle.end < s.current.cycle.start).toBe(true);
    expect(s.past[0].cycle.start > s.past[1].cycle.start).toBe(true); // most recent first
    expect(Object.keys(s.categories)).toHaveLength(16);
    expect(s.fixedItems.length).toBeGreaterThan(0);
    expect(s.goals).toHaveLength(1);
    for (const c of [s.current, ...s.past]) {
      for (const t of c.txns) expect(t.date >= c.cycle.start && t.date <= c.cycle.end).toBe(true);
    }
  });

  it("salary appears exactly once in the current cycle, and repeat calls do not duplicate it", async () => {
    const { db, userId } = await karim();
    await buildSnapshot(db, userId, TODAY);
    const s = await buildSnapshot(db, userId, TODAY);
    const salary = s.current.txns.filter((t) => t.source === "salary");
    expect(salary).toHaveLength(1);
    expect(s.current.txns.filter((t) => t.type === "income")).toHaveLength(1);
  });

  it("ensures salary for a brand-new user in a new cycle", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    await seedCategories(db);
    const userId = await createUser(db, { name: "New", language: "en", salary: 1_000_000, payDay: 1 });
    const s = await buildSnapshot(db, userId, "2026-11-10");
    expect(s.past).toHaveLength(0);
    expect(s.current.txns).toHaveLength(1);
    expect(safeToSpend(s).income).toBe(1_000_000);
    expect(goalPlan(s, 2_000_000, 0, "2027-04-29").feasible).toBe("unknown");
  });

  it("past stops at the oldest cycle with data; meanSurplus uses only real cycles", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    await seedCategories(db);
    const userId = await createUser(db, { name: "Partial", language: "en", salary: 1_000_000, payDay: 1 });
    const cats = await getCategories(db);
    const id = (key: string) => cats.find((c) => c.key === key)!.id;
    const row = (type: "income" | "expense", key: string, amount: number) => ({
      date: "2026-10-03", amount, type, categoryId: id(key), merchantNorm: key, note: "", source: "seed" as const,
    });
    await insertTxns(db, userId, "seed:2026-10-03", [row("income", "salary", 1_000_000), row("expense", "groceries", 300_000)]);
    const s = await buildSnapshot(db, userId, "2026-11-10");
    expect(s.past).toHaveLength(1);
    expect(goalPlan(s, 2_000_000, 0, "2027-04-29").meanSurplus).toBe(700_000);
  });

  it("an empty cycle between real ones stays", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    await seedCategories(db);
    const userId = await createUser(db, { name: "Gap", language: "en", salary: 1_000_000, payDay: 1 });
    const salary = (await getCategories(db)).find((c) => c.key === "salary")!.id;
    await insertTxns(db, userId, "seed:2026-08-03", [
      { date: "2026-08-03", amount: 1_000_000, type: "income", categoryId: salary, merchantNorm: "salary", note: "", source: "seed" },
    ]);
    // today 2026-11-10: completed = Oct (empty), Sep (empty), Aug (data), Jul..May (empty, dropped)
    expect((await buildSnapshot(db, userId, "2026-11-10")).past).toHaveLength(3);
  });

  it("excludes soft-deleted txns from the snapshot", async () => {
    const { db, userId } = await karim();
    const c = cycleFor(TODAY, 18);
    const before = await buildSnapshot(db, userId, TODAY);
    const victim = before.current.txns.find((t) => t.type === "expense")!;
    await softDeleteTxn(db, userId, victim.id);
    const after = await buildSnapshot(db, userId, TODAY);
    expect(after.current.txns.some((t) => t.id === victim.id)).toBe(false);
    expect(after.current.txns).toHaveLength((await listTxns(db, userId, c.start, c.end)).length);
  });

  it("Karim safeToSpend is internally consistent", async () => {
    const { db, userId } = await karim();
    const s = await buildSnapshot(db, userId, TODAY);
    const r = safeToSpend(s);
    expect(r.income).toBe(s.salary);
    expect(r.available).toBe(r.income - r.fixed - r.goal - r.variable);
    expect(r.reason).toBe(r.available < 0 ? "overspent" : "ok");
    expect(r.safePerDay).toBeGreaterThanOrEqual(0);
    expect(r.daysRemaining).toBeGreaterThan(0);
    expect(r.evidenceIds).toEqual(s.current.txns.map((t) => t.id));
    // fixed counts at least the expected fixed items
    const expectedFixed = s.fixedItems.reduce((a, f) => a + f.expected, 0);
    expect(r.fixed).toBeGreaterThanOrEqual(expectedFixed);
  });

  it("afford and goal plan run on Karim", async () => {
    const { db, userId } = await karim();
    const s = await buildSnapshot(db, userId, TODAY);
    const a = affordCheck(s, 500_000);
    expect(a.availableAfter).toBe(safeToSpend(s).available - 500_000);
    const g = goalPlan(s, 2_000_000, 200_000, "2027-04-29");
    expect(g.meanSurplus).not.toBeNull();
    expect(typeof g.feasible).toBe("boolean");
  });
});

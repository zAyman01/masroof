import { describe, expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { createUser, listTxns, softDeleteTxn } from "../db/repo";
import { generateKarim, loadLedger } from "../db/seed-data";
import { cycleFor } from "../domain/cycle";
import { affordCheck, goalPlan, safeToSpend } from "../domain/formulas";
import { seedCategories } from "../db/categories";
import { buildSnapshot } from "./ledger";

const TODAY = "2026-11-29";

function karim() {
  const db = getDb(":memory:");
  migrate(db);
  const userId = loadLedger(db, generateKarim(TODAY));
  return { db, userId };
}

describe("buildSnapshot", () => {
  it("loads 6 past cycles, current cycle, categories, fixed items, goals", () => {
    const { db, userId } = karim();
    const s = buildSnapshot(db, userId, TODAY);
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

  it("salary appears exactly once in the current cycle, and repeat calls do not duplicate it", () => {
    const { db, userId } = karim();
    buildSnapshot(db, userId, TODAY);
    const s = buildSnapshot(db, userId, TODAY);
    const salary = s.current.txns.filter((t) => t.source === "salary");
    expect(salary).toHaveLength(1);
    expect(s.current.txns.filter((t) => t.type === "income")).toHaveLength(1);
  });

  it("ensures salary for a brand-new user in a new cycle", () => {
    const db = getDb(":memory:");
    migrate(db);
    seedCategories(db);
    const userId = createUser(db, { name: "New", language: "en", salary: 1_000_000, payDay: 1 });
    const s = buildSnapshot(db, userId, "2026-11-10");
    expect(s.past).toHaveLength(6);
    expect(s.past.every((c) => c.txns.length === 0)).toBe(true);
    expect(s.current.txns).toHaveLength(1);
    expect(safeToSpend(s).income).toBe(1_000_000);
  });

  it("excludes soft-deleted txns from the snapshot", () => {
    const { db, userId } = karim();
    const c = cycleFor(TODAY, 18);
    const before = buildSnapshot(db, userId, TODAY);
    const victim = before.current.txns.find((t) => t.type === "expense")!;
    softDeleteTxn(db, userId, victim.id);
    const after = buildSnapshot(db, userId, TODAY);
    expect(after.current.txns.some((t) => t.id === victim.id)).toBe(false);
    expect(after.current.txns).toHaveLength(listTxns(db, userId, c.start, c.end).length);
  });

  it("Karim safeToSpend is internally consistent", () => {
    const { db, userId } = karim();
    const s = buildSnapshot(db, userId, TODAY);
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

  it("afford and goal plan run on Karim", () => {
    const { db, userId } = karim();
    const s = buildSnapshot(db, userId, TODAY);
    const a = affordCheck(s, 500_000);
    expect(a.availableAfter).toBe(safeToSpend(s).available - 500_000);
    const g = goalPlan(s, 2_000_000, 200_000, "2027-04-29");
    expect(g.meanSurplus).not.toBeNull();
    expect(typeof g.feasible).toBe("boolean");
  });
});

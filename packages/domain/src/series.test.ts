import { describe, expect, it } from "vitest";
import { cycleFor } from "./cycle";
import type { DebtsState } from "./debts";
import { safeToSpend } from "./formulas";
import { cycleHistory, dailySeries, runOutDay } from "./series";
import type { CycleData, LedgerSnapshot } from "./snapshot";
import type { Category, Txn } from "./types";

const CATS: Category[] = [
  { id: 1, key: "salary", nameAr: "", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
  { id: 2, key: "rent", nameAr: "", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  { id: 3, key: "groceries", nameAr: "", nameEn: "Groceries", kind: "expense", nature: "variable", essential: true },
];
const CAT: Record<number, Category> = Object.fromEntries(CATS.map((c) => [c.id, c]));

let nextId = 1;
function txn(categoryId: number, amount: number, date: string): Txn {
  const c = CAT[categoryId];
  return {
    id: nextId++,
    date,
    amount,
    type: c.kind,
    categoryId,
    merchantNorm: c.key,
    note: "",
    nature: c.nature,
    essential: c.essential,
    source: "seed",
  };
}

/** payDay 1: cycle 2026-11-01..2026-11-30 (30 days). */
function snap(today: string, current: Txn[], past: CycleData[] = [], debts?: DebtsState): LedgerSnapshot {
  return {
    today,
    salary: 2_000_000,
    current: { cycle: cycleFor(today, 1), txns: current },
    past,
    categories: CAT,
    fixedItems: [],
    debts,
    goals: [],
  };
}

const salaryAndRent = (d: string) => [txn(1, 2_000_000, d), txn(2, 800_000, d)];

describe("dailySeries", () => {
  const today = "2026-11-21"; // 21 days elapsed
  const calm = snap(today, [
    ...salaryAndRent("2026-11-01"),
    txn(3, 300_000, "2026-11-01"),
    txn(3, 100_000, "2026-11-10"),
    txn(3, 100_000, "2026-11-21"),
  ]);

  it("has one cumulative, non-decreasing point per elapsed day", () => {
    const d = dailySeries(calm);
    expect(d.lengthDays).toBe(30);
    expect(d.points).toHaveLength(21);
    expect(d.points[0]).toMatchObject({ day: 1, date: "2026-11-01", income: 2_000_000 });
    for (let i = 1; i < d.points.length; i++) {
      expect(d.points[i].spendTotal).toBeGreaterThanOrEqual(d.points[i - 1].spendTotal);
      expect(d.points[i].spendVariable).toBeGreaterThanOrEqual(d.points[i - 1].spendVariable);
    }
  });

  it("ends on the safe-to-spend variable total", () => {
    const last = dailySeries(calm).points.at(-1)!;
    expect(last.spendVariable).toBe(safeToSpend(calm).variable);
    expect(last.spendTotal).toBe(1_300_000);
  });

  it("has no run-out day when the money lasts the cycle", () => {
    expect(dailySeries(calm).projectedRunOutDay).toBeNull();
  });

  it("projects the run-out day when the pace outruns the money", () => {
    const fast = snap(today, [...salaryAndRent("2026-11-01"), txn(3, 1_100_000, "2026-11-05")]);
    expect(runOutDay(fast)).toBe(22);
    expect(dailySeries(fast).projectedRunOutDay).toBe(22);
  });

  it("has no run-out day on the cycle's last day", () => {
    const last = snap("2026-11-30", [...salaryAndRent("2026-11-01"), txn(3, 1_900_000, "2026-11-05")]);
    expect(dailySeries(last).points).toHaveLength(30);
    expect(dailySeries(last).projectedRunOutDay).toBeNull();
  });

  it("returns zero points for an empty ledger, with no NaN", () => {
    const d = dailySeries(snap(today, []));
    expect(d.points).toHaveLength(21);
    expect(d.points.every((p) => p.income === 0 && p.spendTotal === 0 && p.spendVariable === 0)).toBe(true);
    expect(d.projectedRunOutDay).toBeNull();
  });
});

describe("cycleHistory", () => {
  const oct = cycleFor("2026-10-15", 1);
  const sep = cycleFor("2026-09-15", 1);
  const s = snap(
    "2026-11-21",
    [...salaryAndRent("2026-11-01"), txn(3, 400_000, "2026-11-04")],
    [
      { cycle: oct, txns: [...salaryAndRent("2026-10-01"), txn(3, 500_000, "2026-10-05")] },
      { cycle: sep, txns: [...salaryAndRent("2026-09-01"), txn(3, 600_000, "2026-09-05")] },
    ],
  );

  it("lists completed cycles oldest first, then the current one", () => {
    const h = cycleHistory(s);
    expect(h.map((p) => p.start)).toEqual([sep.start, oct.start, "2026-11-01"]);
    expect(h.map((p) => p.current)).toEqual([false, false, true]);
  });

  it("computes net as income - fixed - variable", () => {
    for (const p of cycleHistory(s)) expect(p.net).toBe(p.income - p.fixed - p.variable);
    expect(cycleHistory(s)[0]).toMatchObject({ income: 2_000_000, fixed: 800_000, variable: 600_000, net: 600_000 });
  });

  it("returns only the current cycle for a user with no history", () => {
    const h = cycleHistory(snap("2026-11-21", []));
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ current: true, income: 0, fixed: 0, variable: 0, net: 0 });
  });
});

describe("a debt in the cycle history", () => {
  const today = "2026-11-21";
  const oct = cycleFor("2026-10-15", 1);

  /** A debt of EGP 8,000 with one repayment of EGP 1,200 made on `date`. */
  const debts = (date: string, transactionId: number): DebtsState => ({
    debts: [{ id: 1, originalAmount: 800_000 }],
    // The link id is the repayment's own order; no schedule uses it in this test.
    repayments: [{ debtId: 1, linkId: 1, transactionId, amount: 120_000, date }],
  });

  it("counts a repayment once in a fixed-nature category", () => {
    // The rent is fixed-nature: the repayment is neither in the fixed envelope nor in the
    // variable sum, it is counted through the debt.
    const repayment = { ...txn(2, 120_000, "2026-11-10"), id: 50 };
    const s = snap(today, [...salaryAndRent("2026-11-01"), repayment], [], debts("2026-11-10", 50));

    const point = cycleHistory(s)[0]!;
    expect(point.fixed).toBe(800_000);
    expect(point.variable).toBe(0);
    expect(point.debt).toBe(120_000);
    expect(point.net).toBe(2_000_000 - 800_000 - 0 - 0 - 120_000);
  });

  it("counts a repayment once in a variable category", () => {
    const repayment = { ...txn(3, 120_000, "2026-11-10"), id: 51 };
    const s = snap(today, [...salaryAndRent("2026-11-01"), txn(3, 300_000, "2026-11-05"), repayment], [], debts("2026-11-10", 51));

    const point = cycleHistory(s)[0]!;
    expect(point.variable).toBe(300_000);
    expect(point.debt).toBe(120_000);
    expect(point.net).toBe(2_000_000 - 800_000 - 300_000 - 0 - 120_000);
  });

  it("counts the repayment in the closed cycle it was made in", () => {
    const repayment = { ...txn(3, 120_000, "2026-10-05"), id: 52 };
    const s = snap(
      today,
      salaryAndRent("2026-11-01"),
      [{ cycle: oct, txns: [...salaryAndRent("2026-10-01"), repayment] }],
      debts("2026-10-05", 52),
    );

    const history = cycleHistory(s);
    const closed = history[0]!;
    const current = history[history.length - 1]!;
    expect(closed.debt).toBe(120_000);
    expect(closed.net).toBe(2_000_000 - 800_000 - 0 - 0 - 120_000);
    expect(current.debt).toBe(0);
    expect(current.net).toBe(2_000_000 - 800_000);
  });

  it("shortens the runway with the money the repayments took", () => {
    const withoutDebt = snap(today, [...salaryAndRent("2026-11-01"), txn(3, 1_100_000, "2026-11-05")]);
    const repayment = { ...txn(3, 120_000, "2026-11-10"), id: 53 };
    const withDebt = snap(
      today,
      [...salaryAndRent("2026-11-01"), txn(3, 1_100_000, "2026-11-05"), repayment],
      [],
      debts("2026-11-10", 53),
    );

    expect(runOutDay(withoutDebt)).toBe(22);
    // The repayment is money that is gone: the runway is shorter than it looks.
    expect(runOutDay(withDebt)).toBeLessThan(runOutDay(withoutDebt)!);
    expect(safeToSpend(withDebt).available).toBe(safeToSpend(withoutDebt).available - 120_000);
  });
});

import { describe, expect, it } from "vitest";
import { cycleFor } from "./cycle";
import { affordCheck, fixedTotal, goalPlan, safeToSpend } from "./formulas";
import type { CycleData, LedgerSnapshot } from "./snapshot";
import type { Category, Nature, Txn } from "./types";

const CATS: Category[] = [
  { id: 1, key: "salary", nameAr: "", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
  { id: 2, key: "rent", nameAr: "", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  { id: 3, key: "electricity", nameAr: "", nameEn: "Electricity", kind: "expense", nature: "fixed", essential: true },
  { id: 4, key: "groceries", nameAr: "", nameEn: "Groceries", kind: "expense", nature: "variable", essential: true },
  { id: 5, key: "eating_out", nameAr: "", nameEn: "Eating out", kind: "expense", nature: "variable", essential: false },
  { id: 6, key: "shopping", nameAr: "", nameEn: "Shopping", kind: "expense", nature: "variable", essential: false },
  { id: 7, key: "coffee", nameAr: "", nameEn: "Coffee", kind: "expense", nature: "variable", essential: false },
];
const CAT: Record<number, Category> = Object.fromEntries(CATS.map((c) => [c.id, c]));
const SALARY = 1;
const RENT = 2;
const ELEC = 3;
const GROC = 4;
const OUT = 5;
const SHOP = 6;
const COFFEE = 7;

let nextId = 1;
function txn(categoryId: number, amount: number, date: string, nature?: Nature): Txn {
  const c = CAT[categoryId];
  return {
    id: nextId++,
    date,
    amount,
    type: c.kind,
    categoryId,
    merchantNorm: c.key,
    note: "",
    nature: nature ?? c.nature,
    essential: c.essential,
    source: "seed",
  };
}

function snap(over: {
  today?: string;
  current?: Txn[];
  past?: CycleData[];
  fixedItems?: LedgerSnapshot["fixedItems"];
  goal?: number;
}): LedgerSnapshot {
  const today = over.today ?? "2026-11-21"; // payDay 1 -> cycle 11-01..11-30, 10 days remaining
  return {
    today,
    salary: 2_000_000,
    current: { cycle: cycleFor(today, 1), txns: over.current ?? [] },
    past: over.past ?? [],
    categories: CAT,
    fixedItems: over.fixedItems ?? [],
    goals: over.goal
      ? [{ id: 1, name: "Fund", target: 5_000_000, saved: 0, deadline: null, monthlyContribution: over.goal }]
      : [],
  };
}

/** Base case: income 2,000,000, fixed expected 800,000, goal 200,000, variable 400,000. */
function base(over: { variable?: number; goal?: number } = {}): LedgerSnapshot {
  return snap({
    current: [txn(SALARY, 2_000_000, "2026-11-01"), txn(GROC, over.variable ?? 400_000, "2026-11-05")],
    fixedItems: [{ categoryId: RENT, expected: 800_000 }],
    goal: over.goal ?? 200_000,
  });
}

/** Completed cycle (payDay 1) starting on the 1st of the month containing `date`. */
function pastCycle(date: string, income: number, spend: [number, number][]): CycleData {
  const c = cycleFor(date, 1);
  return {
    cycle: c,
    txns: [...(income > 0 ? [txn(SALARY, income, c.start)] : []), ...spend.map(([cat, amt]) => txn(cat, amt, c.start))],
  };
}

describe("safeToSpend", () => {
  it("normal day", () => {
    expect(safeToSpend(base())).toMatchObject({
      income: 2_000_000,
      fixed: 800_000,
      goal: 200_000,
      variable: 400_000,
      available: 600_000,
      daysRemaining: 10,
      safePerDay: 60_000,
      reason: "ok",
    });
  });

  it("fixed is max of expected and actual per category", () => {
    const s = snap({
      current: [txn(SALARY, 2_000_000, "2026-11-01"), txn(ELEC, 65_000, "2026-11-10")],
      fixedItems: [
        { categoryId: ELEC, expected: 50_000 },
        { categoryId: RENT, expected: 750_000 },
      ],
    });
    expect(safeToSpend(s).fixed).toBe(65_000 + 750_000);
  });

  it("expected wins when actual is lower; actual-only categories still count", () => {
    const s = snap({
      current: [txn(ELEC, 30_000, "2026-11-10"), txn(RENT, 10_000, "2026-11-02")],
      fixedItems: [{ categoryId: ELEC, expected: 50_000 }],
    });
    expect(safeToSpend(s).fixed).toBe(50_000 + 10_000);
  });

  it("salary (income, fixed nature) is not counted as fixed spend", () => {
    const r = safeToSpend(snap({ current: [txn(SALARY, 2_000_000, "2026-11-01")] }));
    expect(r.fixed).toBe(0);
    expect(r.variable).toBe(0);
    expect(r.income).toBe(2_000_000);
  });

  it("nature override moves a txn between fixed and variable", () => {
    const s = snap({
      current: [
        txn(SHOP, 90_000, "2026-11-03", "fixed"),
        txn(RENT, 40_000, "2026-11-04", "variable"),
        txn(GROC, 10_000, "2026-11-04"),
      ],
      fixedItems: [{ categoryId: RENT, expected: 100_000 }],
    });
    const r = safeToSpend(s);
    expect(r.fixed).toBe(90_000 + 100_000); // shopping fixed actual 90k; rent max(100k expected, 40k paid)
    expect(r.variable).toBe(10_000); // the rent payment sits inside its reserve
  });

  it("a fixed item in a variable category reserves, and its payment is not counted twice", () => {
    const s = snap({
      current: [txn(GROC, 300_000, "2026-11-05")],
      fixedItems: [{ categoryId: GROC, expected: 500_000 }],
    });
    const r = safeToSpend(s);
    expect(r.fixed).toBe(500_000); // the reserve wins over the 300k paid
    expect(r.variable).toBe(0); // 300k is inside the reserve
  });

  it("a fixed item in a variable category tracks payments above the reserve", () => {
    const s = snap({
      current: [txn(GROC, 700_000, "2026-11-05")],
      fixedItems: [{ categoryId: GROC, expected: 500_000 }],
    });
    const r = safeToSpend(s);
    expect(r.fixed).toBe(700_000);
    expect(r.variable).toBe(0);
  });

  it("a cost moved into a plan stops reserving from the cycle it was moved in", () => {
    const current = cycleFor("2026-11-21", 1);
    const past = cycleFor("2026-10-21", 1);
    const s = snap({
      current: [txn(SALARY, 2_000_000, "2026-11-01"), txn(GROC, 300_000, "2026-11-05")],
      past: [{ cycle: past, txns: [txn(GROC, 300_000, "2026-10-05")] }],
      fixedItems: [
        { id: 1, categoryId: GROC, expected: 500_000, retiredFrom: current.start },
        { id: 2, categoryId: RENT, expected: 750_000, retiredFrom: null },
      ],
    });
    // The moved cost reserves nothing in the current cycle...
    expect(fixedTotal(s, s.current.txns, s.current.cycle)).toBe(750_000);
    // ...but the cycle that closed before the move still reports the reserve it had.
    expect(fixedTotal(s, s.past[0]!.txns, s.past[0]!.cycle)).toBe(1_250_000);
    // The spending of the moved cost's category shows on its own now.
    const r = safeToSpend(s);
    expect(r.fixed).toBe(750_000);
    expect(r.variable).toBe(300_000);
  });

  it("overspent", () => {
    const r = safeToSpend(base({ variable: 1_200_000 }));
    expect(r.available).toBe(-200_000);
    expect(r.safePerDay).toBe(0);
    expect(r.reason).toBe("overspent");
  });

  it("evidenceIds are the current-cycle txn ids", () => {
    const s = base();
    expect(safeToSpend(s).evidenceIds).toEqual(s.current.txns.map((t) => t.id));
  });

  it("rounds safePerDay half up", () => {
    expect(safeToSpend(base({ variable: 399_995 })).safePerDay).toBe(60_001); // 600005 / 10
  });

  it("no history: still returns numbers", () => {
    const r = safeToSpend(snap({ past: [], current: [txn(SALARY, 2_000_000, "2026-11-01")] }));
    expect(r.available).toBe(2_000_000);
    expect(r.safePerDay).toBe(200_000);
    expect(r.reason).toBe("ok");
  });
});

describe("affordCheck", () => {
  it("fits", () => {
    expect(affordCheck(base(), 300_000)).toEqual({
      availableAfter: 300_000,
      newSafePerDay: 30_000,
      shortfall: 0,
      goalDelayCycles: 0,
      options: ["pay_now", "wait_next_cycle"],
    });
  });

  it("short", () => {
    const r = affordCheck(base(), 900_000);
    expect(r.availableAfter).toBe(-300_000);
    expect(r.newSafePerDay).toBe(0);
    expect(r.shortfall).toBe(300_000);
    expect(r.goalDelayCycles).toBe(2); // ceil(300000 / 200000)
  });

  it("no goal: goalDelayCycles null", () => {
    const r = affordCheck(base({ goal: 0 }), 900_000); // available 800,000
    expect(r.shortfall).toBe(100_000);
    expect(r.goalDelayCycles).toBeNull();
  });

  it("exact multiple does not add an extra cycle", () => {
    expect(affordCheck(base(), 800_000).goalDelayCycles).toBe(1); // shortfall 200000 / 200000
  });
});

describe("goalPlan", () => {
  const today = "2026-11-29";
  const spend: [number, number][] = [
    [RENT, 800_000],
    [GROC, 400_000],
    [OUT, 300_000],
    [SHOP, 100_000],
    [COFFEE, 100_000],
  ];
  const past3 = [
    pastCycle("2026-10-05", 2_000_000, spend),
    pastCycle("2026-09-05", 2_000_000, spend),
    pastCycle("2026-08-05", 2_000_000, spend),
  ];

  it("infeasible: extend months and cut from non-essential variable only", () => {
    // income 2,000,000 - expenses 1,700,000 = 300,000 surplus
    const r = goalPlan(snap({ today, past: past3 }), 2_000_000, 0, "2027-04-29");
    expect(r.required).toBe(400_000);
    expect(r.meanSurplus).toBe(300_000);
    expect(r.feasible).toBe(false);
    expect(r.extendToMonths).toBe(7);
    expect(r.freeNeeded).toBe(100_000);
    // top 2 non-essential variable: eating_out 300k, then shopping/coffee tie at 100k -> lower id
    expect(r.cutFrom).toEqual([
      { categoryId: OUT, amount: 75_000 },
      { categoryId: SHOP, amount: 25_000 },
    ]);
    for (const c of r.cutFrom) expect([RENT, GROC, SALARY]).not.toContain(c.categoryId);
  });

  it("feasible", () => {
    const r = goalPlan(snap({ today, past: past3 }), 1_000_000, 0, "2027-04-29");
    expect(r.required).toBe(200_000);
    expect(r.feasible).toBe(true);
    expect(r.extendToMonths).toBeNull();
    expect(r.freeNeeded).toBeNull();
    expect(r.cutFrom).toEqual([]);
  });

  it("required rounds up; 0 when already saved", () => {
    const s = snap({ today, past: past3 });
    expect(goalPlan(s, 1_000_001, 0, "2027-04-29").required).toBe(200_001); // ceil(1000001 / 5)
    const done = goalPlan(s, 1_000_000, 1_000_000, "2027-04-29");
    expect(done.required).toBe(0);
    expect(done.feasible).toBe(true);
  });

  it("uses only the 3 most recent completed cycles", () => {
    const old = pastCycle("2026-07-05", 0, [[RENT, 9_000_000]]);
    expect(goalPlan(snap({ today, past: [...past3, old] }), 2_000_000, 0, "2027-04-29").meanSurplus).toBe(300_000);
  });

  it("negative mean surplus: extendToMonths null, freeNeeded = required - surplus", () => {
    const poor = [pastCycle("2026-10-05", 1_000_000, [[RENT, 800_000], [OUT, 300_000]])];
    const r = goalPlan(snap({ today, past: poor }), 500_000, 0, "2026-12-29");
    expect(r.meanSurplus).toBe(-100_000);
    expect(r.required).toBe(500_000);
    expect(r.feasible).toBe(false);
    expect(r.extendToMonths).toBeNull();
    expect(r.freeNeeded).toBe(600_000);
    // the cut is capped at what eating out actually costs a month (300,000); freeNeeded is unchanged
    expect(r.cutFrom).toEqual([{ categoryId: OUT, amount: 300_000 }]);
  });

  it("mean surplus rounds half up, also for negatives", () => {
    const a = pastCycle("2026-10-05", 1_000_001, []);
    const b = pastCycle("2026-09-05", 1_000_000, []);
    expect(goalPlan(snap({ today, past: [a, b] }), 1, 0, "2027-04-29").meanSurplus).toBe(1_000_001); // .5 up
    const c = pastCycle("2026-10-05", 0, [[RENT, 3]]);
    const d = pastCycle("2026-09-05", 0, [[RENT, 2]]);
    expect(goalPlan(snap({ today, past: [c, d] }), 1, 0, "2027-04-29").meanSurplus).toBe(-2); // -2.5 -> -2
  });

  it("each cut is capped at the category mean monthly spend, with no redistribution", () => {
    // surplus 300,000 a month; 6,000,000 by one month away -> free 5,700,000, far above what OUT/SHOP cost
    const r = goalPlan(snap({ today, past: past3 }), 6_000_000, 0, "2026-12-29");
    expect(r.freeNeeded).toBe(5_700_000);
    expect(r.cutFrom).toEqual([
      { categoryId: OUT, amount: 300_000 },
      { categoryId: SHOP, amount: 100_000 },
    ]);
  });

  it("the cap uses the mean over the cycles (half up), not the sum", () => {
    const p = [
      pastCycle("2026-10-05", 100_000, [[OUT, 101], [RENT, 99_899]]),
      pastCycle("2026-09-05", 100_000, [[OUT, 100], [RENT, 99_900]]),
    ]; // surplus 0; OUT mean = 201 / 2 = 100.5 -> 101
    const r = goalPlan(snap({ today, past: p }), 1_000, 0, "2026-12-29");
    expect(r.cutFrom).toEqual([{ categoryId: OUT, amount: 101 }]);
  });

  it("cutFrom amounts sum exactly to freeNeeded, remainder to the largest (when under the caps)", () => {
    const p = [pastCycle("2026-10-05", 1_000_000, [[OUT, 200_000], [SHOP, 100_000], [RENT, 700_000]])]; // surplus 0
    const r = goalPlan(snap({ today, past: p }), 100, 0, "2026-12-29"); // 1 month: required 100, free 100
    expect(r.freeNeeded).toBe(100);
    expect(r.cutFrom).toEqual([
      { categoryId: OUT, amount: 67 },
      { categoryId: SHOP, amount: 33 },
    ]);
  });

  it("already met (required 0): feasible true, nothing to extend or cut", () => {
    const poor = [pastCycle("2026-10-05", 100, [[RENT, 5_000]])];
    for (const past of [[], poor]) {
      const r = goalPlan(snap({ today, past }), 500_000, 500_000, "2027-04-29");
      expect(r).toMatchObject({ required: 0, feasible: true, extendToMonths: null, freeNeeded: null, cutFrom: [] });
    }
  });

  it("no history: unknown", () => {
    const r = goalPlan(snap({ today, past: [] }), 2_000_000, 0, "2027-04-29");
    expect(r.required).toBe(400_000);
    expect(r.meanSurplus).toBeNull();
    expect(r.feasible).toBe("unknown");
    expect(r.extendToMonths).toBeNull();
    expect(r.freeNeeded).toBeNull();
    expect(r.cutFrom).toEqual([]);
  });

  it("a deadline already past counts as 1 month", () => {
    expect(goalPlan(snap({ today, past: [] }), 900, 0, "2026-11-01").required).toBe(900);
  });
});

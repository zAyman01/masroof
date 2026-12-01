import { describe, expect, it } from "vitest";
import { CONFIG } from "../config";
import { confidenceFor } from "../finding";
import type { LedgerSnapshot } from "../snapshot";
import type { Txn } from "../types";
import { fixedDrift } from "./fixedDrift";
import { runDetectors } from "./index";
import { paydayFrontLoading } from "./paydayFrontLoading";
import { priceIncrease } from "./priceIncrease";

let nextId = 1;
const txn = (date: string, amount: number, o: Partial<Txn> = {}): Txn => ({
  id: nextId++,
  date,
  amount,
  type: "expense",
  categoryId: 1,
  merchantNorm: "",
  note: "",
  nature: "fixed",
  essential: true,
  source: "manual",
  ...o,
});

const STARTS = ["2026-01-01", "2026-01-31", "2026-03-02", "2026-04-01", "2026-05-01", "2026-05-31", "2026-06-30"];
const dayOf = (start: string, d: number) => new Date(Date.parse(start) + d * 86_400_000).toISOString().slice(0, 10);

/** n completed 30-day cycles, most recent first (index 0 = latest). */
function snap(perCycle: (i: number, start: string) => Txn[], n: number, len = 30): LedgerSnapshot {
  const past = Array.from({ length: n }, (_, i) => {
    const start = STARTS[n - 1 - i];
    return { cycle: { start, end: dayOf(start, len - 1), lengthDays: len }, txns: perCycle(i, start) };
  });
  return {
    today: "2026-08-01",
    salary: 1_800_000,
    current: { cycle: { start: "2026-07-30", end: "2026-08-28", lengthDays: 30 }, txns: [] },
    past,
    categories: {
      1: { id: 1, key: "electricity", nameAr: "", nameEn: "", kind: "expense", nature: "fixed", essential: true },
      2: { id: 2, key: "subscriptions", nameAr: "", nameEn: "", kind: "expense", nature: "fixed", essential: false },
      3: { id: 3, key: "groceries", nameAr: "", nameEn: "", kind: "expense", nature: "variable", essential: true },
    },
    fixedItems: [],
    goals: [],
  };
}

describe("confidenceFor", () => {
  it("suppressed <3, medium 3-4, high >=5", async () => {
    const c = (n: number) => confidenceFor(snap(() => [], n));
    expect([0, 2, 3, 4, 5, 6].map(c)).toEqual(["suppressed", "suppressed", "medium", "medium", "high", "high"]);
  });
});

describe("fixedDrift", () => {
  const series = (vals: number[], cat = 1) => (i: number, start: string) => [txn(dayOf(start, 5), vals[i], { categoryId: cat })];
  it("fires on 4 strictly rising values with >=10% total", async () => {
    const f = fixedDrift(snap(series([1300, 1200, 1100, 1000]), 4), CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ type: "FixedDrift", impact: 300, impactType: "risk", card: "review", confidence: "medium" });
    expect(f[0].metrics).toMatchObject({ latest: 1300, earliest: 1000, risePct: 30 });
    expect(f[0].evidenceIds).toHaveLength(4);
  });
  it("non-essential category gets a reduce card", async () => {
    expect(fixedDrift(snap(series([1300, 1200, 1100, 1000], 2), 4), CONFIG)[0].card).toBe("reduce");
  });
  it("needs a rise in every step", async () => {
    expect(fixedDrift(snap(series([1300, 1100, 1100, 1000]), 4), CONFIG)).toEqual([]);
  });
  it("needs >=10% total", async () => {
    expect(fixedDrift(snap(series([1090, 1060, 1030, 1000]), 4), CONFIG)).toEqual([]);
    expect(fixedDrift(snap(series([1100, 1066, 1033, 1000]), 4), CONFIG)).toHaveLength(1);
  });
  it("needs 4 cycles", async () => {
    expect(fixedDrift(snap(series([1300, 1200, 1100]), 3), CONFIG)).toEqual([]);
  });
  it("skips a zero in the window", async () => {
    expect(fixedDrift(snap(series([1300, 1200, 1100, 0]), 4), CONFIG)).toEqual([]);
  });
  it("ignores variable-nature spend", async () => {
    const vals = [1300, 1200, 1100, 1000];
    const s = snap((i, st) => [txn(dayOf(st, 5), vals[i], { nature: "variable", categoryId: 3 })], 4);
    expect(fixedDrift(s, CONFIG)).toEqual([]);
  });
});

describe("priceIncrease", () => {
  const sub = (amts: number[], cat = 2) => (i: number, start: string) => [
    txn(dayOf(start, 10), amts[i], { merchantNorm: "shahid", categoryId: cat, essential: false }),
  ];
  it("fires on stable series with >=5% latest step", async () => {
    const s = snap(sub([17500, 15000, 15000, 15000]), 4);
    const f = priceIncrease(s, CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ type: "PriceIncrease", impact: 2500, impactType: "saving", card: "reduce" });
    expect(f[0].key).toBe(`PriceIncrease:shahid:${s.past[0].cycle.start}`);
    expect(f[0].metrics).toMatchObject({ lastAmount: 17500, previousAmount: 15000 });
  });
  it("step below 5% does not fire", async () => {
    expect(priceIncrease(snap(sub([15700, 15000, 15000, 15000]), 4), CONFIG)).toEqual([]);
  });
  it("earlier amounts spread >5% (within recurring 10%) do not fire", async () => {
    expect(priceIncrease(snap(sub([20000, 15000, 15000, 16200]), 4), CONFIG)).toEqual([]);
  });
  it("a price drop does not fire", async () => {
    expect(priceIncrease(snap(sub([12000, 15000, 15000, 15000]), 4), CONFIG)).toEqual([]);
  });
  it("stale series (step 3 cycles ago, no recent charge) does not fire", async () => {
    const amts = [0, 0, 0, 17500, 15000, 15000];
    const stale = (i: number, start: string) => (amts[i] ? sub(amts)(i, start) : []);
    expect(priceIncrease(snap(stale, 6), CONFIG)).toEqual([]);
    // same series with the step in the latest completed cycle does fire
    const fresh = [17500, 15000, 15000, 15000, 15000, 15000];
    expect(priceIncrease(snap(sub(fresh), 6), CONFIG)).toHaveLength(1);
  });
  it("essential category gets a review card", async () => {
    expect(priceIncrease(snap(sub([17500, 15000, 15000, 15000], 1), 4), CONFIG)[0].card).toBe("review");
  });
});

describe("paydayFrontLoading", () => {
  const spend = (early: number, late: number) => (_i: number, start: string) => [
    txn(dayOf(start, 1), early, { nature: "variable", categoryId: 3 }),
    txn(dayOf(start, 6), 1, { nature: "variable", categoryId: 3 }),
    txn(dayOf(start, 7), late, { nature: "variable", categoryId: 3 }),
  ];
  it("fires when mean first-week share >= max(1.5x7/30, 0.35)", async () => {
    const f = paydayFrontLoading(snap(spend(600, 400), 3), CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0].metrics.firstWeekShare).toBeCloseTo(601 / 1001, 6);
    expect(f[0]).toMatchObject({ impact: null, impactType: "timing", card: "reduce", confidence: "medium" });
    expect(f[0].key).toMatch(/^PaydayFrontLoading:variable:/);
    expect(f[0].evidenceIds).toHaveLength(2);
  });
  it("does not fire below threshold", async () => {
    expect(paydayFrontLoading(snap(spend(100, 900), 3), CONFIG)).toEqual([]);
  });
  it("ignores fixed spend", async () => {
    const s = snap(
      (_i, st) => [txn(dayOf(st, 1), 9999, { nature: "fixed" }), txn(dayOf(st, 20), 100, { nature: "variable", categoryId: 3 })],
      3,
    );
    expect(paydayFrontLoading(s, CONFIG)).toEqual([]);
  });
  it("suppressed under 3 cycles", async () => {
    expect(runDetectors(snap(spend(600, 400), 2))).toEqual([]);
  });
  it("28-day cycles raise the threshold to 1.5 x 7/28 = 0.375", async () => {
    // share 0.36: fires at 30 days (threshold 0.35), not at 28.
    expect(paydayFrontLoading(snap(spend(359, 640), 3, 30), CONFIG)).toHaveLength(1);
    expect(paydayFrontLoading(snap(spend(359, 640), 3, 28), CONFIG)).toEqual([]);
    const f = paydayFrontLoading(snap(spend(379, 620), 3, 28), CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0].metrics.threshold).toBeCloseTo(0.375, 9);
  });
  it("evidence falls back to the latest cycle that has first-week variable spend", async () => {
    const s = snap(
      (i, st) =>
        i === 0
          ? [txn(dayOf(st, 20), 100, { nature: "variable", categoryId: 3 })]
          : spend(600, 400)(i, st),
      3,
    );
    const f = paydayFrontLoading(s, CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0].key).toBe(`PaydayFrontLoading:variable:${s.past[0].cycle.start}`);
    const ids = new Set(s.past[1].txns.filter((t) => t.date < dayOf(s.past[1].cycle.start, 7)).map((t) => t.id));
    expect(new Set(f[0].evidenceIds)).toEqual(ids);
    expect(f[0].evidenceIds.length).toBeGreaterThan(0);
  });
});

describe("runDetectors", () => {
  const rich = (i: number, start: string) => [
    txn(dayOf(start, 5), [1300, 1200, 1100, 1000, 1000, 1000][i]),
    txn(dayOf(start, 10), 15000 + (i === 0 ? 2500 : 0), { merchantNorm: "shahid", categoryId: 2, essential: false }),
    txn(dayOf(start, 1), 5000, { nature: "variable", categoryId: 3 }),
    txn(dayOf(start, 20), 1000, { nature: "variable", categoryId: 3 }),
  ];
  it("finding keys do not change with `today` inside one cycle", async () => {
    const s = snap(rich, 6);
    const a = runDetectors({ ...s, today: "2026-08-01" });
    const b = runDetectors({ ...s, today: "2026-08-20" });
    expect(a.map((f) => f.type).sort()).toEqual(["FixedDrift", "PaydayFrontLoading", "PriceIncrease"]);
    expect(b.map((f) => f.key)).toEqual(a.map((f) => f.key));
  });
  it("no completed cycles: no findings, no crash", async () => {
    expect(runDetectors(snap(rich, 0))).toEqual([]);
  });
});

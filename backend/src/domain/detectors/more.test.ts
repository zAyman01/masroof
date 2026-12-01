import { describe, expect, it } from "vitest";
import { CONFIG } from "../config";
import type { LedgerSnapshot } from "../snapshot";
import type { Txn } from "../types";
import { burnRate } from "./burnRate";
import { categoryTrend } from "./categoryTrend";
import { commitmentRatio } from "./commitmentRatio";
import { DETECTORS, runDetectors } from "./index";
import { smallPurchaseCluster } from "./smallPurchaseCluster";

let nextId = 1;
const txn = (date: string, amount: number, o: Partial<Txn> = {}): Txn => ({
  id: nextId++,
  date,
  amount,
  type: "expense",
  categoryId: 3,
  merchantNorm: "",
  note: "",
  nature: "variable",
  essential: true,
  source: "manual",
  ...o,
});

const STARTS = ["2026-01-01", "2026-01-31", "2026-03-02", "2026-04-01", "2026-05-01", "2026-05-31", "2026-06-30"];
const dayOf = (start: string, d: number) => new Date(Date.parse(start) + d * 86_400_000).toISOString().slice(0, 10);

/** n completed 30-day cycles, most recent first. Current cycle starts 2026-07-30 (30 days). */
function snap(perCycle: (i: number, start: string) => Txn[], n: number): LedgerSnapshot {
  const past = Array.from({ length: n }, (_, i) => {
    const start = STARTS[n - 1 - i];
    return { cycle: { start, end: dayOf(start, 29), lengthDays: 30 }, txns: perCycle(i, start) };
  });
  return {
    today: "2026-08-12",
    salary: 1_800_000,
    current: { cycle: { start: "2026-07-30", end: "2026-08-28", lengthDays: 30 }, txns: [] },
    past,
    categories: {
      1: { id: 1, key: "rent", nameAr: "", nameEn: "", kind: "expense", nature: "fixed", essential: true },
      2: { id: 2, key: "subscriptions", nameAr: "", nameEn: "", kind: "expense", nature: "fixed", essential: false },
      3: { id: 3, key: "groceries", nameAr: "", nameEn: "", kind: "expense", nature: "variable", essential: true },
      4: { id: 4, key: "eating_out", nameAr: "", nameEn: "", kind: "expense", nature: "variable", essential: false },
      5: { id: 5, key: "salary", nameAr: "", nameEn: "", kind: "income", nature: "fixed", essential: false },
    },
    fixedItems: [],
    goals: [],
  };
}

describe("DETECTORS", () => {
  it("registers all seven in tie-break order", async () => {
    expect(DETECTORS).toHaveLength(7);
  });
  it("runDetectors on an empty ledger yields nothing", async () => {
    expect(runDetectors(snap(() => [], 6))).toEqual([]);
  });
});

describe("commitmentRatio", () => {
  const fixed = (amount: number) => (i: number, start: string) =>
    i === 0 ? [txn(dayOf(start, 1), amount, { categoryId: 1, nature: "fixed" })] : [];
  it("fires above 50% of salary; impact = fixed - 0.5 x income", async () => {
    const s = snap(fixed(1_000_000), 3);
    const f = commitmentRatio(s, CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      key: `CommitmentRatio:fixed:${s.past[0].cycle.start}`,
      type: "CommitmentRatio",
      impact: 100_000,
      impactType: "risk",
      card: "review",
      confidence: "medium",
    });
    expect(f[0].metrics).toMatchObject({ fixed: 1_000_000, income: 1_800_000 });
    expect(f[0].metrics.ratio).toBeCloseTo(0.5556, 3);
    expect(f[0].evidenceIds).toHaveLength(1);
  });
  it("exactly 50% does not fire", async () => {
    expect(commitmentRatio(snap(fixed(900_000), 3), CONFIG)).toEqual([]);
  });
  it("uses max(expected, actual) per category", async () => {
    const s = { ...snap(() => [], 3), fixedItems: [{ categoryId: 1, expected: 950_000 }] };
    expect(commitmentRatio(s, CONFIG)[0].impact).toBe(50_000);
  });
  it("rounds half up", async () => {
    // 900_003 - 0.5 x 1_800_001 = 2.5 -> 3
    const f = commitmentRatio({ ...snap(fixed(900_003), 3), salary: 1_800_001 }, CONFIG);
    expect(f[0].impact).toBe(3);
  });
  it("no salary: no finding, no divide by zero", async () => {
    expect(commitmentRatio({ ...snap(fixed(1_000_000), 3), salary: 0 }, CONFIG)).toEqual([]);
  });
  it("suppressed under 3 cycles", async () => {
    expect(commitmentRatio(snap(fixed(1_000_000), 2), CONFIG)).toEqual([]);
  });
});

describe("smallPurchaseCluster", () => {
  const cluster =
    (count: number, each: number, big = 100_000) =>
    (i: number, start: string) =>
      i === 0
        ? [
            ...Array.from({ length: count }, (_, k) => txn(dayOf(start, k % 20), each, { categoryId: 4, essential: false })),
            txn(dayOf(start, 2), big),
          ]
        : [];
  it("fires with >=15 purchases under 50 EGP adding up to >=10% of variable spend", async () => {
    const s = snap(cluster(15, 4_999), 3);
    const f = smallPurchaseCluster(s, CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      key: `SmallPurchaseCluster:small:${s.past[0].cycle.start}`,
      type: "SmallPurchaseCluster",
      impact: 15 * 4_999,
      impactType: "saving",
      card: "reduce",
      confidence: "medium",
    });
    expect(f[0].metrics).toMatchObject({ count: 15, total: 15 * 4_999 });
    expect(f[0].evidenceIds).toHaveLength(15);
  });
  it("14 purchases do not fire", async () => {
    expect(smallPurchaseCluster(snap(cluster(14, 4_999), 3), CONFIG)).toEqual([]);
  });
  it("exactly smallPurchaseMax is not small (strict <)", async () => {
    expect(smallPurchaseCluster(snap(cluster(15, 5_000), 3), CONFIG)).toEqual([]);
  });
  it("share under 10% does not fire", async () => {
    expect(smallPurchaseCluster(snap(cluster(15, 100, 1_000_000), 3), CONFIG)).toEqual([]);
  });
  it("only the latest completed cycle counts", async () => {
    const s = snap((i, start) => (i === 1 ? cluster(15, 4_999)(0, start) : []), 3);
    expect(smallPurchaseCluster(s, CONFIG)).toEqual([]);
  });
  it("fixed-nature purchases are not counted", async () => {
    const s = snap(
      (i, start) =>
        i === 0 ? Array.from({ length: 20 }, () => txn(dayOf(start, 1), 1_000, { categoryId: 2, nature: "fixed" })) : [],
      3,
    );
    expect(smallPurchaseCluster(s, CONFIG)).toEqual([]);
  });
});

describe("categoryTrend", () => {
  // vals[i] = category total in cycle i (0 = latest)
  const series =
    (vals: number[], cat = 4) =>
    (i: number, start: string) =>
      vals[i] > 0 ? [txn(dayOf(start, 3), vals[i], { categoryId: cat, essential: cat === 3 })] : [];
  it("fires when >=20% and >=200 EGP above the median of the 3 prior cycles", async () => {
    const s = snap(series([100_000, 60_000, 70_000, 50_000]), 4);
    const f = categoryTrend(s, CONFIG);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      key: `CategoryTrend:eating_out:${s.past[0].cycle.start}`,
      type: "CategoryTrend",
      impact: 40_000,
      impactType: "saving",
      card: "reduce",
    });
    expect(f[0].metrics).toMatchObject({ latest: 100_000, median: 60_000, risePct: 66.7 });
    expect(f[0].evidenceIds).toHaveLength(1);
  });
  it("essential category gets a review card", async () => {
    expect(categoryTrend(snap(series([100_000, 60_000, 70_000, 50_000], 3), 4), CONFIG)[0].card).toBe("review");
  });
  it("needs 4 completed cycles", async () => {
    expect(categoryTrend(snap(series([100_000, 60_000, 70_000]), 3), CONFIG)).toEqual([]);
  });
  it("under 20% does not fire even with a large diff", async () => {
    expect(categoryTrend(snap(series([2_300_000, 2_000_000, 2_000_000, 2_000_000]), 4), CONFIG)).toEqual([]);
  });
  it("under 200 EGP does not fire even with a large rise", async () => {
    expect(categoryTrend(snap(series([75_000, 60_000, 60_000, 60_000]), 4), CONFIG)).toEqual([]);
    expect(categoryTrend(snap(series([80_000, 60_000, 60_000, 60_000]), 4), CONFIG)).toHaveLength(1);
  });
  it("exactly +20% and exactly 200 EGP fires (>=)", async () => {
    expect(categoryTrend(snap(series([120_000, 100_000, 100_000, 100_000]), 4), CONFIG)).toHaveLength(1);
  });
  it("median of 0 (no history) is skipped", async () => {
    expect(categoryTrend(snap(series([100_000, 0, 0, 50_000]), 4), CONFIG)).toEqual([]);
  });
  it("ignores fixed-nature spend", async () => {
    const s = snap(
      (i, start) => [txn(dayOf(start, 3), [100_000, 60_000, 60_000, 60_000][i], { categoryId: 1, nature: "fixed" })],
      4,
    );
    expect(categoryTrend(s, CONFIG)).toEqual([]);
  });
});

describe("burnRate", () => {
  /** today 2026-08-12 is day 14 of the 30-day current cycle. */
  const withCurrent = (variable: number, n = 3, extra: Partial<LedgerSnapshot> = {}): LedgerSnapshot => ({
    ...snap(() => [], n),
    current: {
      cycle: { start: "2026-07-30", end: "2026-08-28", lengthDays: 30 },
      txns: [
        txn("2026-07-30", 1_800_000, { type: "income", categoryId: 5, nature: "fixed", essential: false }),
        txn("2026-07-31", 600_000, { categoryId: 1, nature: "fixed" }),
        ...(variable > 0 ? [txn("2026-08-02", variable)] : []),
      ],
    },
    ...extra,
  });
  it("fires when the run-out day falls before the cycle ends", async () => {
    const f = burnRate(withCurrent(600_000), CONFIG);
    expect(f).toHaveLength(1);
    // 600_000 left at 600_000 / 14 per day = 14 more days
    expect(f[0]).toMatchObject({
      key: "BurnRate:pace:2026-07-30",
      type: "BurnRate",
      impact: null,
      impactType: "risk",
      card: "reduce",
    });
    expect(f[0].metrics).toMatchObject({ runOutDay: 28, lengthDays: 30 });
    expect(f[0].evidenceIds).toHaveLength(1);
  });
  it("does not fire when the money lasts the cycle", async () => {
    expect(burnRate(withCurrent(400_000), CONFIG)).toEqual([]);
  });
  it("run-out day equal to the cycle length does not fire", async () => {
    // 1_200_000 - v = v x 16 / 14  =>  v = 560_000 gives run-out day exactly 30
    expect(burnRate(withCurrent(560_000), CONFIG)).toEqual([]);
    expect(burnRate(withCurrent(560_001), CONFIG)).toHaveLength(1);
  });
  it("no variable spend: no finding", async () => {
    expect(burnRate(withCurrent(0), CONFIG)).toEqual([]);
  });
  it("already overspent: run-out day is days elapsed", async () => {
    const f = burnRate(withCurrent(1_300_000), CONFIG);
    expect(f[0].metrics.runOutDay).toBe(14);
  });
  it("goal contributions reduce the money for variable spending", async () => {
    const goals = [{ id: 1, name: "g", target: 1, saved: 0, deadline: null, monthlyContribution: 400_000 }];
    expect(burnRate(withCurrent(400_000), CONFIG)).toEqual([]);
    expect(burnRate(withCurrent(400_000, 3, { goals }), CONFIG)).toHaveLength(1);
  });
  it("suppressed under 3 completed cycles", async () => {
    expect(burnRate(withCurrent(600_000, 2), CONFIG)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { detectRecurring } from "./recurring";
import type { LedgerSnapshot } from "./snapshot";
import type { Txn } from "./types";

let nextId = 1;
function charge(date: string, amount: number, merchantNorm = "netflix", type: Txn["type"] = "expense"): Txn {
  return { id: nextId++, date, amount, type, categoryId: 1, merchantNorm, note: "", nature: "fixed", essential: false, source: "manual" };
}

/** Snapshot whose txns all sit in `current`; detectRecurring only reads txns from past + current. */
function snap(past: Txn[][], current: Txn[] = []): LedgerSnapshot {
  const cycle = { start: "2026-01-01", end: "2026-12-31", lengthDays: 365 };
  return {
    today: "2026-12-01",
    salary: 1_800_000,
    current: { cycle, txns: current },
    past: past.map((txns) => ({ cycle, txns })),
    categories: {},
    fixedItems: [],
    goals: [],
  };
}
const detect = (...txns: Txn[]) => detectRecurring(snap([], txns));

// Dates exactly 30 days apart.
const D = ["2026-01-10", "2026-02-09", "2026-03-11", "2026-04-10", "2026-05-10"];

describe("detectRecurring", () => {
  it("finds 3 monthly charges with identical amounts; priceChangePct null", async () => {
    const t = [charge(D[0], 5000), charge(D[1], 5000), charge(D[2], 5000)];
    expect(detect(...t)).toEqual([
      { seriesKey: "netflix", merchantNorm: "netflix", amounts: [5000, 5000, 5000], lastAmount: 5000, priceChangePct: null, evidenceIds: t.map((x) => x.id) },
    ]);
  });

  it("2 charges are not recurring", async () => {
    expect(detect(charge(D[0], 5000), charge(D[1], 5000))).toEqual([]);
  });

  it("3 charges 40 days apart are not recurring", async () => {
    expect(detect(charge("2026-01-01", 5000), charge("2026-02-10", 5000), charge("2026-03-22", 5000))).toEqual([]);
  });

  it("gaps of 28 and 32 days qualify; 27 and 33 break the series", async () => {
    expect(detect(charge("2026-01-01", 100), charge("2026-01-29", 100), charge("2026-03-02", 100))).toHaveLength(1);
    expect(detect(charge("2026-01-01", 100), charge("2026-01-28", 100), charge("2026-02-27", 100))).toEqual([]);
    expect(detect(charge("2026-01-01", 100), charge("2026-02-03", 100), charge("2026-03-05", 100))).toEqual([]);
  });

  it("one bad gap anywhere breaks the whole merchant (no partial runs)", async () => {
    const t = [charge("2025-10-01", 100), charge("2025-12-01", 100), charge("2026-01-01", 100), charge("2026-02-01", 100)];
    expect(detect(...t)).toEqual([]);
  });

  it("latest step up is a price change: 150,150,150,175 -> 16.7", async () => {
    const t = [charge(D[0], 15000), charge(D[1], 15000), charge(D[2], 15000), charge(D[3], 17500)];
    const [r] = detect(...t);
    expect(r.priceChangePct).toBe(16.7);
    expect(r.lastAmount).toBe(17500);
    expect(r.amounts).toEqual([15000, 15000, 15000, 17500]);
  });

  it("latest step down gives a negative pct", async () => {
    const [r] = detect(charge(D[0], 20000), charge(D[1], 20000), charge(D[2], 15000));
    expect(r.priceChangePct).toBe(-25);
  });

  it("latest step of exactly 50% still qualifies; above 50% breaks the series", async () => {
    expect(detect(charge(D[0], 10000), charge(D[1], 10000), charge(D[2], 15000))[0].priceChangePct).toBe(50);
    expect(detect(charge(D[0], 10000), charge(D[1], 10000), charge(D[2], 15100))).toEqual([]);
  });

  it("an earlier charge more than 10% off the earlier median breaks the series", async () => {
    // earlier median of [100, 100, 112] is 100; 112 is 12% off.
    expect(detect(charge(D[0], 10000), charge(D[1], 10000), charge(D[2], 11200), charge(D[3], 10000))).toEqual([]);
    // 10% off is fine.
    expect(detect(charge(D[0], 10000), charge(D[1], 10000), charge(D[2], 11000), charge(D[3], 10000))).toHaveLength(1);
  });

  it("with 3 charges the latest is excluded from the earlier median", async () => {
    // earlier = [100, 105], median 102.5; both within 10%.
    const [r] = detect(charge(D[0], 10000), charge(D[1], 10500), charge(D[2], 12000));
    expect(r.priceChangePct).toBe(17.1); // (120 - 102.5) / 102.5
  });

  it("groups by merchantNorm, skips empty merchant and income", async () => {
    const t = [
      charge(D[0], 100, "a"), charge(D[0], 200, "b"), charge(D[1], 100, "a"), charge(D[1], 200, "b"),
      charge(D[2], 100, "a"), charge(D[2], 200, "b", "income"),
      charge(D[0], 50, ""), charge(D[1], 50, ""), charge(D[2], 50, ""),
    ];
    const r = detect(...t);
    expect(r.map((x) => x.seriesKey)).toEqual(["a"]);
  });

  it("collects across past and current cycles in date order", async () => {
    const a = charge(D[0], 100), b = charge(D[1], 100), c = charge(D[2], 100);
    const [r] = detectRecurring(snap([[b], [a]], [c]));
    expect(r.evidenceIds).toEqual([a.id, b.id, c.id]);
  });

  it("two charges on the same day (gap 0) break the series", async () => {
    expect(detect(charge(D[0], 100), charge(D[0], 100), charge(D[1], 100))).toEqual([]);
  });

  it("sorts results by seriesKey for stable output", async () => {
    const t = ["z", "m", "a"].flatMap((m) => [charge(D[0], 100, m), charge(D[1], 100, m), charge(D[2], 100, m)]);
    expect(detect(...t).map((x) => x.seriesKey)).toEqual(["a", "m", "z"]);
  });

  it("empty snapshot gives no series", async () => {
    expect(detectRecurring(snap([]))).toEqual([]);
  });
});

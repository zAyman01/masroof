import { describe, expect, it } from "vitest";
import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { CyclePoint, DailySeries } from "@masroof/domain/series";
import { categoryBars, cycleBars, dailyBudget, dailySpend, spendVsIncome } from "./chart-data";

const day = (d: number, spendTotal: number, spendVariable = spendTotal) => ({
  date: `2026-11-0${d}`,
  day: d,
  income: 1000,
  spendTotal,
  spendVariable,
});

describe("spendVsIncome", () => {
  const daily: DailySeries = { lengthDays: 6, points: [day(1, 100), day(2, 100), day(3, 300)], projectedRunOutDay: 5 };

  it("returns one point per cycle day with income constant and spend stopping at today", () => {
    const pts = spendVsIncome(daily, 1000);
    expect(pts).toHaveLength(6);
    expect(pts.map((p) => p.income)).toEqual([1000, 1000, 1000, 1000, 1000, 1000]);
    expect(pts.map((p) => p.spend)).toEqual([100, 100, 300, null, null, null]);
  });

  it("draws the projection from today to the run-out day at the current daily pace", () => {
    const pts = spendVsIncome(daily, 1000);
    expect(pts.map((p) => p.projected)).toEqual([null, null, 300, 400, 500, null]);
  });

  it("has no projection when the money lasts", () => {
    const pts = spendVsIncome({ ...daily, projectedRunOutDay: null }, 1000);
    expect(pts.every((p) => p.projected === null)).toBe(true);
  });

  it("handles an empty series without NaN", () => {
    const pts = spendVsIncome({ lengthDays: 3, points: [], projectedRunOutDay: null }, 0);
    expect(pts).toHaveLength(3);
    expect(pts.every((p) => p.spend === null && p.projected === null && p.income === 0)).toBe(true);
  });
});

describe("cycleBars", () => {
  const h: CyclePoint[] = [
    { start: "2026-09-25", end: "2026-10-24", income: 10, fixed: 4, variable: 3, installment: 0, debt: 0, net: 3, current: false },
    { start: "2026-10-25", end: "2026-11-24", income: 10, fixed: 5, variable: 2, installment: 0, debt: 0, net: 3, current: true },
  ];
  it("labels by start date and marks exactly one current cycle", () => {
    const bars = cycleBars(h, "en");
    expect(bars.map((b) => b.label)).toEqual(["25/9", "25/10"]);
    expect(bars.filter((b) => b.current)).toHaveLength(1);
    expect(bars[1]).toMatchObject({ fixed: 5, variable: 2, current: true });
  });
  it("uses Arabic digits in Arabic", () => {
    expect(cycleBars(h, "ar")[0].label).toBe("٢٥/٩");
  });
});

describe("categoryBars", () => {
  const cat = (i: number, total: number, nature: "fixed" | "variable" = "variable"): CategoryTotal => ({
    key: `c${i}`,
    nameAr: `ف${i}`,
    nameEn: `Cat ${i}`,
    nature,
    total,
  });
  const nine = Array.from({ length: 9 }, (_, i) => cat(i, 900 - i * 10));

  it("folds everything past the sixth into one Other bar, last, preserving the total", () => {
    const bars = categoryBars(nine, "en");
    expect(bars).toHaveLength(7);
    expect(bars.at(-1)).toMatchObject({ key: "other", other: true });
    expect(bars.reduce((s, b) => s + b.total, 0)).toBe(nine.reduce((s, c) => s + c.total, 0));
    expect(bars.slice(0, 6).map((b) => b.key)).toEqual(["c0", "c1", "c2", "c3", "c4", "c5"]);
  });
  it("has no Other bar for three categories", () => {
    expect(categoryBars(nine.slice(0, 3), "en").some((b) => b.other)).toBe(false);
  });
  it("merges the fixed and variable rows of one category, and labels by language", () => {
    const bars = categoryBars([cat(1, 500, "fixed"), cat(1, 200, "variable")], "ar");
    expect(bars).toEqual([{ key: "c1", label: "ف1", total: 700 }]);
  });
  it("returns an empty list for no expenses", () => {
    expect(categoryBars([], "en")).toEqual([]);
  });
});

describe("dailySpend", () => {
  const point = (day: number, spendVariable: number) => ({ date: "", day, income: 0, spendTotal: spendVariable, spendVariable });
  it("turns the cumulative series into each day's spending and flags days over the budget", () => {
    const daily: DailySeries = { lengthDays: 30, points: [point(1, 5000), point(2, 5000), point(3, 21000)], projectedRunOutDay: null };
    expect(dailySpend(daily, 10000)).toEqual([
      { day: 1, spend: 5000, over: false },
      { day: 2, spend: 0, over: false },
      { day: 3, spend: 16000, over: true },
    ]);
  });
  it("never flags a day when there is no budget", () => {
    const daily: DailySeries = { lengthDays: 30, points: [point(1, 5000)], projectedRunOutDay: null };
    expect(dailySpend(daily, 0)[0].over).toBe(false);
  });
});

describe("dailyBudget", () => {
  it("splits what is left after fixed costs and the goal evenly over the cycle", () => {
    expect(dailyBudget(1_212_000, 612_000, 0, 30)).toBe(20_000);
    expect(dailyBudget(100_000, 150_000, 0, 30)).toBe(0);
    expect(dailyBudget(100_000, 0, 0, 0)).toBe(0);
  });
});

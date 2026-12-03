import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { Piasters } from "@masroof/domain/types";
import type { CyclePoint, DailySeries } from "@masroof/domain/series";
import { shortDate, type Lang } from "./i18n";

/*
 * Pure mappers from the dashboard DTO to chart rows. Values stay in piasters; the charts scale
 * only for axis geometry and format every label through @masroof/domain/money.
 */

export type SpendPoint = {
  day: number;
  /** Cumulative spend; null after today so the area stops there. */
  spend: number | null;
  income: number;
  /** Dashed tail from today to the run-out day at the current daily pace; otherwise null. */
  projected: number | null;
};

export function spendVsIncome(daily: DailySeries, income: Piasters): SpendPoint[] {
  const { points, lengthDays, projectedRunOutDay } = daily;
  const last = points.at(-1);
  const out: SpendPoint[] = [];
  for (let day = 1; day <= lengthDays; day++) {
    const p = points[day - 1];
    let projected: number | null = null;
    if (last && projectedRunOutDay !== null && day >= last.day && day <= projectedRunOutDay) {
      projected = last.spendTotal + Math.round((last.spendVariable * (day - last.day)) / last.day);
    }
    out.push({ day, spend: p ? p.spendTotal : null, income, projected });
  }
  return out;
}

export type CycleBar = { label: string; fixed: Piasters; variable: Piasters; current: boolean };

export function cycleBars(history: CyclePoint[], lang: Lang): CycleBar[] {
  return history.map((h) => ({ label: shortDate(h.start, lang), fixed: h.fixed, variable: h.variable, current: h.current }));
}

export type CategoryBar = { key: string; label: string; total: Piasters; other?: true };

/** Largest first; the fixed and variable rows of one category merge; past `max` bars the rest fold into "other". */
export function categoryBars(totals: CategoryTotal[], lang: Lang, max = 6): CategoryBar[] {
  const merged = new Map<string, CategoryBar>();
  for (const t of totals) {
    const cur = merged.get(t.key);
    if (cur) cur.total += t.total;
    else merged.set(t.key, { key: t.key, label: lang === "ar" ? t.nameAr : t.nameEn, total: t.total });
  }
  const sorted = [...merged.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max).reduce((s, b) => s + b.total, 0);
  return [...sorted.slice(0, max), { key: "other", label: "", total: rest, other: true }];
}

export type DayBar = { day: number; spend: Piasters; over: boolean };

/**
 * Variable spending on each day so far (the series is cumulative, so each day is its difference from
 * the day before), flagged where it went past `budget`, the even daily share of what the cycle leaves
 * after fixed costs and the goal.
 */
export function dailySpend(daily: DailySeries, budget: Piasters): DayBar[] {
  return daily.points.map((p, i) => {
    const spend = Math.max(0, p.spendVariable - (i > 0 ? daily.points[i - 1].spendVariable : 0));
    return { day: p.day, spend, over: budget > 0 && spend > budget };
  });
}

/** The even daily share of the cycle's money after fixed costs and the goal; 0 when nothing is left. */
export function dailyBudget(income: Piasters, fixed: Piasters, goal: Piasters, lengthDays: number): Piasters {
  return lengthDays > 0 ? Math.max(0, Math.floor((income - fixed - goal) / lengthDays)) : 0;
}

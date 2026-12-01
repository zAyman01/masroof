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

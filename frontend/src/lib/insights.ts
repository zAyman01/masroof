import type { TargetKind } from "@/services/coach";
import type { Finding } from "@masroof/domain/finding";
import { formatMoney } from "@masroof/domain/money";
import type { Piasters } from "@masroof/domain/types";
import { isolate, textDir } from "./bidi";
import { localDigits, type Dict, type Lang } from "./i18n";

const DAYS_PER_WEEK = 7;

/**
 * Replaces `{name}` slots; unknown slots stay as they are. A value written in the other direction
 * from the template (an English merchant in an Arabic sentence) is bidi-isolated so it reads in order.
 */
export function fill(template: string, vars: Record<string, string>): string {
  // The slot names are Latin; the sentence's own letters decide its direction.
  const dir = textDir(template.replace(/\{\w+\}/g, ""), "ltr");
  return template.replace(/\{(\w+)\}/g, (all, name: string) => (Object.hasOwn(vars, name) ? isolate(vars[name], dir) : all));
}

/** The series key of a finding key `${type}:${seriesKey}:${cycleStart}` (a category key or merchant). */
export function findingSubject(key: string): string {
  const parts = key.split(":");
  return parts.length >= 3 ? parts.slice(1, -1).join(":") : (parts[1] ?? "");
}

/** A 0..1 share as a whole percent, for display only. */
export function sharePct(share: number): number {
  return Math.round(share * 100);
}

/** A weekly allowance at today's safe-to-spend pace; null when nothing is safe to spend. */
export function weeklySuggestion(safePerDay: Piasters): Piasters | null {
  return safePerDay > 0 ? safePerDay * DAYS_PER_WEEK : null;
}

/** What accepting a finding creates: the target kind, its category, and a suggested amount (editable). */
export type AcceptSpec = { kind: TargetKind; categoryId?: number; suggested: Piasters | null };

/**
 * Target for an accepted finding.
 * - CategoryTrend: cap the category at its usual (median) spend.
 * - FixedDrift with a reduce card: cap the category at its earliest amount; with a review card: bill review.
 * - PriceIncrease, CommitmentRatio: bill review (no amount).
 * - SmallPurchaseCluster, PaydayFrontLoading, BurnRate (and an unknown category): weekly allowance.
 */
export function acceptSpecFor(
  f: Finding,
  ctx: { categoryIdByKey: Record<string, number>; weekly: Piasters | null },
): AcceptSpec {
  const weekly: AcceptSpec = { kind: "weekly_allowance", suggested: ctx.weekly };
  const categoryId = Object.hasOwn(ctx.categoryIdByKey, findingSubject(f.key))
    ? ctx.categoryIdByKey[findingSubject(f.key)]
    : undefined;
  switch (f.type) {
    case "CategoryTrend":
      return categoryId === undefined ? weekly : { kind: "category_cap", categoryId, suggested: f.metrics.median ?? null };
    case "FixedDrift":
      if (f.card === "reduce" && categoryId !== undefined) {
        return { kind: "category_cap", categoryId, suggested: f.metrics.earliest ?? null };
      }
      return { kind: "bill_review", suggested: null };
    case "PriceIncrease":
    case "CommitmentRatio":
      return { kind: "bill_review", suggested: null };
    default:
      return weekly;
  }
}

/**
 * A merchant key for display: Latin words title-cased ("home internet" -> "Home Internet"),
 * anything else (Arabic, digits) left as it is.
 */
export function displayMerchant(merchant: string): string {
  return merchant.replace(/(^|\s)([a-z])/g, (_all, space: string, c: string) => space + c.toUpperCase());
}

type CategoryNames = Record<string, { nameAr: string; nameEn: string }>;

/** A small number (percent, count, day) in the language's digits; Arabic uses the Arabic decimal mark. */
function num(n: number, lang: Lang): string {
  const s = localDigits(n, lang);
  return lang === "ar" ? s.replace(".", "٫") : s;
}

/**
 * Title and one-line body for a finding, filled from its metrics (money through formatMoney).
 * `categories` is keyed by category key; the subject of FixedDrift / CategoryTrend is a category key,
 * of PriceIncrease a merchant.
 */
export function findingCopy(f: Finding, categories: CategoryNames, t: Dict, lang: Lang): { title: string; body: string } {
  const m = f.metrics;
  const money = (p: number | undefined) => formatMoney(Math.round(p ?? 0), lang);
  const subject = findingSubject(f.key);
  const cat = Object.hasOwn(categories, subject) ? categories[subject] : undefined;
  const category = cat ? (lang === "ar" ? cat.nameAr : cat.nameEn) : subject;
  const pct = (v: number | undefined) => num(v ?? 0, lang);
  const share = (v: number | undefined) => num(sharePct(v ?? 0), lang);
  const both = (title: string, body: string, vars: Record<string, string>) => ({ title: fill(title, vars), body: fill(body, vars) });
  switch (f.type) {
    case "FixedDrift":
      return both(t.fFixedDriftTitle, t.fFixedDriftBody, { category, earliest: money(m.earliest), latest: money(m.latest), pct: pct(m.risePct) });
    case "PriceIncrease":
      return both(t.fPriceIncreaseTitle, t.fPriceIncreaseBody, {
        merchant: displayMerchant(subject),
        previous: money(m.previousAmount),
        latest: money(m.lastAmount),
        pct: pct(m.stepPct),
      });
    case "PaydayFrontLoading":
      return both(t.fPaydayTitle, t.fPaydayBody, { pct: share(m.firstWeekShare) });
    case "CommitmentRatio":
      return both(t.fCommitmentTitle, t.fCommitmentBody, { pct: share(m.ratio), fixed: money(m.fixed), income: money(m.income) });
    case "SmallPurchaseCluster":
      return both(t.fSmallTitle, t.fSmallBody, { count: num(m.count ?? 0, lang), total: money(m.total), pct: share(m.share) });
    case "CategoryTrend":
      return both(t.fTrendTitle, t.fTrendBody, { category, latest: money(m.latest), median: money(m.median), pct: pct(m.risePct) });
    case "BurnRate":
      return both(t.fBurnTitle, t.fBurnBody, {
        day: num(m.runOutDay ?? 0, lang),
        length: num(m.lengthDays ?? 0, lang),
        spent: money(m.variableSpent),
        remaining: money(m.remaining),
      });
  }
}

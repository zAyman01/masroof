import { redirect } from "next/navigation";
import { HourglassIcon, RepeatIcon } from "lucide-react";
import { FindingCard, type FindingView } from "@/components/FindingCard";
import { getDb } from "@/db/client";
import type { Target } from "@/db/repo";
import { safeToSpend } from "@/domain/formulas";
import { formatMoney } from "@/domain/money";
import { detectRecurring } from "@/domain/recurring";
import { catName } from "@/lib/category-options";
import { progressPct } from "@/lib/goals";
import { localDigits, dict, type Dict, type Lang } from "@/lib/i18n";
import { acceptSpecFor, displayMerchant, fill, findingCopy, weeklySuggestion } from "@/lib/insights";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";
import { cn } from "@/lib/utils";
import { getFindings, type TargetProgress } from "@/services/coach";
import { buildSnapshot } from "@/services/ledger";

export const dynamic = "force-dynamic";

function targetLabel(target: Target, t: Dict, categoryName: string | null): string {
  switch (target.kind) {
    case "weekly_allowance":
      return t.targetWeekly;
    case "category_cap":
      return fill(t.targetCap, { category: categoryName ?? "" });
    case "bill_review":
      return t.targetBill;
    case "goal_boost":
      return t.targetGoalBoost;
  }
}

function TargetRow({ label, progress, t, lang }: { label: string; progress: TargetProgress | null; t: Dict; lang: Lang }) {
  if (!progress) {
    return (
      <div className="space-y-1">
        <p className="font-medium">{label}</p>
        <p className="text-sm text-muted-foreground">{t.targetNoProgress}</p>
      </div>
    );
  }
  const pct = progressPct(progress.spent, progress.limit);
  const over = progress.spent > progress.limit;
  const text = fill(t.targetSpentOf, { spent: formatMoney(progress.spent, lang), limit: formatMoney(progress.limit, lang) });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-medium">{label}</p>
        <p className={cn("num text-sm", over ? "font-semibold text-over" : "text-muted-foreground")}>{text}</p>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={`${label}: ${text}`}
        className="h-2 overflow-hidden rounded-full bg-secondary"
      >
        <div className={cn("h-full rounded-full", over ? "bg-over" : "bg-variable")} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">{progress.basis === "week" ? t.targetBasisWeek : t.targetBasisCycle}</p>
    </div>
  );
}

export default function InsightsPage() {
  const profile = loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const db = getDb();
  const today = todayCairo();
  const coach = getFindings(db, profile.id, today);
  const s = buildSnapshot(db, profile.id, today);
  const categories = Object.values(s.categories);
  const byKey = Object.fromEntries(categories.map((c) => [c.key, c]));
  const categoryIdByKey = Object.fromEntries(categories.map((c) => [c.key, c.id]));
  const weekly = weeklySuggestion(safeToSpend(s).safePerDay);

  const findings: FindingView[] = coach.findings.map((f) => {
    const accept = acceptSpecFor(f, { categoryIdByKey, weekly });
    const cat = accept.categoryId !== undefined ? s.categories[accept.categoryId] : undefined;
    return {
      key: f.key,
      ...findingCopy(f, byKey, t, lang),
      impact: f.impact,
      impactType: f.impactType,
      confidence: f.confidence,
      card: f.card,
      evidenceIds: f.evidenceIds,
      accept,
      categoryName: cat ? catName(cat, lang) : null,
    };
  });
  const subscriptions = detectRecurring(s);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.insightsTitle}</h1>
        <p className="max-w-prose text-sm text-muted-foreground">{t.insightsIntro}</p>
      </header>

      <section aria-labelledby="findings-title" className="space-y-4">
        <h2 id="findings-title" className="sr-only">
          {t.findingsHeading}
        </h2>
        {coach.suppressed ? (
          <div className="flex gap-3 rounded-2xl bg-paper p-5 ring-1 ring-border">
            <HourglassIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <div className="space-y-1">
              <p className="font-semibold">{t.insightsNotEnough}</p>
              <p className="text-sm text-muted-foreground">{t.insightsNotEnoughHint}</p>
            </div>
          </div>
        ) : findings.length === 0 ? (
          <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground ring-1 ring-border">{t.insightsNone}</p>
        ) : (
          <ol className="space-y-4">
            {findings.map((f) => (
              <li key={f.key}>
                <FindingCard f={f} t={t} lang={lang} />
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="targets-title" className="space-y-3">
        <h2 id="targets-title" className="text-base font-semibold">
          {t.targetsTitle}
        </h2>
        {coach.targets.length === 0 ? (
          <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground ring-1 ring-border">{t.targetsEmpty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl bg-card ring-1 ring-border">
            {coach.targets.map(({ target, progress }) => {
              const cat = target.categoryId !== null ? s.categories[target.categoryId] : undefined;
              return (
                <li key={target.id} className="px-4 py-4">
                  <TargetRow label={targetLabel(target, t, cat ? catName(cat, lang) : null)} progress={progress} t={t} lang={lang} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="subs-title" className="space-y-3">
        <h2 id="subs-title" className="text-base font-semibold">
          {t.subsTitle}
        </h2>
        {subscriptions.length === 0 ? (
          <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground ring-1 ring-border">{t.subsEmpty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl bg-card ring-1 ring-border">
            {subscriptions.map((r) => {
              const pct = r.priceChangePct;
              const pctText = pct === null ? null : localDigits(Math.abs(pct), lang).replace(".", lang === "ar" ? "٫" : ".");
              return (
                <li key={r.seriesKey} className="flex items-center gap-3 px-4 py-3">
                  <RepeatIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate font-medium">
                      {displayMerchant(r.merchantNorm)}
                    </p>
                    <p className="num text-xs text-muted-foreground">{fill(t.subsCharges, { n: localDigits(r.amounts.length, lang) })}</p>
                  </div>
                  {pct !== null && pct !== 0 && (
                    <span
                      className={cn(
                        "num shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                        pct > 0 ? "bg-flag-soft text-flag" : "bg-primary/10 text-primary",
                      )}
                    >
                      {fill(pct > 0 ? t.subsUp : t.subsDown, { pct: pctText ?? "" })}
                    </span>
                  )}
                  <span className="num shrink-0 font-semibold">{formatMoney(r.lastAmount, lang)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

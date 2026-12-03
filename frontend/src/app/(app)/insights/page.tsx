import { Settle } from "@/components/motion/Settle";
import { redirect } from "next/navigation";
import { HourglassIcon, RepeatIcon } from "lucide-react";
import { FindingCard, type FindingView } from "@/components/FindingCard";
import type { TargetProgress } from "@/services/coach";
import type { Target } from "@/services/coach";
import { formatMoney } from "@masroof/domain/money";
import type { Category } from "@masroof/domain/types";
import type { Finding } from "@masroof/domain/finding";
import { catName } from "@/lib/category-options";
import { progressPct } from "@/lib/goals";
import { localDigits, dict, type Dict, type Lang } from "@/lib/i18n";
import { acceptSpecFor, displayMerchant, fill, findingCopy, weeklySuggestion } from "@/lib/insights";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";
import { cn } from "@/lib/utils";
import { backendFetch } from "@/lib/backend";

export const dynamic = "force-dynamic";

type InsightsDto = {
  suppressed: boolean;
  findings: Finding[];
  targets: Array<{ target: Target; progress: TargetProgress | null }>;
  categories: Category[];
  safePerDay: number;
  recurring: Array<{ seriesKey: string; merchantNorm: string; amounts: number[]; lastAmount: number; priceChangePct: number | null; evidenceIds: number[] }>;
};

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
        <p className="text-sm text-ink-2">{t.targetNoProgress}</p>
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
        <p className={cn("num text-sm", over ? "font-semibold text-stamp" : "text-ink-2")}>{text}</p>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={`${label}: ${text}`}
        className="h-2 overflow-hidden rounded-full bg-paper-2"
      >
        <div className={cn("h-full rounded-full", over ? "bg-stamp" : "bg-green")} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-ink-2">{progress.basis === "week" ? t.targetBasisWeek : t.targetBasisCycle}</p>
    </div>
  );
}

export default async function InsightsPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const today = todayCairo();
  const coach = await backendFetch<InsightsDto>(`/api/insights?today=${today}`);
  const categories = coach.categories;
  const categoriesById = Object.fromEntries(categories.map((c) => [c.id, c]));
  const byKey = Object.fromEntries(categories.map((c) => [c.key, c]));
  const categoryIdByKey = Object.fromEntries(categories.map((c) => [c.key, c.id]));
  const weekly = weeklySuggestion(coach.safePerDay);

  const findings: FindingView[] = coach.findings.map((f) => {
    const accept = acceptSpecFor(f, { categoryIdByKey, weekly });
    const cat = accept.categoryId !== undefined ? categoriesById[accept.categoryId] : undefined;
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
  const subscriptions = coach.recurring;

  return (
    <div className="space-y-8">
      <header className="page-head">
        <h1 className="page-title">{t.insightsTitle}</h1>
        <p className="page-subtitle">{t.insightsIntro}</p>
      </header>

      <section aria-labelledby="findings-title" className="space-y-4">
        <h2 id="findings-title" className="sr-only">
          {t.findingsHeading}
        </h2>
        {coach.suppressed ? (
          <div className="flex gap-3 rounded-sm bg-note p-5 text-note-ink shadow-[var(--shadow-1)]">
            <HourglassIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div className="space-y-1">
              <p className="font-semibold">{t.insightsNotEnough}</p>
              <p className="text-sm">{t.insightsNotEnoughHint}</p>
            </div>
          </div>
        ) : findings.length === 0 ? (
          <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.insightsNone}</p>
        ) : (
          <ol className="space-y-4">
            {findings.map((f, i) => (
              <Settle as="li" inView i={i % 3} key={f.key}>
                <FindingCard f={f} t={t} lang={lang} />
              </Settle>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="targets-title" className="space-y-3">
        <h2 id="targets-title" className="kicker">
          {t.targetsTitle}
        </h2>
        {coach.targets.length === 0 ? (
          <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.targetsEmpty}</p>
        ) : (
          <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-rule bg-paper-2/35">
            {coach.targets.map(({ target, progress }) => {
              const cat = target.categoryId !== null ? categoriesById[target.categoryId] : undefined;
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
        <h2 id="subs-title" className="kicker">
          {t.subsTitle}
        </h2>
        {subscriptions.length === 0 ? (
          <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.subsEmpty}</p>
        ) : (
          <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-rule bg-paper-2/35">
            {subscriptions.map((r) => {
              const pct = r.priceChangePct;
              const pctText = pct === null ? null : localDigits(Math.abs(pct), lang).replace(".", lang === "ar" ? "٫" : ".");
              return (
                <li key={r.seriesKey} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3.5 transition-colors hover:bg-paper-2/80 sm:flex-nowrap">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-green-soft/80 text-green">
                    <RepeatIcon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate font-semibold text-ink">
                      {displayMerchant(r.merchantNorm)}
                    </p>
                    <p className="num text-xs text-ink-2">{fill(t.subsCharges, { n: localDigits(r.amounts.length, lang) })}</p>
                  </div>
                  {pct !== null && pct !== 0 && (
                    <span
                      className={cn(
                        "num shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                        pct > 0 ? "bg-note text-note-ink" : "bg-green-soft text-green",
                      )}
                    >
                      {fill(pct > 0 ? t.subsUp : t.subsDown, { pct: pctText ?? "" })}
                    </span>
                  )}
                  <span className="num shrink-0 text-base font-bold text-ink">{formatMoney(r.lastAmount, lang)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

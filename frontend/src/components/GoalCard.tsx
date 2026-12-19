import { CalendarIcon } from "lucide-react";
import { formatMoney } from "@masroof/domain/money";
import { ContributeForm } from "@/components/goals/ContributeForm";
import { catName } from "@/lib/category-options";
import { monthsToTarget, progressPct } from "@/lib/goals";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ChannelOverviewGoal } from "@/lib/channels";
import type { GoalView } from "@/services/goals";

/** D/M/YYYY in the language's digits. */
function longDate(date: string, lang: Lang): string {
  const [y, m, d] = date.split("-");
  return localDigits(`${Number(d)}/${Number(m)}/${y}`, lang);
}

/**
 * One goal: saved vs target, then the SPEC §8 plan (required per month, feasibility against the mean
 * surplus, and the options when it does not fit). Feasibility `unknown` says there is not enough
 * history yet. A goal without a date shows how long its monthly amount takes instead.
 *
 * `need` is the same goal as the channels aggregate sees it: what is still needed each month and
 * the Savings channel its saved amount is claimed from.
 */
export function GoalCard({
  goal,
  need,
  unattributed,
  t,
  lang,
}: {
  goal: GoalView;
  need?: ChannelOverviewGoal;
  unattributed: number;
  t: Dict;
  lang: Lang;
}) {
  const money = (p: number) => formatMoney(p, lang);
  const pct = progressPct(goal.saved, goal.target);
  const plan = goal.plan;
  const reached = goal.saved >= goal.target;
  const remaining = need?.remaining ?? Math.max(0, goal.target - goal.saved);
  const neededPerMonth = need?.neededPerMonth ?? plan?.required ?? goal.monthlyContribution;

  let verdict: { tone: "ok" | "no" | "unknown"; text: string } | null = null;
  if (plan && !reached) {
    if (plan.feasible === "unknown") verdict = { tone: "unknown", text: t.goalFeasibleUnknown };
    else if (plan.feasible) {
      verdict = { tone: "ok", text: plan.meanSurplus === null ? "" : fill(t.goalFeasibleYes, { amount: money(plan.meanSurplus) }) };
    } else verdict = { tone: "no", text: fill(t.goalFeasibleNo, { amount: money(plan.meanSurplus ?? 0) }) };
  }

  const options: string[] = [];
  if (plan && plan.feasible === false) {
    if (plan.extendToMonths !== null) options.push(fill(t.goalOptExtend, { n: localDigits(plan.extendToMonths, lang) }));
    if (plan.freeNeeded !== null) options.push(fill(t.goalOptFree, { amount: money(plan.freeNeeded) }));
    for (const c of plan.cutFrom) {
      options.push(fill(t.goalOptCut, { category: catName(c, lang), amount: money(c.amount) }));
    }
  }

  const eta = goal.deadline === null ? monthsToTarget(goal.target, goal.saved, goal.monthlyContribution) : null;

  return (
    <article className="space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 dir="auto" className="min-w-0 break-words font-display text-2xl font-bold">{goal.name}</h3>
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          <CalendarIcon className="size-4" aria-hidden />
          {goal.deadline ? <span className="num">{fill(t.goalBy, { date: longDate(goal.deadline, lang) })}</span> : t.goalNoDeadline}
        </p>
      </header>

      <SavingsTube pct={pct} label={fill(t.goalRingLabel, { pct: localDigits(pct, lang) })} reached={reached} reachedText={t.goalReached} />
      <p className="num flex flex-wrap items-baseline gap-x-2 text-ink-2">
        <span className="font-hand text-2xl text-green">{money(goal.saved)}</span>
        <span>{fill(t.goalSavedOf, { saved: "", target: money(goal.target) }).trim()}</span>
      </p>

      <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <div className="grid gap-0.5">
          <span className="text-sm text-ink-2">{t.goalRemainingLabel}</span>
          <span className="num font-display text-2xl font-bold">{money(remaining)}</span>
        </div>
        <div className="grid gap-0.5">
          <span className="text-sm text-ink-2">{t.goalNeedPerMonth}</span>
          <span className="num font-hand text-2xl text-green">{money(neededPerMonth)}</span>
        </div>
      </div>

      {need?.savingsChannelName && (
        <p className="font-hand text-lg text-ink-2">
          {t.goalFundingChannel}: <bdi>{need.savingsChannelName}</bdi>
          {need.savingsChannelArchived && <span className="ms-2 font-sans text-sm font-medium text-destructive">{t.goalArchivedChannel}</span>}
        </p>
      )}

      {plan && !reached && (
        <div className="space-y-3">
          {verdict && verdict.text && (
              <p
                className={cn(
                  "font-hand text-xl leading-snug",
                  verdict.tone === "ok" && "text-green",
                  verdict.tone === "no" && "w-fit -rotate-[0.6deg] bg-note px-3 py-1.5 text-note-ink shadow-[var(--shadow-1)]",
                  verdict.tone === "unknown" && "text-ink-2",
                )}
              >
                {verdict.text}
              </p>
            )}
            {options.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="kicker text-base">{t.goalOptions}</h4>
                <ul className="space-y-1 text-sm">
                  {options.map((o) => (
                    <li key={o} className="flex gap-2">
                      <span aria-hidden className="mt-[0.7em] h-0.5 w-2.5 shrink-0 rounded-full bg-ink-2" />
                      <span className="num">{o}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </div>
      )}

      {!plan && !reached && (
        <p className="num font-hand text-xl text-ink-2">
          {eta !== null
            ? fill(t.goalNoDeadlineEta, { amount: money(goal.monthlyContribution), n: localDigits(eta, lang) })
            : t.goalNoDeadlineNoEta}
        </p>
      )}

      {need && need.savingsChannelId !== null && (
        <ContributeForm
          t={t}
          lang={lang}
          goalId={goal.id}
          goalName={goal.name}
          remaining={remaining}
          savingsChannelName={need.savingsChannelName}
          archived={need.savingsChannelArchived}
          unattributed={unattributed}
        />
      )}
    </article>
  );
}

/**
 * The goal as a savings tube drawn in the margin of a notebook: a pen outline, hatched in green up to
 * what is saved, with pencil ticks at each quarter. It fills from the inline-start edge, the way the
 * page reads. An image with a text label; the amounts under it carry the exact values.
 */
function SavingsTube({ pct, label, reached, reachedText }: { pct: number; label: string; reached: boolean; reachedText: string }) {
  return (
    <div className="group solid-on-hover relative pb-3">
      <div role="img" aria-label={label} className="drawn relative h-7 rounded-full border-2 border-ink/80 p-[3px] transition-[border-color,filter] duration-200 group-hover:border-ink">
        <div className="goal-fill hatch h-full rounded-full text-green transition-[background-color] duration-200 group-hover:bg-green group-hover:[background-image:none]" style={{ inlineSize: `${Math.max(pct, 2)}%` }} />
        {[25, 50, 75].map((q) => (
          <span key={q} aria-hidden className="absolute -bottom-3 h-2 w-px bg-pencil" style={{ insetInlineStart: `${q}%` }} />
        ))}
      </div>
      {reached && <span className="stamp absolute -top-9 end-2 rotate-[-6deg] bg-paper text-base">{reachedText}</span>}
    </div>
  );
}

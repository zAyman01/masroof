import { CalendarIcon } from "lucide-react";
import { ProgressRing } from "@/components/ProgressRing";
import { formatMoney } from "@masroof/domain/money";
import { catName } from "@/lib/category-options";
import { monthsToTarget, progressPct } from "@/lib/goals";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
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
 */
export function GoalCard({ goal, t, lang }: { goal: GoalView; t: Dict; lang: Lang }) {
  const money = (p: number) => formatMoney(p, lang);
  const pct = progressPct(goal.saved, goal.target);
  const plan = goal.plan;
  const reached = goal.saved >= goal.target;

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
    <article className="sheet ruled pad-margin space-y-4 py-5 pe-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-display text-2xl font-bold">{goal.name}</h3>
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          <CalendarIcon className="size-4" aria-hidden />
          {goal.deadline ? <span className="num">{fill(t.goalBy, { date: longDate(goal.deadline, lang) })}</span> : t.goalNoDeadline}
        </p>
      </header>

      <div className="flex items-center gap-4">
        <ProgressRing pct={pct} label={fill(t.goalRingLabel, { pct: localDigits(pct, lang) })} />
        <p className="num text-sm text-ink-2">
          {fill(t.goalSavedOf, { saved: money(goal.saved), target: money(goal.target) })}
        </p>
      </div>

      {reached && <p className="font-hand text-2xl text-green">{t.goalReached}</p>}

      {plan && !reached && (
        <div className="space-y-3 border-t border-rule pt-4">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-sm text-ink-2">{t.goalRequired}</span>
            <span className="num font-display text-3xl font-bold">{money(plan.required)}</span>
          </div>
          {verdict && verdict.text && (
            <p
              className={cn(
                "border-s-[3px] px-3 py-1.5 text-sm",
                verdict.tone === "ok" && "border-green text-green",
                verdict.tone === "no" && "border-amber bg-note text-note-ink",
                verdict.tone === "unknown" && "border-rule text-ink-2",
              )}
            >
              {verdict.text}
            </p>
          )}
          {options.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold">{t.goalOptions}</h4>
              <ul className="space-y-1.5 text-sm">
                {options.map((o) => (
                  <li key={o} className="flex gap-2">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-amber" />
                    <span className="num">{o}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!plan && !reached && (
        <p className="num border-t border-rule pt-4 text-sm text-ink-2">
          {eta !== null
            ? fill(t.goalNoDeadlineEta, { amount: money(goal.monthlyContribution), n: localDigits(eta, lang) })
            : t.goalNoDeadlineNoEta}
        </p>
      )}
    </article>
  );
}

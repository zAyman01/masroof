import type { Config } from "../config";
import { daysElapsed } from "../cycle";
import { confidenceFor, MAX_EVIDENCE, type Detector, type Finding } from "../finding";
import { safeToSpend } from "../formulas";
import type { LedgerSnapshot } from "../snapshot";

/**
 * SPEC §9 BurnRate. The only detector that reads the CURRENT cycle. At the current pace
 * (variable spent / days elapsed) the money left for variable spending (income - fixed - goal -
 * spent so far) lasts a number of further days; run-out day = days elapsed + that, floored, or
 * days elapsed if nothing is left. Fires when the run-out day is before the cycle's last day.
 * No variable spend yet: no finding. Impact is null (a risk about timing, not a saving).
 * The key uses the current cycle's start. Still needs `minCycles` completed cycles of history.
 */
export const burnRate: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed") return [];

  const spent = safeToSpend(s);
  const variableSpent = spent.variable;
  const elapsed = daysElapsed(s.today, s.current.cycle);
  if (variableSpent <= 0 || elapsed <= 0) return [];

  const remaining = spent.income - spent.fixed - spent.goal - variableSpent;
  // floor(remaining / (variableSpent / elapsed)), in integers.
  const moreDays = remaining > 0 ? Math.floor((remaining * elapsed) / variableSpent) : 0;
  const runOutDay = elapsed + moreDays;
  const { lengthDays } = s.current.cycle;
  if (runOutDay >= lengthDays) return [];

  return [
    {
      key: `BurnRate:pace:${s.current.cycle.start}`,
      type: "BurnRate",
      evidenceIds: s.current.txns
        .filter((t) => t.type === "expense" && t.nature === "variable")
        .map((t) => t.id)
        .slice(0, MAX_EVIDENCE),
      metrics: { runOutDay, lengthDays, daysElapsed: elapsed, variableSpent, remaining },
      impact: null,
      impactType: "risk",
      confidence,
      card: "reduce",
    },
  ];
};

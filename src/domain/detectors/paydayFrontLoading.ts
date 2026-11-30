import type { Config } from "../config";
import { confidenceFor, type Detector, type Finding } from "../finding";
import type { LedgerSnapshot } from "../snapshot";

const MS_PER_DAY = 86_400_000;
/** Float guard for exact-boundary comparisons. */
const EPS = 1e-9;
/** Max evidence ids on one finding. */
const MAX_EVIDENCE = 50;

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);

/**
 * SPEC §9 PaydayFrontLoading. Per completed cycle, the share of variable-nature expense amount
 * spent in the first `earlyDays` days (date - cycle.start < earlyDays). Cycles with no variable
 * spend have no share and are left out of the mean. Fires when the mean share is at least
 * max(multiplier x earlyDays / mean cycle length, minShare). Timing finding: impact is null.
 * Evidence is the first-week variable expenses of the most recent completed cycle that has any (capped).
 */
export const paydayFrontLoading: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed") return [];
  const { earlyDays, multiplier, minShare } = cfg.paydayFrontLoading;

  const shares: number[] = [];
  for (const c of s.past) {
    let total = 0;
    let early = 0;
    for (const t of c.txns) {
      if (t.type !== "expense" || t.nature !== "variable") continue;
      total += t.amount;
      if (daysBetween(c.cycle.start, t.date) < earlyDays) early += t.amount;
    }
    if (total > 0) shares.push(early / total);
  }
  if (shares.length === 0) return [];

  const mean = shares.reduce((a, b) => a + b, 0) / shares.length;
  const meanLength = s.past.reduce((a, c) => a + c.cycle.lengthDays, 0) / s.past.length;
  const threshold = Math.max((multiplier * earlyDays) / meanLength, minShare);
  if (mean < threshold - EPS) return [];

  const latest = s.past[0];
  const firstWeek = (c: (typeof s.past)[number]) =>
    c.txns.filter((t) => t.type === "expense" && t.nature === "variable" && daysBetween(c.cycle.start, t.date) < earlyDays);
  // Most recent completed cycle that has first-week variable spend: never empty (the mean is > 0 only if one exists).
  const evidenceCycle = s.past.find((c) => firstWeek(c).length > 0);
  if (!evidenceCycle) return [];
  const evidenceIds = firstWeek(evidenceCycle)
    .map((t) => t.id)
    .slice(0, MAX_EVIDENCE);

  return [
    {
      key: `PaydayFrontLoading:variable:${latest.cycle.start}`,
      type: "PaydayFrontLoading",
      evidenceIds,
      metrics: { firstWeekShare: mean, threshold, cycles: shares.length },
      impact: null,
      impactType: "timing",
      confidence,
      card: "reduce",
    },
  ];
};

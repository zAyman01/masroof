import type { Config } from "../config";
import { confidenceFor, MAX_EVIDENCE, type Detector, type Finding } from "../finding";
import { fixedTotal } from "../formulas";
import { divRoundHalfUp } from "../money";
import type { LedgerSnapshot } from "../snapshot";

/** Float guard for exact-boundary comparisons (e.g. a ratio of exactly 50%). */
const EPS = 1e-9;
const PERMILLE = 1000;

/**
 * SPEC §9 CommitmentRatio. For the latest completed cycle, fixed / income where fixed is the
 * same per-category max(expected, actual) total safe-to-spend uses (`fixedTotal`) and income is
 * the salary on the profile. Fires when the ratio is above `maxRatio`. Impact is the fixed amount
 * above `maxRatio x income`, rounded half up. Always a `review` card: fixed costs are not "cut" here.
 */
export const commitmentRatio: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed" || s.salary <= 0) return [];

  const latest = s.past[0];
  const fixed = fixedTotal(s, latest.txns, latest.cycle);
  const ratio = fixed / s.salary;
  if (ratio <= cfg.commitmentRatio.maxRatio + EPS) return [];

  const permille = Math.round(cfg.commitmentRatio.maxRatio * PERMILLE);
  return [
    {
      key: `CommitmentRatio:fixed:${latest.cycle.start}`,
      type: "CommitmentRatio",
      evidenceIds: latest.txns
        .filter((t) => t.type === "expense" && t.nature === "fixed")
        .map((t) => t.id)
        .slice(0, MAX_EVIDENCE),
      metrics: { ratio, fixed, income: s.salary },
      impact: divRoundHalfUp(fixed * PERMILLE - permille * s.salary, PERMILLE),
      impactType: "risk",
      confidence,
      card: "review",
    },
  ];
};

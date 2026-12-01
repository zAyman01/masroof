import type { Config } from "../config";
import { confidenceFor, MAX_EVIDENCE, type Detector, type Finding } from "../finding";
import type { LedgerSnapshot } from "../snapshot";

/** Float guard for exact-boundary comparisons. */
const EPS = 1e-9;

/**
 * SPEC §9 SmallPurchaseCluster. In the latest completed cycle, variable-nature expenses strictly
 * under `smallPurchaseMax` are "small". Fires when there are at least `minCount` of them and
 * together they are at least `minShare` of that cycle's variable spend. Impact is the small
 * total (monthly piasters), a saving.
 */
export const smallPurchaseCluster: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed") return [];

  const latest = s.past[0];
  const variable = latest.txns.filter((t) => t.type === "expense" && t.nature === "variable");
  const variableTotal = variable.reduce((a, t) => a + t.amount, 0);
  const small = variable.filter((t) => t.amount < cfg.smallPurchaseMax);
  const total = small.reduce((a, t) => a + t.amount, 0);
  const { minCount, minShare } = cfg.smallPurchaseCluster;
  if (small.length < minCount || variableTotal <= 0 || total / variableTotal < minShare - EPS) return [];

  return [
    {
      key: `SmallPurchaseCluster:small:${latest.cycle.start}`,
      type: "SmallPurchaseCluster",
      evidenceIds: small.map((t) => t.id).slice(0, MAX_EVIDENCE),
      metrics: { count: small.length, total, share: total / variableTotal },
      impact: total,
      impactType: "saving",
      confidence,
      card: "reduce",
    },
  ];
};

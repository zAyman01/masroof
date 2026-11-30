import type { Config } from "../config";
import { confidenceFor, MAX_EVIDENCE, type Detector, type Finding } from "../finding";
import { divRoundHalfUp } from "../money";
import { doubleMedian } from "../recurring";
import type { LedgerSnapshot } from "../snapshot";

/** Float guard for exact-boundary comparisons (e.g. a rise of exactly 20%). */
const EPS = 1e-9;

/**
 * SPEC §9 CategoryTrend. Per variable-nature expense category, the latest completed cycle's total
 * against the median of the `trailingCycles` completed cycles before it (a missing cycle counts as
 * 0). Needs `trailingCycles + 1` completed cycles. Fires when the latest is at least `minRise`
 * above the median and at least `minRisePiasters` above it; a median of 0 (no history) is skipped.
 * Impact is the difference. Essential categories get a `review` card, others `reduce`.
 */
export const categoryTrend: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  const { trailingCycles, minRise, minRisePiasters } = cfg.categoryTrend;
  if (confidence === "suppressed" || s.past.length < trailingCycles + 1) return [];

  const window = s.past.slice(0, trailingCycles + 1); // [0] = latest, rest = trailing
  const perCategory = new Map<number, { totals: number[]; ids: number[] }>();
  window.forEach((c, idx) => {
    for (const t of c.txns) {
      if (t.type !== "expense" || t.nature !== "variable") continue;
      let e = perCategory.get(t.categoryId);
      if (!e) perCategory.set(t.categoryId, (e = { totals: new Array<number>(window.length).fill(0), ids: [] }));
      e.totals[idx] += t.amount;
      if (idx === 0) e.ids.push(t.id);
    }
  });

  const cycleStart = s.past[0].cycle.start;
  const out: Finding[] = [];
  for (const [categoryId, { totals, ids }] of perCategory) {
    const cat = s.categories[categoryId];
    if (!cat) continue;
    const latest = totals[0];
    const median2 = doubleMedian(totals.slice(1)); // 2 x median
    if (median2 <= 0) continue;
    const diff2 = 2 * latest - median2; // 2 x (latest - median)
    if (diff2 < 2 * minRisePiasters || diff2 < minRise * median2 - EPS) continue;
    out.push({
      key: `CategoryTrend:${cat.key}:${cycleStart}`,
      type: "CategoryTrend",
      evidenceIds: ids.slice(0, MAX_EVIDENCE),
      metrics: { latest, median: median2 / 2, risePct: divRoundHalfUp(diff2 * 1000, median2) / 10 },
      impact: divRoundHalfUp(diff2, 2),
      impactType: "saving",
      confidence,
      card: cat.essential ? "review" : "reduce",
    });
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
};

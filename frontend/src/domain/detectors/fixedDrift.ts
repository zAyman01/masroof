import type { Config } from "../config";
import { confidenceFor, type Detector, type Finding } from "../finding";
import { divRoundHalfUp } from "../money";
import type { LedgerSnapshot } from "../snapshot";

/** Float guard for exact-boundary comparisons (e.g. a rise of exactly 10%). */
const EPS = 1e-9;

/**
 * SPEC §9 FixedDrift. Per category, sum its fixed-nature expenses in each completed cycle.
 * Fires when the latest `risingCycles + 1` completed cycles rise strictly at every step and
 * the total rise is at least `minTotalRise`. A zero anywhere in the window skips the category.
 * Impact is the latest value minus the value `risingCycles` cycles earlier.
 */
export const fixedDrift: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  const steps = cfg.fixedDrift.risingCycles;
  if (confidence === "suppressed" || s.past.length < steps + 1) return [];

  // window[0] = oldest of the window ... window[steps] = latest completed cycle.
  const window = s.past.slice(0, steps + 1).reverse();
  const perCategory = new Map<number, { totals: number[]; ids: number[] }>();
  window.forEach((c, idx) => {
    for (const t of c.txns) {
      if (t.type !== "expense" || t.nature !== "fixed") continue;
      let e = perCategory.get(t.categoryId);
      if (!e) perCategory.set(t.categoryId, (e = { totals: new Array<number>(window.length).fill(0), ids: [] }));
      e.totals[idx] += t.amount;
      e.ids.push(t.id);
    }
  });

  const cycleStart = s.past[0].cycle.start;
  const out: Finding[] = [];
  for (const [categoryId, { totals, ids }] of perCategory) {
    const cat = s.categories[categoryId];
    if (!cat || totals.some((v) => v <= 0)) continue;
    if (!totals.every((v, i) => i === 0 || v > totals[i - 1])) continue;
    const first = totals[0];
    const last = totals[totals.length - 1];
    if ((last - first) / first < cfg.fixedDrift.minTotalRise - EPS) continue;
    out.push({
      key: `FixedDrift:${cat.key}:${cycleStart}`,
      type: "FixedDrift",
      evidenceIds: ids,
      metrics: { latest: last, earliest: first, risePct: divRoundHalfUp((last - first) * 1000, first) / 10 },
      impact: last - first,
      impactType: "risk",
      confidence,
      card: cat.essential ? "review" : "reduce",
    });
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
};

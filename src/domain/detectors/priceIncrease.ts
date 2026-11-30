import type { Config } from "../config";
import { confidenceFor, type Detector, type Finding } from "../finding";
import { divRoundHalfUp } from "../money";
import { detectRecurring } from "../recurring";
import type { LedgerSnapshot } from "../snapshot";
import type { Txn } from "../types";

/** Float guard for exact-boundary comparisons (e.g. a step of exactly 5%). */
const EPS = 1e-9;

/** Twice the median, so even-length medians stay integer. */
function doubleMedian(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] * 2 : s[mid - 1] + s[mid];
}

/**
 * SPEC §9 PriceIncrease. A recurring series (completed cycles only) whose earlier charges are
 * stable (every one within `stableMaxVariation` of their median) and whose latest charge is at
 * least `minStep` above that median. Impact is latest minus the earlier median, monthly.
 */
export const priceIncrease: Detector = (s: LedgerSnapshot, cfg: Config): Finding[] => {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed") return [];

  const completedOnly: LedgerSnapshot = { ...s, current: { cycle: s.current.cycle, txns: [] } };
  const byId = new Map<number, Txn>();
  for (const c of s.past) for (const t of c.txns) byId.set(t.id, t);

  const cycleStart = s.past[0].cycle.start;
  const out: Finding[] = [];
  for (const series of detectRecurring(completedOnly, cfg.recurring)) {
    const earlier = series.amounts.slice(0, -1);
    const med2 = doubleMedian(earlier);
    if (med2 <= 0) continue;
    const stable = earlier.every((a) => Math.abs(2 * a - med2) <= cfg.priceIncrease.stableMaxVariation * med2 + EPS);
    if (!stable) continue;
    const step2 = 2 * series.lastAmount - med2; // 2 x (latest - median)
    if (step2 <= 0 || step2 < cfg.priceIncrease.minStep * med2 - EPS) continue;

    const latestTxn = byId.get(series.evidenceIds[series.evidenceIds.length - 1]);
    const cat = latestTxn ? s.categories[latestTxn.categoryId] : undefined;
    const essential = cat ? cat.essential : (latestTxn?.essential ?? false);
    out.push({
      key: `PriceIncrease:${series.seriesKey}:${cycleStart}`,
      type: "PriceIncrease",
      evidenceIds: series.evidenceIds,
      metrics: {
        lastAmount: series.lastAmount,
        previousAmount: divRoundHalfUp(med2, 2),
        stepPct: divRoundHalfUp(step2 * 1000, med2) / 10,
      },
      impact: divRoundHalfUp(step2, 2),
      impactType: "saving",
      confidence,
      card: essential ? "review" : "reduce",
    });
  }
  return out;
};

import { CONFIG, type Config } from "./config";
import type { LedgerSnapshot } from "./snapshot";

/** All Pattern Coach detector names (SPEC §9). Only the core three are registered so far. */
export type DetectorType =
  | "FixedDrift"
  | "PriceIncrease"
  | "PaydayFrontLoading"
  | "CommitmentRatio"
  | "SmallPurchaseCluster"
  | "CategoryTrend"
  | "BurnRate";

export type Finding = {
  /** `${type}:${seriesKey}:${cycleStart}` */
  key: string;
  type: DetectorType;
  evidenceIds: number[];
  metrics: Record<string, number>;
  /** Monthly piasters; null when the finding is about timing. */
  impact: number | null;
  impactType: "saving" | "timing" | "risk";
  confidence: "medium" | "high";
  /** `review` for essential/fixed categories, never `reduce`. */
  card: "reduce" | "review";
};

export type Detector = (s: LedgerSnapshot, cfg: Config) => Finding[];

/** By completed cycles: below `minCycles` suppressed, below `highCycles` medium, else high. */
export function confidenceFor(s: LedgerSnapshot, cfg: Config["confidence"] = CONFIG.confidence): "suppressed" | "medium" | "high" {
  const n = s.past.length;
  if (n < cfg.minCycles) return "suppressed";
  return n >= cfg.highCycles ? "high" : "medium";
}

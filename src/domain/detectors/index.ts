import { CONFIG, type Config } from "../config";
import { confidenceFor, type Detector, type Finding } from "../finding";
import type { LedgerSnapshot } from "../snapshot";
import { burnRate } from "./burnRate";
import { categoryTrend } from "./categoryTrend";
import { commitmentRatio } from "./commitmentRatio";
import { fixedDrift } from "./fixedDrift";
import { paydayFrontLoading } from "./paydayFrontLoading";
import { priceIncrease } from "./priceIncrease";
import { smallPurchaseCluster } from "./smallPurchaseCluster";

/** Every SPEC §9 detector. Order is the ranking tie-break for findings without an impact. */
export const DETECTORS: Detector[] = [
  fixedDrift,
  priceIncrease,
  paydayFrontLoading,
  commitmentRatio,
  smallPurchaseCluster,
  categoryTrend,
  burnRate,
];

/** Runs every detector. Fewer than `confidence.minCycles` completed cycles: no findings. */
export function runDetectors(s: LedgerSnapshot, cfg: Config = CONFIG): Finding[] {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed") return [];
  return DETECTORS.flatMap((d) => d(s, cfg)).map((f) => ({ ...f, confidence }));
}

import { CONFIG, type Config } from "../config";
import { confidenceFor, type Detector, type Finding } from "../finding";
import type { LedgerSnapshot } from "../snapshot";
import { fixedDrift } from "./fixedDrift";
import { paydayFrontLoading } from "./paydayFrontLoading";
import { priceIncrease } from "./priceIncrease";

/** Core demo detectors; the remaining SPEC §9 detectors join later. */
export const DETECTORS: Detector[] = [fixedDrift, priceIncrease, paydayFrontLoading];

/** Runs every detector. Fewer than `confidence.minCycles` completed cycles: no findings. */
export function runDetectors(s: LedgerSnapshot, cfg: Config = CONFIG): Finding[] {
  const confidence = confidenceFor(s, cfg.confidence);
  if (confidence === "suppressed") return [];
  return DETECTORS.flatMap((d) => d(s, cfg)).map((f) => ({ ...f, confidence }));
}

import { describe, expect, it } from "vitest";
import { CONFIG, type Config } from "./config";

describe("CONFIG (SPEC §9 values)", () => {
  it("holds the spec thresholds", async () => {
    expect(CONFIG.fixedDrift).toEqual({ risingCycles: 3, minTotalRise: 0.1 });
    expect(CONFIG.priceIncrease).toEqual({ stableMaxVariation: 0.05, minStep: 0.05 });
    expect(CONFIG.paydayFrontLoading).toEqual({ multiplier: 1.5, earlyDays: 7, minShare: 0.35 });
    expect(CONFIG.commitmentRatio.maxRatio).toBe(0.5);
    expect(CONFIG.smallPurchaseCluster).toEqual({ minCount: 15, minShare: 0.1 });
    expect(CONFIG.categoryTrend).toEqual({ minRise: 0.2, trailingCycles: 3, minRisePiasters: 20000 });
    expect(CONFIG.confidence).toEqual({ minCycles: 3, highCycles: 5 });
    expect(CONFIG.recurring).toEqual({
      minCharges: 3,
      minGapDays: 28,
      maxGapDays: 32,
      amountTolerance: 0.1,
      maxLatestStep: 0.5,
    });
    expect(CONFIG.lowConfidence).toBe(0.7);
    expect(CONFIG.duplicateWindowMin).toBe(10);
    expect(CONFIG.smallPurchaseMax).toBe(5000);
    expect(CONFIG.dismissCycles).toBe(2);
    expect(CONFIG.snoozeCycles).toBe(1);
    expect(CONFIG.lookbackCycles).toBe(6);
    expect(CONFIG.ranking).toEqual({ highWeight: 1, mediumWeight: 0.6, notHelpfulDecay: 0.5 });
  });
  it("is assignable to the widened Config type", async () => {
    const cfg: Config = CONFIG;
    expect(cfg.confidence.minCycles).toBe(3);
  });
});

import { describe, expect, it } from "vitest";
import { runDetectors } from "../src/domain/detectors";
import { controlSnapshot, karimSnapshot, TODAYS } from "./helpers/snapshots";

describe.each(TODAYS)("core detectors on seed data, today=%s", (today) => {
  const karim = karimSnapshot(today);
  const findings = runDetectors(karim);
  const find = (type: string) => findings.find((f) => f.type === type);

  it("Karim: FixedDrift on electricity, review card, evidence", () => {
    const f = find("FixedDrift");
    expect(f).toBeDefined();
    expect(f!.key).toBe(`FixedDrift:electricity:${karim.past[0].cycle.start}`);
    expect(f!.card).toBe("review");
    expect(f!.impactType).toBe("risk");
    expect(f!.evidenceIds.length).toBeGreaterThanOrEqual(3);
    expect(f!.impact).toBe(69_000 - 45_000);
  });

  it("Karim: PriceIncrease on shahid", () => {
    const f = find("PriceIncrease");
    expect(f).toBeDefined();
    expect(f!.key).toBe(`PriceIncrease:shahid:${karim.past[0].cycle.start}`);
    expect(f!.impactType).toBe("saving");
    expect(f!.impact).toBe(2_500);
    expect(f!.card).toBe("reduce");
  });

  it("Karim: PaydayFrontLoading with first-week share >= 0.35", () => {
    const f = find("PaydayFrontLoading");
    expect(f).toBeDefined();
    expect(f!.metrics.firstWeekShare).toBeGreaterThanOrEqual(0.35);
    expect(f!.impact).toBeNull();
    expect(f!.impactType).toBe("timing");
    expect(f!.card).toBe("reduce");
    expect(f!.evidenceIds.length).toBeGreaterThan(0);
    expect(f!.evidenceIds.length).toBeLessThanOrEqual(50);
  });

  it("Karim: CommitmentRatio above 50%, review card", () => {
    const f = find("CommitmentRatio");
    expect(f).toBeDefined();
    expect(f!.key).toBe(`CommitmentRatio:fixed:${karim.past[0].cycle.start}`);
    expect(f!.metrics.ratio).toBeGreaterThan(0.5);
    expect(f!.card).toBe("review");
    expect(f!.impactType).toBe("risk");
    expect(f!.impact).toBe(948_500 - 900_000);
  });

  it("Karim: SmallPurchaseCluster with >= 15 small purchases", () => {
    const f = find("SmallPurchaseCluster");
    expect(f).toBeDefined();
    expect(f!.metrics.count).toBeGreaterThanOrEqual(15);
    expect(f!.metrics.share).toBeGreaterThanOrEqual(0.1);
    expect(f!.impactType).toBe("saving");
    expect(f!.card).toBe("reduce");
    expect(f!.impact).toBe(f!.metrics.total);
  });

  it("Karim: CategoryTrend on eating_out only", () => {
    const trends = findings.filter((x) => x.type === "CategoryTrend");
    expect(trends.map((x) => x.key)).toEqual([`CategoryTrend:eating_out:${karim.past[0].cycle.start}`]);
    expect(trends[0].impact).toBeGreaterThanOrEqual(20_000);
    expect(trends[0].card).toBe("reduce");
  });

  it("Karim: BurnRate on the current cycle, runs out before the cycle ends", () => {
    const f = find("BurnRate");
    expect(f).toBeDefined();
    expect(f!.key).toBe(`BurnRate:pace:${karim.current.cycle.start}`);
    expect(f!.metrics.runOutDay).toBeLessThan(karim.current.cycle.lengthDays);
    expect(f!.metrics.lengthDays).toBe(karim.current.cycle.lengthDays);
    expect(f!.impact).toBeNull();
  });

  it("Karim: all 7 findings, all high confidence (6 cycles)", () => {
    expect(findings.map((f) => f.type).sort()).toEqual([
      "BurnRate",
      "CategoryTrend",
      "CommitmentRatio",
      "FixedDrift",
      "PaydayFrontLoading",
      "PriceIncrease",
      "SmallPurchaseCluster",
    ]);
    expect(findings.every((f) => f.confidence === "high")).toBe(true);
  });

  it("Karim trimmed to 2 past cycles: suppressed", () => {
    expect(runDetectors({ ...karim, past: karim.past.slice(0, 2) })).toEqual([]);
  });

  it("Karim trimmed to 4 past cycles: medium confidence", () => {
    const r = runDetectors({ ...karim, past: karim.past.slice(0, 4) });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((f) => f.confidence === "medium")).toBe(true);
  });

  it("control: no findings", () => {
    expect(runDetectors(controlSnapshot(today))).toEqual([]);
  });
});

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

  it("Karim: exactly the 3 core findings, all high confidence (6 cycles)", () => {
    expect(findings.map((f) => f.type).sort()).toEqual(["FixedDrift", "PaydayFrontLoading", "PriceIncrease"]);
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

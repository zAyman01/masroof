import { describe, expect, it } from "vitest";
import { runDetectors } from "@masroof/domain/detectors";
import {
  DETECTOR_TYPES,
  emptyScore,
  fmt,
  KARIM_EXPECTED,
  precision,
  recall,
  scoreScenario,
  seriesId,
  sumCounts,
} from "../scripts/detector-score";
import { controlSnapshot, karimSnapshot } from "./helpers/snapshots";

describe("detector eval scoring", () => {
  it("seriesId drops the trailing cycle start", async () => {
    expect(seriesId("FixedDrift:electricity:2026-05-18")).toBe("FixedDrift:electricity");
    expect(seriesId("BurnRate:pace:2026-11-19")).toBe("BurnRate:pace");
  });

  it("counts TP, FP and FN per detector; duplicates count once", async () => {
    const s = scoreScenario(
      emptyScore(),
      ["FixedDrift:electricity", "PriceIncrease:shahid"],
      ["FixedDrift:electricity", "FixedDrift:electricity", "FixedDrift:water", "BurnRate:pace"],
    );
    expect(s.FixedDrift).toEqual({ tp: 1, fp: 1, fn: 0 });
    expect(s.PriceIncrease).toEqual({ tp: 0, fp: 0, fn: 1 });
    expect(s.BurnRate).toEqual({ tp: 0, fp: 1, fn: 0 });
    expect(sumCounts(s)).toEqual({ tp: 1, fp: 2, fn: 1 });
  });

  it("precision and recall, n/a when undefined", async () => {
    expect(precision({ tp: 3, fp: 1, fn: 0 })).toBe(0.75);
    expect(recall({ tp: 3, fp: 0, fn: 1 })).toBe(0.75);
    expect(precision({ tp: 0, fp: 0, fn: 2 })).toBeNull();
    expect(recall({ tp: 0, fp: 2, fn: 0 })).toBeNull();
    expect(fmt(null)).toBe("n/a");
    expect(fmt(2 / 3)).toBe("66.7%");
  });

  it("rejects findings from an unknown detector", async () => {
    expect(() => scoreScenario(emptyScore(), [], ["Mystery:x"])).toThrow(/unknown detector/);
  });

  it("expected set covers each detector exactly once", async () => {
    expect(KARIM_EXPECTED.map((id) => id.split(":")[0]).sort()).toEqual([...DETECTOR_TYPES].sort());
  });

  it("seed ledgers score 100% precision and recall (same scenarios as pnpm eval:detectors)", async () => {
    const today = "2026-11-29";
    const score = emptyScore();
    const ids = (snap: any) => runDetectors(snap).map((f) => seriesId(f.key));
    const karim = await karimSnapshot(today);
    scoreScenario(score, KARIM_EXPECTED, ids(karim));
    scoreScenario(score, [], ids(await controlSnapshot(today)));
    scoreScenario(score, [], ids({ ...karim, past: karim.past.slice(0, 2) }));
    expect(sumCounts(score)).toEqual({ tp: 7, fp: 0, fn: 0 });
  });
});

import { describe, expect, it } from "vitest";
import type { DetectorType, Finding } from "./finding";
import { rank } from "./ranker";

const f = (type: DetectorType, impact: number | null, confidence: "medium" | "high" = "high"): Finding => ({
  key: `${type}:x:2026-01-01`,
  type,
  evidenceIds: [],
  metrics: {},
  impact,
  impactType: "saving",
  confidence,
  card: "reduce",
});
const order = (xs: Finding[]) => xs.map((x) => x.type);

describe("rank", () => {
  it("impact 100,000 at high outranks 150,000 at medium", async () => {
    const out = rank([f("FixedDrift", 150_000, "medium"), f("PriceIncrease", 100_000, "high")], {});
    expect(order(out)).toEqual(["PriceIncrease", "FixedDrift"]);
  });
  it("medium wins when its weighted score is larger", async () => {
    const out = rank([f("FixedDrift", 100_000, "high"), f("PriceIncrease", 200_000, "medium")], {});
    expect(order(out)).toEqual(["PriceIncrease", "FixedDrift"]);
  });
  it("one not_helpful halves the score", async () => {
    const a = f("FixedDrift", 100_000);
    const b = f("PriceIncrease", 60_000);
    expect(order(rank([a, b], {}))).toEqual(["FixedDrift", "PriceIncrease"]);
    // 100_000 x 0.5 = 50_000 < 60_000
    expect(order(rank([a, b], { FixedDrift: 1 }))).toEqual(["PriceIncrease", "FixedDrift"]);
    expect(order(rank([a, b], { PriceIncrease: 1 }))).toEqual(["FixedDrift", "PriceIncrease"]);
  });
  it("two votes quarter the score", async () => {
    const a = f("FixedDrift", 100_000);
    const b = f("PriceIncrease", 30_000);
    expect(order(rank([a, b], { FixedDrift: 2 }))).toEqual(["PriceIncrease", "FixedDrift"]);
  });
  it("null impact sorts after every finding with impact, keeping input order", async () => {
    const out = rank([f("PaydayFrontLoading", null), f("BurnRate", null), f("CategoryTrend", 1), f("FixedDrift", 5)], {});
    expect(order(out)).toEqual(["FixedDrift", "CategoryTrend", "PaydayFrontLoading", "BurnRate"]);
  });
  it("ties keep input order", async () => {
    const out = rank([f("FixedDrift", 100), f("PriceIncrease", 100), f("CommitmentRatio", 100)], {});
    expect(order(out)).toEqual(["FixedDrift", "PriceIncrease", "CommitmentRatio"]);
  });
  it("does not mutate its input", async () => {
    const input = [f("FixedDrift", 1), f("PriceIncrease", 2)];
    rank(input, {});
    expect(order(input)).toEqual(["FixedDrift", "PriceIncrease"]);
  });
  it("empty in, empty out", async () => {
    expect(rank([], {})).toEqual([]);
  });
});

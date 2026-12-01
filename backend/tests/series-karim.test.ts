import { describe, expect, it } from "vitest";
import { cycleHistory, dailySeries } from "@masroof/domain/series";
import { controlSnapshot, karimSnapshot } from "./helpers/snapshots";

const TODAY = "2026-11-29";

describe("chart series on the demo ledgers", () => {
  it("Karim: pace runs out before the cycle ends and history has 6 past cycles plus current", async () => {
    const s = await karimSnapshot(TODAY);
    const d = dailySeries(s);
    expect(d.projectedRunOutDay).not.toBeNull();
    expect(d.projectedRunOutDay!).toBeLessThan(d.lengthDays);
    const h = cycleHistory(s);
    expect(h).toHaveLength(7);
    expect(h.at(-1)!.current).toBe(true);
  });

  it("control: the money lasts the cycle", async () => {
    const d = dailySeries(await controlSnapshot(TODAY));
    expect(d.projectedRunOutDay).toBeNull();
  });
});

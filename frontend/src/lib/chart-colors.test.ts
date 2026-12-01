import { describe, expect, it } from "vitest";
import { CHART_COLORS } from "./chart-colors";

describe("CHART_COLORS", () => {
  it("has the four slots in both modes, as hex", () => {
    for (const mode of ["light", "dark"] as const) {
      expect(Object.keys(CHART_COLORS[mode]).sort()).toEqual(["fixed", "over", "variable", "warning"]);
      for (const v of Object.values(CHART_COLORS[mode])) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
  it("light mode uses the validated palette", () => {
    expect(CHART_COLORS.light).toEqual({ variable: "#17917b", fixed: "#5a6fd0", warning: "#d0821a", over: "#c2457f" });
  });
});

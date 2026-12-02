import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CHART_COLORS } from "./chart-colors";
import { readTokens } from "./contrast";

describe("CHART_COLORS", () => {
  it("has the four slots in both modes, as hex", () => {
    for (const mode of ["light", "dark"] as const) {
      expect(Object.keys(CHART_COLORS[mode]).sort()).toEqual(["fixed", "over", "variable", "warning"]);
      for (const v of Object.values(CHART_COLORS[mode])) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
  // validate_palette.js, order fixed,variable,warning,over: light on #f4e9c8 and dark on #1d1910 → ALL CHECKS PASS.
  it("uses the ledger palette validated on paper", () => {
    expect(CHART_COLORS.light).toEqual({ variable: "#00896a", fixed: "#4d62c4", warning: "#b66a00", over: "#b03c86" });
    expect(CHART_COLORS.dark).toEqual({ variable: "#2aa688", fixed: "#7083e0", warning: "#c98420", over: "#d0578f" });
  });
  it("matches the --chart-* tokens in globals.css", () => {
    const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");
    for (const [mode, block] of [["light", ":root"], ["dark", ".dark"]] as const) {
      const tk = readTokens(css, block);
      const c = CHART_COLORS[mode];
      expect([tk["chart-1"], tk["chart-2"], tk["chart-3"], tk["chart-4"]]).toEqual([c.variable, c.fixed, c.warning, c.over]);
    }
  });
});

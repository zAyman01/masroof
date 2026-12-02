export type ChartMode = "light" | "dark";

/**
 * Chart mark colours on ledger paper, validated with the dataviz `validate_palette.js` in the order
 * fixed, variable, warning, over (light on #f4e9c8, dark on #1d1910): every check passes in both
 * modes. Marks also carry a second signal (fixed is hatched, projection is dashed) and charts keep
 * their table views. Keep in sync with `--chart-1..4` in globals.css (the test checks it).
 */
export const CHART_COLORS: Record<ChartMode, { variable: string; fixed: string; warning: string; over: string }> = {
  light: { variable: "#00896a", fixed: "#4d62c4", warning: "#b66a00", over: "#b03c86" },
  dark: { variable: "#2aa688", fixed: "#7083e0", warning: "#c98420", over: "#d0578f" },
};

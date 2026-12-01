export type ChartMode = "light" | "dark";

/**
 * Categorical chart colours, validated with the dataviz `validate_palette.js`
 * (light on #fcfcfb, dark on #0f1c19, both --mode checks pass: lightness band, chroma floor,
 * CVD separation, normal-vision floor). Amber is the one contrast WARN in light mode (2.97:1),
 * so amber marks always carry a visible label or table view. Keep in sync with globals.css.
 */
export const CHART_COLORS: Record<ChartMode, { variable: string; fixed: string; warning: string; over: string }> = {
  light: { variable: "#17917b", fixed: "#5a6fd0", warning: "#d0821a", over: "#c2457f" },
  dark: { variable: "#25a28a", fixed: "#6f84e6", warning: "#c27f26", over: "#cc5886" },
};

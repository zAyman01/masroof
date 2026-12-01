/** Rounds to 2 decimals and drops trailing zeros, so paths stay short and stable. */
const n = (v: number) => String(Math.round(v * 100) / 100);

/**
 * SVG path for `pct` (0..100) of a circle, drawn clockwise from 12 o'clock — what a pen draws
 * for a progress ring. Empty at 0; a closed circle (two half arcs) at 100 or more.
 */
export function arcPath(pct: number, r: number, cx: number, cy: number): string {
  if (pct <= 0) return "";
  const top = `M${n(cx)} ${n(cy - r)}`;
  if (pct >= 100) return `${top} A${r} ${r} 0 1 1 ${n(cx)} ${n(cy + r)} A${r} ${r} 0 1 1 ${n(cx)} ${n(cy - r)}`;
  const a = (2 * Math.PI * pct) / 100;
  const large = pct > 50 ? 1 : 0;
  return `${top} A${r} ${r} 0 ${large} 1 ${n(cx + r * Math.sin(a))} ${n(cy - r * Math.cos(a))}`;
}

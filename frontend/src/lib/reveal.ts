type Rect = { left: number; top: number; width: number; height: number };

/** Circle centred on the button whose radius reaches the farthest viewport corner. */
export function circleReveal(btn: Rect, vw: number, vh: number): { cx: number; cy: number; r: number } {
  const cx = btn.left + btn.width / 2;
  const cy = btn.top + btn.height / 2;
  return { cx, cy, r: Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy)) };
}

/** Animate the theme switch only with View Transitions, visible tab, without reduced motion, and one at a time. */
export function canAnimateTheme(
  doc: { startViewTransition?: unknown; visibilityState?: string },
  reduced: boolean,
  running: boolean,
): boolean {
  return typeof doc.startViewTransition === "function" && doc.visibilityState !== "hidden" && !reduced && !running;
}

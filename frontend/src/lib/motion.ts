/**
 * The motion vocabulary as data: what each entrance starts from and ends at. Components in
 * `components/motion/` feed these to Framer Motion. Under reduced motion every entrance starts at
 * its final state, so nothing is ever hidden waiting for an animation.
 */

export type Dir = "rtl" | "ltr";
export type MotionKind = "ink" | "pen" | "stamp" | "settle";
type Target = Record<string, string | number>;

const SHOWN = "inset(-10% -2% -20% 0%)";

/**
 * Clip rectangle for ink writing in from the inline-start edge (right in RTL, left in LTR).
 * The negative insets leave room for descenders and diacritics.
 */
export function inkClip(dir: Dir, progress: 0 | 1): string {
  if (progress === 1) return SHOWN;
  return dir === "rtl" ? "inset(-10% -2% -20% 100%)" : "inset(-10% 100% -20% -2%)";
}

const FINAL: Record<MotionKind, (dir: Dir) => Target> = {
  ink: () => ({ clipPath: SHOWN }),
  pen: () => ({ pathLength: 1, opacity: 1 }),
  stamp: () => ({ scale: 1, opacity: 1 }),
  settle: () => ({ opacity: 1, y: 0, rotate: 0 }),
};

const START: Record<MotionKind, (dir: Dir) => Target> = {
  ink: (dir) => ({ clipPath: inkClip(dir, 0) }),
  pen: () => ({ pathLength: 0, opacity: 0 }),
  stamp: () => ({ scale: 2.2, opacity: 0 }),
  // Paper drops in tilted toward the inline-start side.
  settle: (dir) => ({ opacity: 0, y: 16, rotate: dir === "rtl" ? 1.5 : -1.5 }),
};

export function variants(kind: MotionKind, opts: { dir: Dir; reduced: boolean }): { initial: Target; animate: Target } {
  const animate = FINAL[kind](opts.dir);
  return { initial: opts.reduced ? { ...animate } : START[kind](opts.dir), animate };
}

/** Count-up value at progress `p` (0..1) with ease-out quart, rounded toward zero's side of the target. */
export function countAt(to: number, p: number): number {
  const t = Math.min(1, Math.max(0, p));
  if (t === 1) return to;
  const v = to * (1 - (1 - t) ** 4);
  return to < 0 ? Math.ceil(v) : Math.floor(v);
}

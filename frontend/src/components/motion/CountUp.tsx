"use client";

import { useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { countAt } from "@/lib/motion";

/**
 * A number that counts up once when it scrolls into view. The server and reduced motion render the
 * final value; screen readers always get the final value, never the moving one.
 */
export function CountUp({
  value,
  format,
  duration = 1100,
  className,
}: {
  value: number;
  format: (v: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduced = useReducedMotion() ?? false;
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!inView || reduced || value === 0) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      setShown(p < 1 ? countAt(value, p) : null);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [inView, reduced, value, duration]);
  return (
    <span ref={ref} className={className}>
      <span aria-hidden>{format(shown ?? value)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

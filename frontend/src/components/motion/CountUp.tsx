"use client";

import { useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@masroof/domain/money";
import { localDigits, type Lang } from "@/lib/i18n";
import { countAt } from "@/lib/motion";
import { useReduced } from "./MotionRoot";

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
  const reduced = useReduced();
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

/** `CountUp` for a money value, formatted with `formatMoney` (usable from server components). */
export function MoneyCountUp({ value, lang, className }: { value: number; lang: Lang; className?: string }) {
  return <CountUp value={value} format={(v) => formatMoney(v, lang)} className={className} />;
}

/** `CountUp` for a plain count, in the language's digits (usable from server components). */
export function NumberCountUp({ value, lang, className }: { value: number; lang: Lang; className?: string }) {
  return <CountUp value={value} format={(v) => localDigits(v, lang)} className={className} />;
}

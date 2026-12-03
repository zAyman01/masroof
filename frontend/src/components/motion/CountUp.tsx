"use client";

import { useInView } from "motion/react";
import { useEffect, useRef } from "react";
import { formatMoney } from "@masroof/domain/money";
import { fitMoney } from "@/lib/chart-format";
import type { Lang } from "@/lib/i18n";
import { countAt } from "@/lib/motion";
import { useReduced } from "./MotionRoot";

/**
 * A number that counts up once when it scrolls into view. Mutates textContent directly inside
 * requestAnimationFrame (zero React state re-renders per frame); server and reduced motion render
 * the final value, and screen readers always get the exact figure.
 */
export function CountUp({
  value,
  format,
  label = format,
  duration = 1100,
  className,
}: {
  value: number;
  format: (v: number) => string;
  /** The exact figure for screen readers and the tooltip, when `format` shortens it. */
  label?: (v: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const numRef = useRef<HTMLSpanElement>(null);
  const formatRef = useRef(format);
  useEffect(() => {
    formatRef.current = format;
  });
  const inView = useInView(ref, { once: true });
  const reduced = useReduced();

  useEffect(() => {
    const el = numRef.current;
    if (!el || !inView || reduced || value === 0) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      el.textContent = formatRef.current(p < 1 ? countAt(value, p) : value);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [inView, reduced, value, duration]);

  return (
    <span ref={ref} className={className} title={label === format ? undefined : label(value)}>
      <span ref={numRef} aria-hidden>
        {format(value)}
      </span>
      <span className="sr-only">{label(value)}</span>
    </span>
  );
}

/**
 * `CountUp` for a money value (usable from server components). Exact up to `fitFrom` pounds, compact
 * above it (1.3M EGP) so a big figure never overflows its line; the exact value stays in the label.
 */
export function MoneyCountUp({ value, lang, fitFrom, className }: { value: number; lang: Lang; fitFrom?: number; className?: string }) {
  return <CountUp value={value} format={(v) => fitMoney(v, lang, fitFrom)} label={(v) => formatMoney(v, lang)} className={className} />;
}

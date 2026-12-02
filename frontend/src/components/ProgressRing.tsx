import { Pen } from "@/components/motion/Pen";
import { arcPath } from "@/lib/arc";
import { cn } from "@/lib/utils";

/**
 * Circular progress, 0..100, inked by pen over a pencilled circle. An image with a text label; the
 * number beside it carries the exact value. Clockwise from the top, mirrored in RTL so it runs
 * toward the reading direction.
 */
export function ProgressRing({ pct, label, className }: { pct: number; label: string; className?: string }) {
  const d = arcPath(pct, 28, 36, 36);
  return (
    <svg viewBox="0 0 72 72" role="img" aria-label={label} className={cn("size-16 shrink-0 overflow-visible rtl:-scale-x-100", className)}>
      <circle cx="36" cy="36" r="28" fill="none" strokeWidth="1.5" strokeDasharray="3 4" className="stroke-pencil" />
      {d && <Pen key={pct} d={d} strokeWidth={6} duration={0.9} inView className="text-green" />}
    </svg>
  );
}

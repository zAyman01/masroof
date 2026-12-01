import { sparkPoints } from "@/lib/sparkline";
import { cn } from "@/lib/utils";

/** Bare 2px trend line, no axes. Decorative: the number beside it carries the meaning. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const points = sparkPoints(values);
  if (!points) return null;
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden className={cn("h-8 w-full text-primary", className)}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

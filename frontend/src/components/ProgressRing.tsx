import { cn } from "@/lib/utils";

/** Circular progress, 0..100. An image with a text label; the number beside it carries the exact value. */
export function ProgressRing({ pct, label, className }: { pct: number; label: string; className?: string }) {
  const r = 28;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 72 72" role="img" aria-label={label} className={cn("size-16 shrink-0 -rotate-90 rtl:-scale-y-100", className)}>
      <circle cx="36" cy="36" r={r} fill="none" strokeWidth="8" className="stroke-secondary" />
      <circle
        cx="36"
        cy="36"
        r={r}
        fill="none"
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct / 100)}
        className="stroke-primary transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
      />
    </svg>
  );
}

import { Pen } from "@/components/motion/Pen";
import { sparkPoints } from "@/lib/sparkline";
import { cn } from "@/lib/utils";

/** Bare ink trend line, no axes, drawn by pen on entry. Decorative: the number beside it carries the meaning. */
export function Sparkline({ values, delay = 0.4, className }: { values: number[]; delay?: number; className?: string }) {
  const points = sparkPoints(values);
  if (!points) return null;
  const d = `M${points.split(" ").join(" L")}`;
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden className={cn("h-8 w-full overflow-visible text-green", className)}>
      <Pen d={d} delay={delay} duration={0.9} strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

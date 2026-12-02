import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A kraft salary envelope with its label written on the printed line. `children` sits inside the
 * envelope (a banknote-like slip for the open one) and shows above the pocket.
 */
export function Envelope({
  label,
  amount,
  className,
  style,
  children,
}: {
  label: string;
  amount?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <div className={cn("relative", className)} style={style}>
      {children}
      <div className="envelope relative z-[1] grid aspect-[16/9] content-end gap-1 p-[7%]">
        <span className="font-serif text-[clamp(1.05rem,1.6vw,1.35rem)] leading-tight font-bold">{label}</span>
        <span aria-hidden className="h-px w-3/4 bg-kraft-ink/35" />
        {amount && <span className="num font-display text-[clamp(1.25rem,2.1vw,1.75rem)] font-bold">{amount}</span>}
      </div>
    </div>
  );
}

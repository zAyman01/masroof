import type { ReactNode } from "react";

/** Fade-and-rise entrance, staggered 40ms per index. Off under prefers-reduced-motion. */
export function Reveal({ i, className, children }: { i: number; className?: string; children: ReactNode }) {
  return (
    <div
      className={`animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-both duration-300 motion-reduce:animate-none ${className ?? ""}`}
      style={{ animationDelay: `${i * 40}ms` }}
    >
      {children}
    </div>
  );
}

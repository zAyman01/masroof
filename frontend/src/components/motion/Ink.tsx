"use client";

import * as m from "motion/react-m";
import type { ReactNode } from "react";
import { variants } from "@/lib/motion";
import { useDir, useReduced } from "./MotionRoot";

type Tag = "span" | "div" | "p" | "h1" | "h2" | "h3" | "td";

/** Text written in by ink: revealed from the inline-start edge. Runs once per mount. */
export function Ink({
  as = "span",
  delay = 0,
  duration = 0.7,
  inView = false,
  className,
  children,
}: {
  as?: Tag;
  delay?: number;
  duration?: number;
  /** Wait until scrolled into view instead of running on mount. */
  inView?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReduced();
  const v = variants("ink", { dir: useDir(), reduced });
  const C = m[as];
  return (
    <C
      data-m="ink"
      className={className}
      initial={v.initial}
      {...(inView ? { whileInView: v.animate, viewport: { once: true, amount: 0.4 } } : { animate: v.animate })}
      transition={{ duration: reduced ? 0 : duration, delay: reduced ? 0 : delay, ease: [0.45, 0.05, 0.35, 1] }}
    >
      {children}
    </C>
  );
}

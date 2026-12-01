"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import type { ReactNode } from "react";
import { variants } from "@/lib/motion";
import { useDir } from "./MotionRoot";

/** Paper that drops onto the desk with a slight tilt, staggered 70ms by `i`. */
export function Settle({
  i = 0,
  as = "div",
  inView = false,
  className,
  children,
}: {
  i?: number;
  as?: "div" | "section" | "article" | "li" | "aside";
  inView?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion() ?? false;
  const v = variants("settle", { dir: useDir(), reduced });
  const C = m[as];
  return (
    <C
      data-m="settle"
      className={className}
      initial={v.initial}
      {...(inView ? { whileInView: v.animate, viewport: { once: true, amount: 0.2 } } : { animate: v.animate })}
      transition={{ duration: reduced ? 0 : 0.6, delay: reduced ? 0 : i * 0.07, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </C>
  );
}

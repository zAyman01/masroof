"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import type { ReactNode } from "react";
import { variants } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useDir } from "./MotionRoot";

/**
 * A rubber stamp that slams down (scale 2.2 → 1) and calls `onLand` when it hits, for the sheet's thud.
 * The tilt sits on an inner element so the reduced-motion CSS can reset the animated one safely.
 */
export function Stamp({
  children,
  rotate = -9,
  delay = 0,
  inView = false,
  onLand,
  className,
}: {
  children: ReactNode;
  rotate?: number;
  delay?: number;
  inView?: boolean;
  onLand?: () => void;
  className?: string;
}) {
  const reduced = useReducedMotion() ?? false;
  const v = variants("stamp", { dir: useDir(), reduced });
  return (
    <m.span
      data-m="stamp"
      className={cn("inline-block", className)}
      initial={v.initial}
      {...(inView ? { whileInView: v.animate, viewport: { once: true, amount: 0.6 } } : { animate: v.animate })}
      transition={{ duration: reduced ? 0 : 0.52, delay: reduced ? 0 : delay, ease: [0.5, 0, 0.75, 0] }}
      onAnimationComplete={onLand}
    >
      <span className="stamp" style={{ rotate: `${rotate}deg` }}>
        {children}
      </span>
    </m.span>
  );
}

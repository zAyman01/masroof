"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import type { ComponentProps } from "react";
import { variants } from "@/lib/motion";
import { useDir } from "./MotionRoot";

type PathProps = Omit<ComponentProps<typeof m.path>, "initial" | "animate" | "transition" | "d">;

/** A pen stroke drawn along an SVG path. Put it inside an `<svg>` with `fill="none" stroke="currentColor"`. */
export function Pen({
  d,
  delay = 0,
  duration = 0.8,
  inView = false,
  ...rest
}: PathProps & { d: string; delay?: number; duration?: number; inView?: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const v = variants("pen", { dir: useDir(), reduced });
  return (
    <m.path
      data-m="pen"
      d={d}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      initial={v.initial}
      {...(inView ? { whileInView: v.animate, viewport: { once: true, amount: 0.5 } } : { animate: v.animate })}
      transition={{ duration: reduced ? 0 : duration, delay: reduced ? 0 : delay, ease: [0.6, 0, 0.3, 1] }}
      {...rest}
    />
  );
}

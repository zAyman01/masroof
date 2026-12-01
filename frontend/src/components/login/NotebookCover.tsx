"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useState } from "react";
import { useDir } from "@/components/motion/MotionRoot";

/**
 * The green cloth cover that swings open on the spine (right in RTL, left in LTR) on first paint.
 * It never takes input (pointer-events none, aria-hidden) and unmounts once open. Not rendered
 * under reduced motion; hidden by CSS before hydration in that case and without JavaScript.
 */
export function NotebookCover({ title, sub }: { title: string; sub: string }) {
  const reduced = useReducedMotion();
  const dir = useDir();
  const [open, setOpen] = useState(false);
  if (reduced || open) return null;
  const sign = dir === "rtl" ? 1 : -1;
  return (
    <m.div
      aria-hidden
      data-m="cover"
      className="pointer-events-none absolute inset-0 z-10 grid place-items-center overflow-hidden rounded-[4px] bg-cover text-foil shadow-[var(--shadow-2)] [backface-visibility:hidden]"
      style={{ transformOrigin: dir === "rtl" ? "right center" : "left center" }}
      initial={{ rotateY: 0 }}
      animate={{ rotateY: [0, -12 * sign, 165 * sign] }}
      transition={{ duration: 1.5, delay: 0.35, times: [0, 0.25, 1], ease: [0.6, 0, 0.25, 1] }}
      onAnimationComplete={() => setOpen(true)}
    >
      <span className="absolute inset-0 opacity-50 mix-blend-overlay [background-image:repeating-linear-gradient(45deg,rgb(255_255_255/.05)_0_1px,transparent_1px_3px),repeating-linear-gradient(-45deg,rgb(0_0_0/.08)_0_1px,transparent_1px_3px)]" />
      <span className="absolute top-0 end-0 size-12 bg-foil/85 [clip-path:polygon(0_0,100%_0,100%_100%)] rtl:[clip-path:polygon(0_0,100%_0,0_100%)]" />
      <span className="absolute bottom-0 end-0 size-12 bg-foil/85 [clip-path:polygon(100%_0,100%_100%,0_100%)] rtl:[clip-path:polygon(0_0,0_100%,100%_100%)]" />
      <span className="relative border-2 border-foil px-10 py-6 text-center outline outline-1 outline-offset-[6px] outline-foil">
        <span className="block font-display text-[clamp(2.75rem,8vw,4.75rem)] leading-tight font-bold">{title}</span>
        <span className="block font-hand text-xl">{sub}</span>
      </span>
    </m.div>
  );
}

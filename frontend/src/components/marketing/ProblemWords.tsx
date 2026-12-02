"use client";

import { useMotionValueEvent, useScroll } from "motion/react";
import { useRef, useState } from "react";
import { useReduced } from "@/components/motion/MotionRoot";
import { cn } from "@/lib/utils";
import { litCount } from "@/lib/words";

/**
 * A large sentence whose words turn from pencil to ink as it scrolls through the viewport; key
 * words get a green underline. Unlit words are pencil (≥ 3:1 at display size), so it is always readable.
 */
export function ProblemWords({ sentence, keys }: { sentence: string; keys: string[] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const reduced = useReduced();
  const words = sentence.split(" ");
  const [lit, setLit] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.5"] });
  useMotionValueEvent(scrollYProgress, "change", (p) => setLit(litCount(p, words.length)));
  const shown = reduced ? words.length : lit;
  return (
    <p ref={ref} className="mt-4 max-w-[21ch] font-display text-[clamp(1.875rem,5.4vw,4rem)] leading-[1.45] font-bold">
      {words.map((w, i) => {
        const on = i < shown;
        const key = keys.includes(w);
        return (
          <span key={i}>
            <span
              className={cn(
                "relative text-pencil transition-colors duration-500",
                on && (key ? "text-green" : "text-ink"),
                key && "after:absolute after:inset-x-0 after:bottom-[0.08em] after:h-[3px] after:origin-right after:scale-x-0 after:rounded-sm after:bg-green after:transition-transform after:delay-200 after:duration-600 ltr:after:origin-left",
                key && on && "after:scale-x-100",
              )}
            >
              {w}
            </span>{" "}
          </span>
        );
      })}
    </p>
  );
}

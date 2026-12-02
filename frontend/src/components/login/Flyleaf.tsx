"use client";

import { useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@masroof/domain/money";
import { Ink } from "@/components/motion/Ink";
import { useReduced } from "@/components/motion/MotionRoot";
import { Pen } from "@/components/motion/Pen";
import type { Dict, Lang } from "@/lib/i18n";

const EXAMPLE = [31_800, 29_500, 34_100, 31_800, 27_600];

/** Ticks through example safe-to-spend figures while visible; stops off-screen, on hidden tabs and under reduced motion. */
function TickingFigure({ lang }: { lang: Lang }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref);
  const reduced = useReduced();
  const [k, setK] = useState(0);
  useEffect(() => {
    if (!inView || reduced) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setK((v) => (v + 1) % EXAMPLE.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [inView, reduced]);
  return (
    <span ref={ref} className="block">
      <Ink key={k} duration={0.5} className="num font-display text-[clamp(2.75rem,6vw,4rem)] leading-tight font-bold text-green">
        {formatMoney(EXAMPLE[k], lang)}
      </Ink>
    </span>
  );
}

/**
 * The notebook's first page: the mark drawn in pen, "this ledger belongs to:" filled live from the
 * email's local part, and a decorative example figure. On phones it collapses to the owner line.
 */
export function Flyleaf({ t, lang, email }: { t: Dict; lang: Lang; email: string }) {
  const owner = email.split("@")[0];
  return (
    <div className="ruled pad-margin grid content-between gap-5 border-b border-dashed border-rule py-6 pe-5 lg:border-b-0 lg:py-12 lg:pe-10">
      <svg viewBox="0 0 64 64" aria-hidden className="hidden w-[min(40%,200px)] overflow-visible text-green lg:block">
        <Pen d="M36 14 a11 11 0 1 1 -0.1 0" delay={1.5} duration={0.9} strokeWidth={4} />
        <Pen d="M47 25V43q0 9-9 9H14" delay={1.8} duration={0.9} strokeWidth={4} />
        <Pen d="M31 26l4 4 7-9" delay={2.1} duration={0.6} strokeWidth={3.5} />
      </svg>
      <p className="grid gap-1 text-[15px] text-ink-2">
        {t.notebookOwner}
        <span aria-hidden className="inline-block min-h-[1.6em] min-w-[12ch] border-b-[1.5px] border-ink-2 pb-0.5 font-hand text-2xl text-blue" dir="ltr">
          {owner || "\u00a0"}
        </span>
      </p>
      <p aria-hidden className="hidden lg:block">
        <span className="font-hand text-xl text-amber">{t.loginExample}</span>
        <TickingFigure lang={lang} />
      </p>
    </div>
  );
}

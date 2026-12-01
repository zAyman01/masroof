"use client";

import { useInView, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@masroof/domain/money";
import { Pen } from "@/components/motion/Pen";
import { Stamp } from "@/components/motion/Stamp";
import { localDigits, type Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { cn } from "@/lib/utils";

type Phase = "typing" | "printed" | "saved";
const TORN =
  "polygon(0 0,100% 0,100% calc(100% - 10px),95% 100%,90% calc(100% - 10px),85% 100%,80% calc(100% - 10px),75% 100%,70% calc(100% - 10px),65% 100%,60% calc(100% - 10px),55% 100%,50% calc(100% - 10px),45% 100%,40% calc(100% - 10px),35% 100%,30% calc(100% - 10px),25% 100%,20% calc(100% - 10px),15% 100%,10% calc(100% - 10px),5% 100%,0 calc(100% - 10px))";
const CIRCLE = "M27 4 C42 3 51 15 50 28 C49 42 38 51 26 50 C13 49 4 39 5 26 C6 14 15 6 30 6";

/**
 * How it works: three index cards beside a torn receipt that plays the flow on a loop — the spoken
 * line types itself in blue, the rows print, Save gets stamped and the safe figure drops 318 → 295,
 * while the matching card lifts. The loop runs only while visible on a visible tab; the server,
 * reduced motion and an off-screen section all show the finished, saved receipt.
 */
export function HowReceipt({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.3 });
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase>("saved");
  const [chars, setChars] = useState(c.receiptSaid.length);
  const [loop, setLoop] = useState(0);

  useEffect(() => {
    if (!inView || reduced) return;
    let cancelled = false;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(() => !cancelled && fn(), ms));
    const run = () => {
      if (document.visibilityState !== "visible") return later(1000, run);
      setPhase("typing");
      setChars(0);
      const n = c.receiptSaid.length;
      for (let i = 1; i <= n; i++) later(600 + i * 70, () => setChars(i));
      const typed = 600 + n * 70;
      later(typed + 300, () => setPhase("printed"));
      later(typed + 1900, () => {
        setPhase("saved");
        setLoop((l) => l + 1);
      });
      later(typed + 5400, run);
    };
    run();
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      setPhase("saved");
      setChars(c.receiptSaid.length);
    };
  }, [inView, reduced, c.receiptSaid]);

  const step = phase === "typing" ? 0 : phase === "printed" ? 1 : 2;
  const cards = [
    [c.step1Title, c.step1Body],
    [c.step2Title, c.step2Body],
    [c.step3Title, c.step3Body],
  ];
  const money = (v: number) => formatMoney(v, lang);
  const rows: [string, string, boolean][] = [
    [c.receiptAmount, money(25_000), true],
    [c.receiptItem, c.receiptItemValue, false],
    [c.receiptSafeAfter, money(phase === "saved" ? 29_500 : 31_800), true],
  ];
  return (
    <div ref={ref} className="grid items-start gap-10 lg:grid-cols-[1.1fr_.9fr]">
      <div>
        <p className="kicker">{c.ctaSecondary}</p>
        <h2 className="mt-2.5 font-display text-[clamp(2.125rem,4.6vw,3.875rem)] leading-tight font-bold">{c.howTitle}</h2>
        <ol className="mt-7 grid gap-[18px]">
          {cards.map(([title, body], i) => (
            <li
              key={title}
              className={cn(
                "relative grid grid-cols-[54px_1fr] items-center gap-4 border-t-[3px] border-margin bg-paper p-5 shadow-[var(--shadow-2)] transition-transform duration-500 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none",
                i === 0 && "-rotate-[1.2deg]",
                i === 1 && "rotate-[.9deg]",
                i === 2 && "-rotate-[.6deg]",
                step === i && !reduced && "-translate-y-1.5 scale-[1.02] rotate-0",
              )}
            >
              <span className="relative grid size-[54px] place-items-center font-display text-2xl font-bold text-green">
                <svg aria-hidden viewBox="0 0 54 54" className="absolute inset-0 overflow-visible">
                  <Pen key={step === i ? `on-${loop}` : "off"} d={CIRCLE} duration={0.7} inView />
                </svg>
                {localDigits(i + 1, lang)}
              </span>
              <span>
                <span className="block font-display text-2xl leading-snug font-bold">{title}</span>
                <span className="block text-ink-2">{body}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="relative grid justify-items-center pt-[18px]" role="figure" aria-label={c.exampleLabel}>
        <span aria-hidden className="tape top-1 -rotate-[4deg]" />
        <div className="grain relative w-[min(100%,340px)] bg-paper px-[22px] pt-[26px] pb-[34px] text-[15px] shadow-[var(--shadow-2)]" style={{ clipPath: TORN }}>
          <p className="border-b-[1.5px] border-dashed border-ink-2 pb-2.5 text-center font-display text-[22px] font-bold">
            {c.receiptTitle}
            <small className="block font-sans text-[13px] font-medium text-ink-2">{c.receiptSub}</small>
          </p>
          <p className="mt-3 flex items-center gap-1.5 text-[13px] text-ink-2">
            <span aria-hidden className={cn("inline-block size-2.5 rounded-full bg-stamp", phase === "typing" && "animate-pulse")} />
            {c.receiptSaidLabel}
          </p>
          <p className="min-h-[1.5em] font-hand text-2xl leading-snug text-blue">
            <span aria-hidden>{c.receiptSaid.slice(0, chars)}</span>
            <span className="sr-only">{c.receiptSaid}</span>
          </p>
          <dl className="mt-3 border-t border-rule">
            {rows.map(([label, value, num], i) => (
              <m.div
                key={label}
                className="flex justify-between border-b border-rule py-2"
                initial={false}
                animate={{ clipPath: phase === "typing" ? "inset(0 0 100% 0)" : "inset(0 0 0% 0)" }}
                transition={{ duration: phase === "typing" ? 0 : 0.3, delay: phase === "typing" ? 0 : i * 0.22, ease: "linear" }}
              >
                <dt>{label}</dt>
                <dd className={cn(num && "num text-lg font-bold")}>{value}</dd>
              </m.div>
            ))}
          </dl>
          <p aria-hidden className="mt-4 grid min-h-12 place-items-center rounded-md border-[1.5px] border-green font-bold text-green">
            {phase === "saved" ? c.receiptSavedButton : c.receiptSave}
          </p>
          {phase === "saved" && (
            <span aria-hidden className="absolute start-[18px] bottom-14">
              <Stamp key={loop} rotate={-12} className="text-2xl">
                {c.receiptSaved}
              </Stamp>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

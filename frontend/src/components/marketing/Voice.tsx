"use client";

import { useInView } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { formatMoney } from "@masroof/domain/money";
import { useReduced } from "@/components/motion/MotionRoot";
import { Pen } from "@/components/motion/Pen";
import { Stamp } from "@/components/motion/Stamp";
import { localDigits, type Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { cn } from "@/lib/utils";
import { Words } from "./Words";

type Phase = "typing" | "printed" | "saved";
const CIRCLE = "M27 4 C42 3 51 15 50 28 C49 42 38 51 26 50 C13 49 4 39 5 26 C6 14 15 6 30 6";

/**
 * How logging works: the spoken line types itself large, the expense card fills in, Save is stamped and
 * today's share drops from 300 to 287.50, while the matching step is circled. The loop runs only while
 * visible, on a visible tab, and can be paused; the server, reduced motion, a paused loop and an
 * off-screen section all show the finished, saved card.
 */
export function Voice({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const reduced = useReduced();
  const [paused, setPaused] = useState(false);
  const [phase, setPhase] = useState<Phase>("saved");
  const [chars, setChars] = useState(c.receiptSaid.length);
  const [loop, setLoop] = useState(0);
  const running = inView && !reduced && !paused;

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(() => !cancelled && fn(), ms));
    const run = () => {
      if (document.visibilityState !== "visible") return later(1000, run);
      setPhase("typing");
      setChars(0);
      const n = c.receiptSaid.length;
      for (let i = 1; i <= n; i++) later(500 + i * 75, () => setChars(i));
      const typed = 500 + n * 75;
      later(typed + 350, () => setPhase("printed"));
      later(typed + 2000, () => {
        setPhase("saved");
        setLoop((l) => l + 1);
      });
      later(typed + 5600, run);
    };
    run();
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      setPhase("saved");
      setChars(c.receiptSaid.length);
    };
  }, [running, c.receiptSaid]);

  const step = phase === "typing" ? 0 : phase === "printed" ? 1 : 2;
  const steps = [
    [c.step1Title, c.step1Body],
    [c.step2Title, c.step2Body],
    [c.step3Title, c.step3Body],
  ];
  const money = (v: number) => formatMoney(v, lang);
  const rows: [string, string, boolean][] = [
    [c.receiptAmount, money(25_000), true],
    [c.receiptItem, c.receiptItemValue, false],
    [c.receiptSafeAfter, money(phase === "saved" ? 28_750 : 30_000), true],
  ];
  const others = c.voicePhrases.split("|").slice(1);

  return (
    <section id="how" aria-labelledby="voice-title" className="screen scroll-mt-16 border-t border-rule">
      <div ref={ref} className="wrap grid gap-12">
        <div className="grid items-end gap-6 lg:grid-cols-[1fr_auto]">
          <p aria-hidden className="voice-phrase min-h-[1.3em] font-display text-[clamp(2.5rem,7vw,6.5rem)] leading-[1.3] font-black text-blue">
            {c.receiptSaid.slice(0, chars)}
            <span className={cn("mx-1 inline-block h-[0.8em] w-[0.07em] bg-current align-middle", phase !== "typing" && "opacity-0")} />
          </p>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            className="inline-flex min-h-11 items-center gap-2 justify-self-start rounded-full border border-rule px-4 text-sm font-bold text-ink-2 transition-colors hover:border-ink-2 hover:text-ink"
          >
            <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 fill-current">
              {paused ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" />}
            </svg>
            {paused ? c.playLoop : c.pauseLoop}
          </button>
        </div>

        <div className="grid items-start gap-12 lg:grid-cols-[1fr_380px] lg:gap-20">
          <div className="grid gap-6">
            <h2 id="voice-title" className="headline">
              <Words text={c.voiceTitle} />
            </h2>
            <p className="prose-serif">{c.voiceBody}</p>
            <p className="flex flex-wrap gap-2.5">
              {others.map((p) => (
                <span key={p} className="rounded-full border border-dashed border-ink-2/50 px-3.5 py-1.5 font-serif text-lg text-blue">
                  {p}
                </span>
              ))}
            </p>
            <ol className="mt-2 grid gap-0 border-t border-rule sm:grid-cols-3 sm:gap-6 sm:border-0">
              {steps.map(([title, body], i) => (
                <li key={title} className="grid grid-cols-[48px_1fr] items-start gap-3 border-b border-rule py-4 sm:block sm:border-0 sm:py-0">
                  <span className={cn("relative grid size-12 place-items-center font-display text-xl font-black transition-colors duration-300", step === i ? "text-green" : "text-ink-2")}>
                    <svg aria-hidden viewBox="0 0 54 54" className="absolute inset-0 overflow-visible text-green">
                      {step === i && <Pen key={loop} d={CIRCLE} duration={0.6} />}
                    </svg>
                    {localDigits(i + 1, lang)}
                  </span>
                  <span className="sm:mt-3 sm:block">
                    <b className="block font-display text-lg">{title}</b>
                    <span className="text-sm text-ink-2">{body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div role="figure" aria-label={c.exampleLabel} className="solid-on-hover relative w-full rounded-2xl border border-rule bg-paper p-6 shadow-[var(--shadow-2)]">
            {/* What you said lands on the card: a ballpoint arrow from the spoken line, drawn as it scrolls in. */}
            <svg aria-hidden viewBox="0 0 80 56" className="draw-on-scroll ballpoint pointer-events-none absolute bottom-[calc(100%-0.5rem)] -start-10 hidden h-16 w-24 overflow-visible text-blue lg:block rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path className="d" pathLength={1} d="M4 3 C6 28 26 42 60 47" style={{ "--from": "entry 40%", "--to": "cover 30%" } as CSSProperties} />
              <path className="d" pathLength={1} d="M47 39 C52 42 56 45 61 47 C56 50 52 53 49 56" style={{ "--from": "cover 30%", "--to": "cover 36%" } as CSSProperties} />
            </svg>
            <p className="flex items-baseline justify-between border-b border-rule pb-3">
              <b className="font-display text-lg">{c.receiptTitle}</b>
              <span className="text-xs text-ink-2">{c.receiptSub}</span>
            </p>
            <p className="mt-4 flex items-center gap-2 text-sm text-ink-2">
              <span aria-hidden className={cn("inline-block size-2.5 rounded-full bg-stamp", phase === "typing" && "animate-pulse")} />
              {c.receiptSaidLabel} <span className="font-serif text-base text-blue">{c.receiptSaid}</span>
            </p>
            <dl className="mt-3">
              {rows.map(([label, value, num], i) => (
                <m.div
                  key={label}
                  className="flex items-baseline justify-between border-b border-dashed border-rule py-2.5"
                  initial={false}
                  animate={{ opacity: phase === "typing" ? 0.25 : 1 }}
                  transition={{ duration: phase === "typing" ? 0.15 : 0.3, delay: phase === "typing" ? 0 : i * 0.2 }}
                >
                  <dt className="text-sm text-ink-2">{label}</dt>
                  <dd className={cn(num ? "num font-display text-lg font-bold" : "font-bold")}>{value}</dd>
                </m.div>
              ))}
            </dl>
            <p aria-hidden className={cn("mt-5 grid min-h-12 place-items-center rounded-full font-bold transition-colors duration-300", phase === "saved" ? "border border-green text-green" : "bg-green text-paper")}>
              {phase === "saved" ? c.receiptSavedButton : c.receiptSave}
            </p>
            {phase === "saved" && (
              <span aria-hidden className="absolute end-6 top-16">
                <Stamp key={loop} rotate={-10} className="text-xl">
                  {c.receiptSaved}
                </Stamp>
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

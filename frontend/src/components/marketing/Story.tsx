import type { CSSProperties } from "react";
import { formatMoney } from "@masroof/domain/money";
import { localDigits, type Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { EXAMPLE, piasters } from "./Hero";

/**
 * The idea behind Masroof as a short feature: the envelope habit in two paragraphs of book text, beside
 * the sum it stands for, worked in blue ballpoint as you scroll: the rule is drawn, then the answer boxed.
 */
export function Story({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const fixed = c.envelopes.split(";").reduce((s, r) => s + piasters(r.split("|")[1]), 0);
  const left = EXAMPLE.income - fixed;
  const money = (v: number) => formatMoney(v, lang);
  return (
    <section id="idea" aria-labelledby="story-title" className="screen page-ruled border-t border-rule bg-paper-2">
      <div className="wrap grid items-center gap-14 lg:grid-cols-[1.1fr_.9fr]">
        <div className="grid gap-6">
          <h2 id="story-title" className="headline">
            {c.storyTitle}
          </h2>
          <p className="prose-serif">{c.storyBody1}</p>
          <p className="prose-serif text-ink">{c.storyBody2}</p>
        </div>
        <div role="figure" aria-label={c.exampleLabel} className="draw-on-scroll grid gap-3 font-display">
          <p className="flex items-baseline justify-between gap-6">
            <span className="num whitespace-nowrap text-[clamp(2.5rem,5vw,4.25rem)] leading-none font-black text-blue">{money(left)}</span>
            <span className="text-ink-2">{c.mathLeft}</span>
          </p>
          <p className="flex items-baseline justify-between gap-6">
            <span className="num whitespace-nowrap text-[clamp(2.5rem,5vw,4.25rem)] leading-none font-black text-blue">
              <span className="text-margin">÷ </span>
              {localDigits(EXAMPLE.daysLeft, lang)}
            </span>
            <span className="text-ink-2">{c.mathDays}</span>
          </p>
          <svg aria-hidden viewBox="0 0 400 12" preserveAspectRatio="none" className="ballpoint mb-4 h-3 w-full overflow-visible text-blue" fill="none" stroke="currentColor" strokeLinecap="round">
            <path className="d" pathLength={1} d="M4 7 C120 4 260 9 396 5" strokeWidth={3} style={{ "--from": "cover 18%", "--to": "cover 30%" } as CSSProperties} />
          </svg>
          <p className="flex items-baseline justify-between gap-6">
            <span className="relative">
              <span className="num whitespace-nowrap text-[clamp(3rem,6.4vw,5.5rem)] leading-none font-black text-green">{money(Math.floor(left / EXAMPLE.daysLeft))}</span>
              {/* The answer boxed twice round, the way a sum is finished in a school daftar. */}
              <svg aria-hidden viewBox="0 0 200 80" preserveAspectRatio="none" className="ballpoint pointer-events-none absolute -start-4 -top-3 h-[calc(100%+1.5rem)] w-[calc(100%+2rem)] max-w-none overflow-visible text-blue" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path className="d" pathLength={1} d="M10 9 C70 6 140 8 192 8 C194 30 193 52 191 73 C130 75 60 74 9 72 C6 50 7 30 9 6 M4 13 C70 10 150 12 197 12 C198 34 197 56 196 78" style={{ "--from": "cover 30%", "--to": "cover 44%" } as CSSProperties} />
              </svg>
            </span>
            <span className="font-bold text-green">{c.mathPerDay}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

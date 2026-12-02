import Link from "next/link";
import type { CSSProperties } from "react";
import { formatMoney } from "@masroof/domain/money";
import type { Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { Envelope } from "./Envelope";

export const primaryButton =
  "inline-flex min-h-12 items-center justify-center rounded-full bg-green px-7 text-base font-bold text-paper shadow-[0_2px_0_color-mix(in_srgb,var(--green)_55%,#000)] transition-[translate,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_0_color-mix(in_srgb,var(--green)_55%,#000)] active:translate-y-px active:shadow-none motion-reduce:transition-none";
export const textLink =
  "inline-flex min-h-11 items-center font-bold text-ink underline decoration-margin decoration-2 underline-offset-[8px] transition-[text-underline-offset] duration-200 hover:underline-offset-[5px]";

/** Whole pounds written in either digit set, as piasters. */
export const piasters = (pounds: string) => Number(pounds.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))) * 100;

/** The worked example every section shares: income minus three fixed envelopes leaves 6,000 for 20 days. */
export const EXAMPLE = { income: 1_212_000, daysLeft: 20 };

/**
 * First screen: what Masroof does in one sentence and the two ways in, beside the month's envelopes
 * dealt onto a banknote ground. The day-to-day envelope is open, its slip showing today's share.
 */
export function Hero({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const envelopes = c.envelopes.split(";").map((r) => r.split("|"));
  const fixed = envelopes.reduce((s, [, a]) => s + piasters(a), 0);
  const left = EXAMPLE.income - fixed;
  const money = (v: number) => formatMoney(v, lang);
  return (
    <section aria-labelledby="hero-title" className="page-ruled relative overflow-hidden">
      <div className="wrap grid min-h-[calc(100svh-4rem)] items-center gap-12 py-12 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
        <div className="grid content-center gap-7">
          <p className="font-serif text-xl text-margin">{c.issue}</p>
          <h1 id="hero-title" className="font-display text-[clamp(2.5rem,5.6vw,5.25rem)] leading-[1.3] font-bold text-balance">
            {c.headline}
          </h1>
          <p className="max-w-[46ch] text-lg leading-relaxed text-ink-2">{c.lead}</p>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
            <Link href="/login" className={primaryButton}>
              {c.cta}
            </Link>
            <a href="#how" className={textLink}>
              {c.ctaSecondary}
            </a>
          </div>
          <p className="border-t border-rule pt-4 text-sm text-ink-2">{c.heroFact}</p>
        </div>

        <div role="figure" aria-label={c.exampleLabel} className="relative mx-auto w-full max-w-[520px]">
          <div aria-hidden className="guilloche absolute -inset-x-16 -inset-y-10 [mask-image:radial-gradient(closest-side,#000,transparent)]" />
          <div className="relative grid grid-cols-2 gap-x-4 gap-y-[clamp(4.25rem,7.5vw,6.75rem)] sm:gap-x-5">
            {envelopes.map(([label, amount], i) => (
              <Envelope key={label} label={label} amount={money(piasters(amount))} className="deal" style={{ "--i": i, rotate: `${[-2.2, 1.6, -1][i]}deg` } as CSSProperties}>
                {/* Set aside: ticked off in ballpoint once the envelope lands. */}
                <svg aria-hidden viewBox="0 0 40 32" className="draw-now ballpoint absolute end-[7%] top-[9%] z-[2] w-[17%] text-blue" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
                  <path className="d" pathLength={1} d="M4 17 C8 20 11 24 14 28 C20 18 28 9 37 3" style={{ "--delay": `${0.95 + i * 0.18}s` } as CSSProperties} />
                </svg>
              </Envelope>
            ))}
            <Envelope label={c.envelopeDays} amount={money(left)} className="deal" style={{ "--i": 3, rotate: "2deg" } as CSSProperties}>
              <div className="rise absolute inset-x-[8%] -top-[68%] bottom-1/2 sm:-top-[58%] grid content-start rounded-[3px] border border-green/40 bg-green-soft px-4 py-2.5 text-green shadow-[var(--shadow-1)]">
                <span className="text-xs font-bold">{c.envelopeDaysNote}</span>
                <span className="relative justify-self-start">
                  <span className="num font-display text-[clamp(1.5rem,2.6vw,2.25rem)] leading-tight font-black">{money(Math.floor(left / EXAMPLE.daysLeft))}</span>
                  {/* Today's share, ringed in ballpoint after the slip rises. */}
                  <svg aria-hidden viewBox="0 0 200 80" preserveAspectRatio="none" className="draw-now ballpoint pointer-events-none absolute -start-3 -top-1.5 h-[calc(100%+0.75rem)] w-[calc(100%+1.5rem)] max-w-none overflow-visible text-blue" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round">
                    <path className="d" pathLength={1} d="M118 6 C60 2 10 14 8 40 C6 66 60 77 112 75 C164 73 196 60 193 36 C190 14 150 4 96 9 C80 10 70 12 62 15" style={{ "--delay": "1.75s" } as CSSProperties} />
                  </svg>
                </span>
              </div>
            </Envelope>
          </div>
        </div>
      </div>
    </section>
  );
}

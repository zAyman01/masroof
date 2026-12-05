import Link from "next/link";
import type { CSSProperties } from "react";
import { formatMoney } from "@masroof/domain/money";
import { localDigits, type Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

export const primaryButton =
  "inline-flex min-h-12 items-center justify-center rounded-full bg-green px-7 text-base font-bold text-paper shadow-[0_2px_0_color-mix(in_srgb,var(--green)_55%,#000)] transition-[translate,background-color] duration-200 hover:-translate-y-0.5 active:translate-y-px motion-reduce:transition-none";
export const textLink =
  "inline-flex min-h-11 items-center font-bold text-ink underline decoration-margin decoration-2 underline-offset-[8px] transition-[text-underline-offset] duration-200 hover:underline-offset-[5px]";

const POUND_FMT = {
  ar: new Intl.NumberFormat("ar-EG"),
  en: new Intl.NumberFormat("en-EG"),
} as const;

/** Whole pounds written in either digit set, as piasters. */
export const piasters = (pounds: string) => Number(pounds.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))) * 100;

/** The worked example every section shares: income minus three fixed envelopes leaves 6,000 for 20 days. */
export const EXAMPLE = { income: 1_212_000, daysLeft: 20 };

/** When each line of the leaf is written, in seconds after load. */
const at = (i: number) => 0.35 + i * 0.2;

/**
 * First screen: the promise and the two ways in, beside a leaf from a spiral daftar where this month's
 * sum is written out by hand, line after line, the way it is done at a kitchen table: income, the fixed
 * bills taken off, a ruled line, what is left, divided by the days, and today's share circled.
 * The type is sized against the viewport's height too, so the Arabic never runs off the first screen.
 */
export function Hero({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const envelopes = c.envelopes.split(";").map((r) => r.split("|"));
  const fixed = envelopes.reduce((s, [, a]) => s + piasters(a), 0);
  const left = EXAMPLE.income - fixed;
  const perDay = Math.floor(left / EXAMPLE.daysLeft);
  const nf = POUND_FMT[lang];
  const pounds = (v: number) => nf.format(v / 100);

  const rows: { label: string; amount: string; minus?: boolean }[] = [
    { label: c.sketchIncome, amount: pounds(EXAMPLE.income) },
    ...envelopes.map(([label, amount]) => ({ label, amount: pounds(piasters(amount)), minus: true })),
  ];

  return (
    <section aria-labelledby="hero-title" className="hero relative">
      <div className="wrap grid items-center gap-x-16 gap-y-12 py-10 sm:py-14 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-[1.05fr_.95fr] lg:py-8">
        <div className="grid min-w-0 content-center justify-items-start gap-6">
          <h1 id="hero-title" className="hero-title font-display font-bold text-balance">
            {c.headline}
          </h1>
          <p className="max-w-[44ch] text-lg leading-relaxed text-ink-2 [text-wrap:pretty]">{c.lead}</p>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-3 pt-1">
            <Link href="/signup" className={primaryButton}>
              {c.cta}
            </Link>
            <a href="#how" className={textLink}>
              {c.ctaSecondary}
            </a>
          </div>
          <p className="flex items-center gap-2.5 pt-2 text-sm text-ink-2">
            <svg aria-hidden viewBox="0 0 20 20" className="drawn size-5 shrink-0 text-green" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 10.5c1.6 1 2.8 2.4 3.8 4.1C9.3 9.8 12.4 6 16.5 3.2" />
            </svg>
            {c.heroFact}
          </p>
        </div>

        <figure aria-label={c.exampleLabel} className="leaf-wrap solid-on-hover relative mx-auto w-full min-w-0 max-w-[30rem] px-2 sm:px-0 lg:max-w-[32rem]">
          <span aria-hidden className="tape -top-3 end-6 rotate-[4deg]" />
          <div className="leaf">
            <svg aria-hidden className="leaf-coil" width="100%" height="34">
              <defs>
                <pattern id="coil" width="26" height="34" patternUnits="userSpaceOnUse">
                  <circle cx="13" cy="24" r="3.6" fill="var(--desk)" />
                  <path d="M10.4 24.6 C7.4 16 8.6 3.4 14.6 2.6 C19.4 2 19.2 12 15.6 23.4" fill="none" stroke="var(--ink-2)" strokeWidth="2.2" strokeLinecap="round" />
                </pattern>
              </defs>
              <rect width="100%" height="34" fill="url(#coil)" />
            </svg>
            <dl className="leaf-lines">
              {rows.map((r, i) => (
                <div key={r.label} className="leaf-row scribe" style={{ "--delay": `${at(i)}s` } as CSSProperties}>
                  <dt>
                    {r.minus && <span className="text-margin">− </span>}
                    {r.label}
                  </dt>
                  <dd className="num-hand">{r.amount}</dd>
                </div>
              ))}
              <div aria-hidden className="leaf-rule">
                <svg viewBox="0 0 300 10" preserveAspectRatio="none" className="draw-now ballpoint h-2.5 w-full overflow-visible" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                  <path className="d" pathLength={1} d="M4 6 C80 3 200 8 296 4" style={{ "--delay": `${at(rows.length)}s` } as CSSProperties} />
                </svg>
              </div>
              <div className="leaf-row scribe" style={{ "--delay": `${at(rows.length + 0.6)}s` } as CSSProperties}>
                <dt>{c.mathLeft}</dt>
                <dd className="num-hand">{pounds(left)}</dd>
              </div>
              <div className="leaf-row scribe" style={{ "--delay": `${at(rows.length + 1.6)}s` } as CSSProperties}>
                <dt>{c.mathDays}</dt>
                <dd className="num-hand">
                  <span className="text-margin">÷ </span>
                  {localDigits(EXAMPLE.daysLeft, lang)}
                </dd>
              </div>
              <div className="leaf-row leaf-answer">
                <dt className="scribe" style={{ "--delay": `${at(rows.length + 3)}s` } as CSSProperties}>
                  {c.mathPerDay}
                </dt>
                <dd className="relative">
                  <span className="scribe num-hand inline-block text-green" style={{ "--delay": `${at(rows.length + 2.6)}s` } as CSSProperties}>
                    {formatMoney(perDay, lang)}
                  </span>
                  {/* Today's share, ringed twice round in ballpoint once it is written. */}
                  <svg aria-hidden viewBox="0 0 200 80" preserveAspectRatio="none" className="draw-now ballpoint pointer-events-none absolute -inset-x-4 -inset-y-2 h-[calc(100%+1rem)] w-[calc(100%+2rem)] max-w-none overflow-visible" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path className="d" pathLength={1} d="M118 6 C60 2 10 14 8 40 C6 66 60 77 112 75 C164 73 196 60 193 36 C190 14 150 4 96 9 C80 10 70 12 62 15" style={{ "--delay": `${at(rows.length + 3.6)}s` } as CSSProperties} />
                  </svg>
                </dd>
              </div>
            </dl>
          </div>
        </figure>
      </div>
    </section>
  );
}

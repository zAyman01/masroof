import Link from "next/link";
import { formatMoney } from "@masroof/domain/money";
import { Ink } from "@/components/motion/Ink";
import { Pen } from "@/components/motion/Pen";
import { Stamp } from "@/components/motion/Stamp";
import type { Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

/**
 * The opening spread: on desktop two pages with a spine shadow, on phones one after the other.
 * The first page inks its headline line by line; the second is a ledger whose rows write
 * themselves, with the safe figure double-underlined, stamped and annotated in the margin.
 * Every line is written within about a second of load.
 */
export function SpreadHero({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const cols = c.ledgerCols.split("|");
  const rows = c.ledgerRows.split(";").map((r) => r.split("|"));
  return (
    <section aria-labelledby="hero-title" className="relative grid lg:grid-cols-2 lg:after:pointer-events-none lg:after:absolute lg:after:inset-y-0 lg:after:left-[calc(50%-30px)] lg:after:z-[4] lg:after:w-[60px] lg:after:bg-[linear-gradient(to_right,transparent,rgb(0_0_0/.1)_45%,rgb(0_0_0/.18)_50%,rgb(0_0_0/.1)_55%,transparent)]">
      <div className="sheet ruled grain foxing pad-margin grid min-h-[540px] content-center gap-6 py-10 pe-6 sm:pe-12">
        <p className="kicker">{c.kicker}</p>
        <h1 id="hero-title" className="font-display text-[clamp(2.75rem,7vw,6rem)] leading-[1.18] font-bold">
          <Ink className="block" delay={0.1} duration={0.5}>
            {c.headline1}
          </Ink>
          <Ink className="block" delay={0.35} duration={0.5}>
            {c.headline2}
          </Ink>
          <Ink className="block text-green" delay={0.6} duration={0.5}>
            {c.headline3}
          </Ink>
        </h1>
        <p className="max-w-[38ch] text-lg text-ink-2">{c.lead}</p>
        <div className="flex flex-wrap items-center gap-3.5">
          <Link
            href="/login"
            className="inline-flex min-h-[50px] items-center justify-center rounded-md bg-green px-6 text-[17px] font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px motion-reduce:transition-none"
          >
            {c.cta}
          </Link>
          <a href="#how" className="inline-flex min-h-11 items-center px-1.5 text-ink underline decoration-margin decoration-[1.5px] underline-offset-[7px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            {c.ctaSecondary}
          </a>
        </div>
      </div>

      <div className="sheet ruled grain foxing pad-margin relative grid content-start pt-10 pb-16 pe-6 sm:pe-12" aria-label={c.exampleLabel} role="figure">
        <div className="grid h-16 grid-cols-[5.5em_1fr_5em] items-end gap-2.5 pb-1.5 text-sm font-bold text-margin">
          {cols.map((h, i) => (
            <span key={h} className={i === 2 ? "text-end" : undefined}>
              {h}
            </span>
          ))}
        </div>
        {rows.map(([date, item, amount], i) => (
          <div key={i} className="grid h-8 grid-cols-[5.5em_1fr_5em] items-end gap-2.5">
            <Ink delay={0.3 + i * 0.12} duration={0.4} className="text-sm text-ink-2">
              {date}
            </Ink>
            <Ink delay={0.36 + i * 0.12} duration={0.45} className="font-hand text-xl leading-none">
              {item}
            </Ink>
            <Ink delay={0.42 + i * 0.12} duration={0.4} className="num text-end text-lg">
              {amount}
            </Ink>
          </div>
        ))}
        <div className="relative mt-4 grid h-20 grid-cols-[1fr_auto] items-end font-display">
          <Ink delay={0.85} duration={0.45} className="text-xl">
            {c.safeLabel}
          </Ink>
          <Ink delay={0.95} duration={0.45} className="text-5xl leading-none font-bold text-green tabular-nums">
            {formatMoney(31_800, lang)}
          </Ink>
          <svg aria-hidden viewBox="0 0 200 14" preserveAspectRatio="none" className="absolute -bottom-2 end-0 h-3.5 w-[9em] overflow-visible text-green">
            <Pen d="M2 4 C60 2 140 6 198 3" delay={1.05} duration={0.4} vectorEffect="non-scaling-stroke" />
            <Pen d="M4 11 C70 9 150 12 196 10" delay={1.2} duration={0.4} vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        <div aria-hidden className="absolute start-[14%] top-[62%] z-[3]">
          <Stamp delay={1.3} className="text-lg">
            {c.stampCode}
            <small className="block font-sans text-[11px] font-semibold tracking-wider">MASROOF</small>
          </Stamp>
        </div>
        <p aria-hidden className="absolute start-4 bottom-6 z-[3] max-w-[9ch] -rotate-6 text-center font-hand text-xl leading-tight text-amber sm:bottom-10">
          {c.marginNote}
          <svg viewBox="0 0 90 50" className="mx-auto block h-[50px] w-[90px] overflow-visible rtl:-scale-x-100">
            <Pen d="M10 6 C30 30 55 38 82 40 M70 30 L82 40 L68 47" delay={1.5} duration={0.6} />
          </svg>
        </p>
      </div>
    </section>
  );
}

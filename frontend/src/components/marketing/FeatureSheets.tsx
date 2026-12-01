import { NumberCountUp } from "@/components/motion/CountUp";
import type { Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

/** Three sticky sheets that settle onto each other as the page scrolls (CSS scroll-driven; static where unsupported). */
export function FeatureSheets({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const sheets = [
    { big: <NumberCountUp value={318} lang={lang} />, title: c.feat1Title, body: c.feat1Body, note: c.feat1Note, rot: "-1deg" },
    { big: c.feat2Big, title: c.feat2Title, body: c.feat2Body, note: c.feat2Note, rot: "1.2deg" },
    { big: c.feat3Big, title: c.feat3Title, body: c.feat3Body, note: c.feat3Note, rot: "-.6deg" },
  ];
  return (
    <>
      <p className="kicker">{c.featuresKicker}</p>
      <h2 className="scroll-rise mt-2.5 font-display text-[clamp(2.125rem,4.6vw,3.875rem)] leading-tight font-bold">{c.featuresTitle}</h2>
      <div className="mt-8 grid gap-7">
        {sheets.map((s, i) => (
          <article
            key={s.title}
            className="sheet ruled grain pad-margin feature-sheet sticky grid min-h-[280px] content-end gap-2.5 py-8 pe-6 sm:pe-12"
            style={{ top: `calc(6rem + ${i * 14}px)`, rotate: s.rot }}
          >
            <span aria-hidden className="absolute end-7 top-6 max-w-[13ch] -rotate-[4deg] text-center font-hand text-[22px] text-amber">
              {s.note}
            </span>
            <div className="num font-display text-[clamp(4rem,12vw,8.25rem)] leading-none font-bold text-green">{s.big}</div>
            <h3 className="font-display text-[clamp(1.625rem,3.4vw,2.375rem)] leading-snug font-bold">{s.title}</h3>
            <p className="max-w-[44ch] text-ink-2">{s.body}</p>
          </article>
        ))}
      </div>
    </>
  );
}

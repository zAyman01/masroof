import { localDigits, type Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

const MARKS: Record<string, number> = { "¹": 1, "²": 2, "³": 3 };

/** "Your money¹, your numbers², your call³." with three footnotes under a rule. */
export function TrustFootnotes({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const title = c.trustTitle.split(/([¹²³])/).map((part, i) =>
    MARKS[part] ? (
      <sup key={i} className="align-super font-sans text-[.38em] font-bold text-margin">
        {localDigits(MARKS[part], lang)}
      </sup>
    ) : (
      part
    ),
  );
  const notes = [
    [c.trust1Title, c.trust1Body],
    [c.trust2Title, c.trust2Body],
    [c.trust3Title, c.trust3Body],
  ];
  return (
    <>
      <p className="kicker">{c.trustKicker}</p>
      <h2 className="mt-2.5 font-display text-[clamp(2.125rem,4.6vw,3.875rem)] leading-tight font-bold">{title}</h2>
      <ol className="mt-8 grid max-w-[70ch] gap-3.5 border-t border-ink-2 pt-[18px] lg:max-w-none lg:grid-cols-3 lg:gap-7">
        {notes.map(([h, body], i) => (
          <li key={h} className="scroll-rise grid grid-cols-[22px_1fr] gap-1.5 text-ink-2">
            <b className="font-bold text-margin">{localDigits(i + 1, lang)}</b>
            <span>
              <span className="block font-display text-xl leading-snug font-bold text-ink">{h}</span>
              {body}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

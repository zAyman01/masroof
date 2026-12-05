import type { ReactNode } from "react";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";

export const authInkButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-green px-6 text-base font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] transition-[translate,background-color] duration-200 hover:-translate-y-0.5 active:translate-y-px disabled:pointer-events-none disabled:opacity-70 motion-reduce:transition-none";

export const authInputClass =
  "h-14 w-full rounded-md border-[1.5px] border-input bg-paper px-4 text-start rtl:text-right text-lg text-ink shadow-[inset_0_1px_0_rgb(0_0_0/0.04)] outline-none transition-[border-color] placeholder:text-pencil focus-visible:border-green focus-visible:ring-4 focus-visible:ring-green/20 aria-invalid:border-margin";

export function AuthShell({ t, lang, children }: { t: Dict; lang: Lang; children: ReactNode }) {
  return (
    <section className="wrap grid min-h-[calc(100svh-4rem)] items-center gap-10 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-16">
      <div className="mx-auto w-full max-w-[28rem] lg:mx-0">{children}</div>
      <TodayPage t={t} lang={lang} />
    </section>
  );
}

/** Decorative: a handwritten page of the notebook the user is about to open (sample numbers, labelled). */
function TodayPage({ t, lang }: { t: Dict; lang: Lang }) {
  const rows = [
    [t.loginAsideLine1, 35],
    [t.loginAsideLine2, 20],
    [t.loginAsideLine3, 50],
  ] as const;
  return (
    <div aria-hidden className="relative mx-auto hidden w-full max-w-[26rem] lg:block">
      <div className="absolute inset-0 translate-x-3 translate-y-3 rotate-[2.5deg] rounded-md bg-cover shadow-[var(--shadow-2)] rtl:-translate-x-3 rtl:-rotate-[2.5deg]" />
      <div className="page-settle relative -rotate-[1.5deg] overflow-hidden rounded-[3px] border border-rule bg-paper shadow-[0_18px_40px_-18px_rgb(0_0_0/0.45)] [--line:2.75rem] rtl:rotate-[1.5deg]">
        <span className="block h-6 border-b border-rule bg-[radial-gradient(circle,color-mix(in_srgb,var(--kraft)_80%,#000)_4px,transparent_5px)] bg-[length:30px_24px] bg-repeat-x" />
        <div className="ruled-lines grid ps-[calc(var(--margin-x)+1.25rem)] pe-7 pt-[var(--line)] pb-[calc(var(--line)*0.5)]">
          <p className="font-hand text-sm leading-[var(--line)] text-margin">{t.loginAside}</p>
          {rows.map(([label, amount]) => (
            <p key={label} className="flex items-baseline justify-between gap-4 font-hand text-xl leading-[var(--line)] text-blue">
              <span className="truncate">{label}</span>
              <span className="num shrink-0">{localDigits(amount, lang)}</span>
            </p>
          ))}
          <div className="mt-[calc(var(--line)*0.5)] flex items-baseline justify-between border-t-2 border-double border-ink-2/50 pt-2 leading-[var(--line)]">
            <span className="text-sm font-bold text-ink-2">{t.loginExample}</span>
            <span className="font-display text-4xl font-bold text-green num">{localDigits(240, lang)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

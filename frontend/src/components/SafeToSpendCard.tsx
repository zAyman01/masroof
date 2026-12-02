import type { SafeToSpend } from "@masroof/domain/formulas";
import { formatMoney } from "@masroof/domain/money";
import { MoneyCountUp } from "@/components/motion/CountUp";
import { Pen } from "@/components/motion/Pen";
import { Stamp } from "@/components/motion/Stamp";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { safeState } from "@/lib/ledger-page";
import { cn } from "@/lib/utils";

/**
 * Today's safe-to-spend figure, written large in green ink and circled in red pen, with the sum it
 * came from underneath: income − fixed − goal − variable = available, ÷ days remaining.
 * At zero the figure is plain (no circle); overspent, it turns stamp-coloured under a "تجاوزت" stamp.
 */
export function SafeToSpendCard({ s, t, lang }: { s: SafeToSpend; t: Dict; lang: Lang }) {
  const state = safeState(s);
  const rows: { label: string; value: number; sign: "" | "−" }[] = [
    { label: t.income, value: s.income, sign: "" },
    { label: t.fixed, value: s.fixed, sign: "−" },
    { label: t.goal, value: s.goal, sign: "−" },
    { label: t.variable, value: s.variable, sign: "−" },
  ];
  return (
    <section aria-labelledby="sts-title" className="relative">
      <h2 id="sts-title" className="kicker">
        {t.safeToday}
      </h2>
      <div className="relative my-2 inline-block ps-1 pe-6">
        <MoneyCountUp
          value={s.safePerDay}
          lang={lang}
          className={cn(
            "font-display text-[clamp(3.5rem,11vw,7.5rem)] leading-none font-bold tabular-nums",
            state === "over" ? "text-stamp" : "text-green",
          )}
        />
        {state === "ok" && (
          <svg aria-hidden viewBox="0 0 300 120" preserveAspectRatio="none" className="pointer-events-none absolute -inset-x-[8%] -top-[18%] h-[140%] w-[116%] overflow-visible text-margin">
            <Pen d="M150 8 C240 4 296 30 292 62 C288 98 220 114 146 112 C70 110 8 96 8 60 C8 26 70 10 168 12" delay={0.9} duration={1} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {state === "over" && (
          <Stamp rotate={-12} delay={0.8} className="absolute -top-2 end-0 text-xl">
            {t.overStamp}
          </Stamp>
        )}
      </div>
      <p className="text-ink-2">
        {t.perDayFor} <span className="num">{localDigits(s.daysRemaining, lang)}</span> {t.days}
      </p>
      {state === "ok" && (
        <p aria-hidden className="absolute end-0 top-6 hidden rotate-6 text-center font-hand text-2xl leading-tight text-amber sm:block">
          {fill(t.daysLeftNote, { n: localDigits(s.daysRemaining, lang) })}
          <svg viewBox="0 0 70 40" className="mx-auto mt-1 block h-10 w-[70px] overflow-visible rtl:-scale-x-100">
            <Pen d="M60 4 C50 22 34 30 10 32 M20 24 L10 32 L22 38" delay={1.7} duration={0.6} />
          </svg>
        </p>
      )}
      {state === "over" && (
        <p className="mt-2 font-medium text-stamp">
          {t.overspentReason} <span className="num">{formatMoney(-s.available, lang)}</span>
        </p>
      )}

      <dl className="mt-5 max-w-sm space-y-1.5 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-4 border-b border-rule pb-1">
            <dt className="text-ink-2">{r.label}</dt>
            <dd className="num font-medium">
              {r.sign && <span aria-hidden className="me-1 text-ink-2">{r.sign}</span>}
              {formatMoney(r.value, lang)}
            </dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-b-[3px] border-double border-ink pb-1">
          <dt className="font-semibold">{t.available}</dt>
          <dd className={cn("num font-bold", state === "over" && "text-stamp")}>{formatMoney(s.available, lang)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-2">{t.daysRemaining}</dt>
          <dd className="num font-medium">
            <span aria-hidden className="me-1 text-ink-2">÷</span>
            {localDigits(s.daysRemaining, lang)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

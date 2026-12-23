import type { SafeToSpend } from "@masroof/domain/formulas";
import { formatMoney } from "@masroof/domain/money";
import { fitMoney } from "@/lib/chart-format";
import { MoneyCountUp } from "@/components/motion/CountUp";
import { Pen } from "@/components/motion/Pen";
import { Stamp } from "@/components/motion/Stamp";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { safeState } from "@/lib/ledger-page";
import { cn } from "@/lib/utils";

/**
 * Today's safe-to-spend figure, written large in green ink and ringed in red ballpoint, with the sum it
 * came from underneath: income − fixed − goal − variable = available, ÷ days remaining.
 * At zero the figure is plain (no circle); overspent, it turns stamp-coloured under a "تجاوزت" stamp.
 */
export function SafeToSpendCard({ s, t, lang }: { s: SafeToSpend; t: Dict; lang: Lang }) {
  const state = safeState(s);
  const rows: { label: string; value: number; sign: "" | "−" }[] = [
    { label: t.income, value: s.income, sign: "" },
    { label: t.fixed, value: s.fixed, sign: "−" },
    ...(s.installment > 0 ? [{ label: t.installmentLabel, value: s.installment, sign: "−" as const }] : []),
    ...(s.debt > 0 ? [{ label: t.debtLabel, value: s.debt, sign: "−" as const }] : []),
    // A scheduled debt holds its due dates back: the reserve is shown apart from what was paid.
    ...(s.debtReserved > 0 ? [{ label: t.debtReservedLabel, value: s.debtReserved, sign: "−" as const }] : []),
    { label: t.goal, value: s.goal, sign: "−" },
    { label: t.variable, value: s.variable, sign: "−" },
  ];
  return (
    <section aria-labelledby="sts-title" className="relative">
      <h2 id="sts-title" className="kicker">
        {t.safeToday}
      </h2>
      <div className="solid-on-hover relative my-2 inline-block max-w-full ps-1 pe-3 sm:pe-6">
        <MoneyCountUp
          value={s.safePerDay}
          lang={lang}
          fitFrom={10_000}
          className={cn(
            "font-display text-[clamp(2.25rem,10vw,6.75rem)] leading-none font-bold whitespace-nowrap tabular-nums",
            state === "over" ? "text-stamp" : "text-green",
          )}
        />
        {state === "ok" && (
          <svg aria-hidden viewBox="0 0 300 120" preserveAspectRatio="none" className="ballpoint pointer-events-none absolute -inset-x-[3%] -top-[5%] h-[112%] w-[106%] max-w-none overflow-visible text-margin">
            <Pen d="M150 8 C240 4 296 30 292 62 C288 98 220 114 146 112 C70 110 8 96 8 60 C8 26 70 10 168 12" delay={0.9} duration={1} strokeWidth={2.6} />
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
      {state === "over" && (
        <p className="mt-2 font-medium text-stamp">
          {t.overspentReason} <span className="num whitespace-nowrap">{formatMoney(-s.available, lang)}</span>
        </p>
      )}

      <dl className="mt-5 max-w-sm space-y-1.5 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-4 border-b border-rule pb-1">
            <dt className="text-ink-2">{r.label}</dt>
            <dd className="num font-medium whitespace-nowrap" title={formatMoney(r.value, lang)}>
              {r.sign && <span aria-hidden className="me-1 text-ink-2">{r.sign}</span>}
              {fitMoney(r.value, lang, 1_000_000)}
            </dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-b-[3px] border-double border-ink pb-1">
          <dt className="font-semibold">{t.available}</dt>
          <dd className={cn("num font-bold whitespace-nowrap", state === "over" && "text-stamp")} title={formatMoney(s.available, lang)}>
            {fitMoney(s.available, lang, 1_000_000)}
          </dd>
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

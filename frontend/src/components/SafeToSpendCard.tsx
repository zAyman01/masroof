import type { SafeToSpend } from "@masroof/domain/formulas";
import { formatMoney } from "@masroof/domain/money";
import { Sparkline } from "@/components/charts/Sparkline";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Today's safe-to-spend figure and the sum it came from, written out as a slip:
 * income − fixed − goal − variable = available, ÷ days remaining.
 */
export function SafeToSpendCard({ s, t, lang, burn }: { s: SafeToSpend; t: Dict; lang: Lang; burn?: number[] }) {
  const overspent = s.reason === "overspent";
  const rows: { label: string; value: number; sign: "" | "−" }[] = [
    { label: t.income, value: s.income, sign: "" },
    { label: t.fixed, value: s.fixed, sign: "−" },
    { label: t.goal, value: s.goal, sign: "−" },
    { label: t.variable, value: s.variable, sign: "−" },
  ];
  return (
    <section
      aria-labelledby="sts-title"
      className="overflow-hidden rounded-3xl bg-primary text-primary-foreground shadow-[0_24px_48px_-28px_var(--primary)]"
    >
      <div className="space-y-2 px-6 pt-6 pb-7">
        <h2 id="sts-title" className="text-base font-medium text-primary-foreground/85">
          {t.safeToday}
        </h2>
        <p className="num text-5xl leading-tight font-bold tracking-tight sm:text-6xl">
          {formatMoney(s.safePerDay, lang)}
        </p>
        <p className="text-sm text-primary-foreground/85">
          {t.perDayFor} <span className="num">{localDigits(s.daysRemaining, lang)}</span> {t.days}
        </p>
        {burn && burn.length > 1 && <Sparkline values={burn} className="mt-3 text-primary-foreground/70" />}
        {overspent && (
          <p className="mt-3 rounded-xl bg-white/12 px-3 py-2 text-sm font-medium">
            {t.overspentReason} <span className="num">{formatMoney(-s.available, lang)}</span>
          </p>
        )}
      </div>

      <dl className="space-y-2 bg-card px-6 py-5 text-sm text-card-foreground">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="num font-medium">
              {r.sign && <span aria-hidden className="me-1 text-muted-foreground">{r.sign}</span>}
              {formatMoney(r.value, lang)}
            </dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-dashed border-border pt-2">
          <dt className="font-semibold">{t.available}</dt>
          <dd className={cn("num font-bold", overspent && "text-over")}>{formatMoney(s.available, lang)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">{t.daysRemaining}</dt>
          <dd className="num font-medium">
            <span aria-hidden className="me-1 text-muted-foreground">÷</span>
            {localDigits(s.daysRemaining, lang)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

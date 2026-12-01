import { formatMoney } from "@masroof/domain/money";
import type { Piasters } from "@masroof/domain/types";
import { sharePercent } from "@masroof/domain/aggregates";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";

/** Fixed vs variable spending of the current cycle, as one split bar. */
export function FixedVariableBar({ fixed, variable, t, lang }: { fixed: Piasters; variable: Piasters; t: Dict; lang: Lang }) {
  const fixedPct = sharePercent(fixed, variable);
  const variablePct = fixed + variable > 0 ? 100 - fixedPct : 0;
  const pct = (n: number) => `${localDigits(n, lang)}${lang === "ar" ? "٪" : "%"}`;
  const legend = [
    { label: t.fixed, value: fixed, pct: fixedPct, dot: "bg-fixed" },
    { label: t.variable, value: variable, pct: variablePct, dot: "bg-variable" },
  ];
  return (
    <section aria-labelledby="fv-title" className="space-y-4 rounded-2xl bg-card p-5 ring-1 ring-border">
      <h2 id="fv-title" className="text-base font-semibold">
        {t.fixedVsVariable}
      </h2>
      <div
        className="flex h-3 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${t.fixed} ${pct(fixedPct)}${lang === "ar" ? "،" : ","} ${t.variable} ${pct(variablePct)}`}
      >
        <div className="h-full bg-fixed" style={{ width: `${fixedPct}%` }} />
        <div className="h-full bg-variable" style={{ width: `${variablePct}%` }} />
      </div>
      <dl className="grid grid-cols-2 gap-4">
        {legend.map((l) => (
          <div key={l.label} className="space-y-1">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <span aria-hidden className={`size-2.5 rounded-full ${l.dot}`} />
              {l.label} <span className="num">{pct(l.pct)}</span>
            </dt>
            <dd className="num text-lg font-semibold">{formatMoney(l.value, lang)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

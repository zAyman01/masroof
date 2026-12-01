import { formatMoney } from "@masroof/domain/money";
import { catName } from "@/lib/category-options";
import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Expense totals per category for the current cycle, each bar scaled to the largest. */
export function CategoryTotals({ totals, t, lang }: { totals: CategoryTotal[]; t: Dict; lang: Lang }) {
  const max = totals[0]?.total ?? 0;
  return (
    <section aria-labelledby="cat-title" className="space-y-4 rounded-2xl bg-card p-5 ring-1 ring-border">
      <h2 id="cat-title" className="text-base font-semibold">
        {t.byCategory}
      </h2>
      {totals.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.noSpending}</p>
      ) : (
        <ul className="space-y-3">
          {totals.map((c) => (
            <li key={`${c.key}:${c.nature}`} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="flex items-center gap-2">
                  <span aria-hidden className={cn("size-2 rounded-full", c.nature === "fixed" ? "bg-fixed" : "bg-variable")} />
                  {catName(c, lang)}
                  <span className="sr-only">({c.nature === "fixed" ? t.tagFixed : t.tagVariable})</span>
                </span>
                <span className="num font-medium">{formatMoney(c.total, lang)}</span>
              </div>
              <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full", c.nature === "fixed" ? "bg-fixed/80" : "bg-variable/80")}
                  style={{ width: `${max > 0 ? Math.max(2, (c.total / max) * 100) : 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

import type { CSSProperties } from "react";
import { ChartFrame, ChartTable } from "@/components/charts/ChartFrame";
import type { CategoryTotal } from "@masroof/domain/aggregates";
import { formatMoney } from "@masroof/domain/money";
import { categoryBars } from "@/lib/chart-data";
import { compactMoney } from "@/lib/chart-format";
import type { Dict, Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { cn } from "@/lib/utils";

/**
 * Expense totals per category, largest first, as rows in the ledger: the name, a ballpoint bar hatched
 * in green (the largest inked solid, "Other" in pencil) and the amount at its end. Past six categories
 * the rest fold into "Other". Plain HTML, so it reads and wraps in either direction.
 */
export function CategoryBarsChart({ totals, t, lang }: { totals: CategoryTotal[]; t: Dict; lang: Lang }) {
  const bars = categoryBars(totals, lang).map((b) => (b.other ? { ...b, label: t.chartOther } : b));
  const money = (v: number) => formatMoney(v, lang);
  const top = bars[0];
  const max = top?.total || 1;
  return (
    <ChartFrame
      t={t}
      title={t.chartCategoriesTitle}
      summary={top ? fill(t.chartCategoriesSummary, { name: top.label, total: money(top.total) }) : ""}
      empty={bars.length === 0}
      table={<ChartTable caption={t.chartCategoriesTitle} headers={[t.tblCategory, t.tblTotal]} rows={bars.map((b) => [b.label, money(b.total)])} />}
    >
      <ul className="grid gap-3">
        {bars.map((b, i) => (
          <li key={b.key} title={`${b.label}: ${money(b.total)}`} className="group solid-on-hover -mx-2 grid grid-cols-[minmax(5.5rem,8rem)_1fr] items-center gap-3 rounded-md px-2 py-1 text-sm transition-colors hover:bg-paper-2">
            <span className="truncate font-semibold" title={b.label}>
              {b.label}
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className={cn(
                  "bar-grow ballpoint h-4 shrink-0 rounded-[3px] border-[1.5px] transition-[background-color,filter] duration-200 group-hover:[background-image:none]",
                  b.other ? "hatch border-pencil text-pencil group-hover:bg-pencil" : i === 0 ? "border-chart-1 bg-chart-1" : "hatch border-chart-1 text-chart-1 group-hover:bg-chart-1",
                )}
                style={{ width: `max(4px, calc((100% - 4.5rem) * ${b.total / max}))`, "--i": i } as CSSProperties}
              />
              <span className="num shrink-0 text-xs font-bold text-ink-2">{compactMoney(b.total, lang)}</span>
            </span>
          </li>
        ))}
      </ul>
    </ChartFrame>
  );
}

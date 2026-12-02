"use client";

import { useId } from "react";
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { ChartFrame, ChartTable } from "@/components/charts/ChartFrame";
import { TipBox } from "@/components/charts/TipBox";
import type { CategoryTotal } from "@masroof/domain/aggregates";
import { formatMoney } from "@masroof/domain/money";
import { categoryBars, type CategoryBar } from "@/lib/chart-data";
import { compactMoney } from "@/lib/chart-format";
import type { Dict, Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";

const ROW = 40;

/**
 * Expense totals per category, largest first, with direct value labels: pen-hatched bars, the top one
 * inked solid. Past six categories the rest fold into "Other".
 */
export function CategoryBarsChart({ totals, t, lang }: { totals: CategoryTotal[]; t: Dict; lang: Lang }) {
  const rtl = lang === "ar";
  const hatch = `hatch-${useId().replace(/:/g, "")}`;
  const bars = categoryBars(totals, lang).map((b) => (b.other ? { ...b, label: t.chartOther } : b));
  const money = (v: number) => formatMoney(v, lang);
  const config = { total: { label: t.tblTotal, color: "var(--chart-1)" } } satisfies ChartConfig;
  const top = bars[0];
  return (
    <ChartFrame
      t={t}
      title={t.chartCategoriesTitle}
      summary={top ? fill(t.chartCategoriesSummary, { name: top.label, total: money(top.total) }) : ""}
      empty={bars.length === 0}
      table={<ChartTable caption={t.chartCategoriesTitle} headers={[t.tblCategory, t.tblTotal]} rows={bars.map((b) => [b.label, money(b.total)])} />}
    >
      <ChartContainer config={config} className="w-full" style={{ height: bars.length * ROW + 16 }}>
        <BarChart data={bars} layout="vertical" margin={{ top: 0, right: 56, left: 56, bottom: 0 }} barCategoryGap={8} accessibilityLayer>
          <defs>
            <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="5" stroke="var(--chart-1)" strokeWidth="1.6" />
            </pattern>
          </defs>
          <XAxis type="number" hide reversed={rtl} />
          <YAxis type="category" dataKey="label" orientation={rtl ? "right" : "left"} width={96} tickLine={false} axisLine={false} />
          <ChartTooltip
            cursor={false}
            content={<TipBox<CategoryBar> render={(r) => ({ title: r.label, lines: [{ label: t.tblTotal, value: money(r.total) }] })} />}
          />
          <Bar dataKey="total" radius={2} fill="var(--color-total)" stroke="var(--color-total)" strokeWidth={1.5}>
            {bars.map((b, i) => (
              <Cell key={b.key} fill={i === 0 ? "var(--color-total)" : `url(#${hatch})`} stroke={b.other ? "var(--chart-5)" : "var(--color-total)"} />
            ))}
            <LabelList dataKey="total" position={rtl ? "left" : "right"} formatter={(v) => compactMoney(Number(v), lang)} className="num fill-foreground text-xs" />
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartFrame>
  );
}

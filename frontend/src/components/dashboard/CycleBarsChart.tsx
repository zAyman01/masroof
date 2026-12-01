"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { ChartFrame, ChartTable } from "@/components/charts/ChartFrame";
import { TipBox } from "@/components/charts/TipBox";
import { formatMoney } from "@masroof/domain/money";
import type { CyclePoint } from "@masroof/domain/series";
import { cycleBars, type CycleBar } from "@/lib/chart-data";
import { compactMoney } from "@/lib/chart-format";
import type { Dict, Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";

/** Fixed and variable spending per cycle, stacked, newest on the end. The current cycle is full strength. */
export function CycleBarsChart({ history, t, lang }: { history: CyclePoint[]; t: Dict; lang: Lang }) {
  const rtl = lang === "ar";
  const bars = cycleBars(history, lang);
  const latest = history.at(-1);
  const config = {
    fixed: { label: t.fixed, color: "var(--chart-2)" },
    variable: { label: t.variable, color: "var(--chart-1)" },
  } satisfies ChartConfig;
  const money = (v: number) => formatMoney(v, lang);
  const empty = history.every((h) => h.fixed === 0 && h.variable === 0);
  return (
    <ChartFrame
      t={t}
      title={t.chartCyclesTitle}
      summary={latest ? fill(t.chartCyclesSummary, { fixed: money(latest.fixed), variable: money(latest.variable) }) : ""}
      empty={empty}
      table={
        <ChartTable
          caption={t.chartCyclesTitle}
          headers={[t.cycle, t.fixed, t.variable]}
          rows={bars.map((b) => [b.label, money(b.fixed), money(b.variable)])}
        />
      }
    >
      <ChartContainer config={config} className="h-56 w-full">
        <BarChart data={bars} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis dataKey="label" reversed={rtl} tickLine={false} axisLine={false} />
          <YAxis orientation={rtl ? "right" : "left"} width={52} tickLine={false} axisLine={false} tickFormatter={(v: number) => compactMoney(v, lang)} />
          <ChartTooltip
            content={
              <TipBox<CycleBar>
                render={(r) => ({
                  title: r.label,
                  lines: [
                    { label: t.fixed, value: money(r.fixed), color: "var(--chart-2)" },
                    { label: t.variable, value: money(r.variable), color: "var(--chart-1)" },
                  ],
                })}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="fixed" stackId="s" fill="var(--color-fixed)" stroke="var(--card)" strokeWidth={2}>
            {bars.map((b) => (
              <Cell key={b.label} fillOpacity={b.current ? 1 : 0.6} />
            ))}
          </Bar>
          <Bar dataKey="variable" stackId="s" fill="var(--color-variable)" stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]}>
            {bars.map((b) => (
              <Cell key={b.label} fillOpacity={b.current ? 1 : 0.6} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartFrame>
  );
}

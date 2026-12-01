"use client";

import { Area, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartTooltip } from "@/components/ui/chart";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { ChartFrame, ChartTable } from "@/components/charts/ChartFrame";
import { TipBox } from "@/components/charts/TipBox";
import { formatMoney } from "@masroof/domain/money";
import type { DailySeries } from "@masroof/domain/series";
import { spendVsIncome, type SpendPoint } from "@/lib/chart-data";
import { compactMoney } from "@/lib/chart-format";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";

/**
 * Cumulative spend against income on graph paper: actual spend in green ink, income in ink, the run-out
 * projection dashed in amber with the run-out day circled in red pen and labelled by hand.
 */
export function SpendVsIncomeChart({ daily, income, t, lang }: { daily: DailySeries; income: number; t: Dict; lang: Lang }) {
  const rtl = lang === "ar";
  const rows = spendVsIncome(daily, income);
  const last = daily.points.at(-1);
  const runOut = daily.projectedRunOutDay;
  const runOutRow = runOut === null ? undefined : rows.find((r) => r.day === runOut);
  const config = {
    spend: { label: t.tblSpent, color: "var(--chart-1)" },
    income: { label: t.income, color: "var(--ink)" },
    projected: { label: t.chartRunOutLabel, color: "var(--chart-3)" },
  } satisfies ChartConfig;
  const money = (v: number) => formatMoney(v, lang);
  const summary =
    last === undefined
      ? ""
      : fill(t.chartSpendSummary, { day: localDigits(last.day, lang), spend: money(last.spendTotal), income: money(income) }) +
        (runOut === null ? "" : fill(t.chartRunOut, { day: localDigits(runOut, lang) }));

  return (
    <ChartFrame
      t={t}
      title={t.chartSpendTitle}
      summary={summary}
      empty={daily.points.length === 0}
      table={
        <ChartTable
          caption={t.chartSpendTitle}
          headers={[t.tblDay, t.tblSpent, t.income]}
          rows={daily.points.map((p) => [localDigits(p.day, lang), money(p.spendTotal), money(income)])}
        />
      }
    >
      <div className="graph-paper border border-rule">
      <ChartContainer config={config} className="h-60 w-full">
        <ComposedChart data={rows} margin={{ top: 16, right: 8, left: 8, bottom: 0 }} accessibilityLayer>
                    <XAxis dataKey="day" reversed={rtl} tickLine={false} axisLine={false} interval="preserveStartEnd" tickFormatter={(d: number) => localDigits(d, lang)} />
          <YAxis orientation={rtl ? "right" : "left"} width={52} tickLine={false} axisLine={false} tickFormatter={(v: number) => compactMoney(v, lang)} />
          <ChartTooltip
            content={
              <TipBox<SpendPoint>
                render={(r) => ({
                  title: `${t.tblDay} ${localDigits(r.day, lang)}`,
                  lines: [
                    ...(r.spend !== null ? [{ label: t.tblSpent, value: money(r.spend), color: "var(--chart-1)" }] : []),
                    { label: t.income, value: money(r.income), color: "var(--ink)" },
                    ...(r.projected !== null && r.spend === null ? [{ label: t.chartRunOutLabel.split(" ")[0], value: money(r.projected), color: "var(--chart-3)" }] : []),
                  ],
                })}
              />
            }
          />
          <Line dataKey="income" stroke="var(--color-income)" strokeWidth={1.6} dot={false} isAnimationActive={false} />
          <Area dataKey="spend" type="monotone" stroke="var(--color-spend)" strokeWidth={2.6} strokeLinecap="round" fill="var(--color-spend)" fillOpacity={0.08} dot={false} connectNulls={false} animationDuration={1600} />
          <Line dataKey="projected" stroke="var(--color-projected)" strokeWidth={2} strokeDasharray="6 5" strokeLinecap="round" dot={false} connectNulls={false} animationBegin={1200} />
          {last && (
            <ReferenceLine x={last.day} stroke="var(--ink)" strokeOpacity={0.45} strokeDasharray="2 3" label={{ value: t.chartToday, position: "insideTop", fontSize: 12, fontWeight: 700, fill: "var(--ink)" }} />
          )}
          {runOutRow && runOutRow.projected !== null && runOut !== null && (
            <ReferenceDot
              x={runOut}
              y={runOutRow.projected}
              r={11}
              fill="none"
              stroke="var(--margin)"
              strokeWidth={2}
              label={{ value: fill(t.runOutHere, { d: localDigits(runOut, lang) }), position: "bottom", offset: 14, fontSize: 17, fill: "var(--margin)", className: "font-hand" }}
            />
          )}
        </ComposedChart>
      </ChartContainer>
      </div>
    </ChartFrame>
  );
}

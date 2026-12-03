"use client";

import { useId, useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";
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
 * projection dashed in amber with the run-out day circled in red ballpoint (the summary line names the day).
 */
export function SpendVsIncomeChart({ daily, income, t, lang }: { daily: DailySeries; income: number; t: Dict; lang: Lang }) {
  const rtl = lang === "ar";
  const wash = `wash-${useId().replace(/:/g, "")}`;
  const rows = useMemo(() => spendVsIncome(daily, income), [daily, income]);
  const last = daily.points.at(-1);
  const runOut = daily.projectedRunOutDay;
  const runOutRow = useMemo(() => (runOut === null ? undefined : rows.find((r) => r.day === runOut)), [rows, runOut]);
  const config = useMemo(
    () =>
      ({
        spend: { label: t.tblSpent, color: "var(--chart-1)" },
        income: { label: t.income, color: "var(--ink)" },
        projected: { label: t.chartRunOutLabel, color: "var(--chart-3)" },
      }) satisfies ChartConfig,
    [t.tblSpent, t.income, t.chartRunOutLabel],
  );
  const money = (v: number) => formatMoney(v, lang);
  // Day 1, every week, and the last day: a daily tick on a 30-day cycle is unreadable.
  const dayTicks = useMemo(
    () => [...new Set([1, 8, 15, 22, daily.lengthDays])].filter((d) => d <= daily.lengthDays),
    [daily.lengthDays],
  );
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
      <ChartContainer config={config} className="h-64 w-full">
        <ComposedChart data={rows} margin={{ top: 26, right: 4, left: 4, bottom: 0 }} accessibilityLayer>
          <defs>
            <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-spend)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--color-spend)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {/* Graph paper inside the plot only; the axes and their amounts stay outside it. */}
          <CartesianGrid stroke="var(--rule)" strokeOpacity={0.8} />
          <XAxis dataKey="day" type="number" domain={[1, daily.lengthDays]} ticks={dayTicks} reversed={rtl} tickLine={false} axisLine={{ stroke: "var(--ink-2)", strokeOpacity: 0.45 }} tickMargin={6} tickFormatter={(d: number) => localDigits(d, lang)} />
          <YAxis orientation={rtl ? "right" : "left"} width="auto" tickLine={false} axisLine={false} tickCount={5} tickFormatter={(v: number) => compactMoney(v, lang)} />
          <ChartTooltip
            cursor={{ stroke: "var(--ink-2)", strokeWidth: 1, strokeDasharray: "2 4" }}
            content={
              <TipBox<SpendPoint>
                render={(r) => ({
                  title: `${t.tblDay} ${localDigits(r.day, lang)}`,
                  lines: [
                    ...(r.spend !== null ? [{ label: t.tblSpent, value: money(r.spend), color: "var(--chart-1)" }] : []),
                    { label: t.income, value: money(r.income), color: "var(--ink)" },
                    ...(r.projected !== null && r.spend === null ? [{ label: t.chartRunOutShort, value: money(r.projected), color: "var(--chart-3)" }] : []),
                  ],
                })}
              />
            }
          />
          <Line dataKey="income" stroke="var(--color-income)" strokeWidth={1.4} strokeOpacity={0.75} dot={false} activeDot={false} isAnimationActive={false} />
          <Area dataKey="spend" type="monotone" stroke="var(--color-spend)" strokeWidth={2.6} strokeLinecap="round" fill={`url(#${wash})`} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--paper)", fill: "var(--color-spend)" }} connectNulls={false} animationDuration={1400} animationEasing="ease-out" />
          <Line dataKey="projected" stroke="var(--color-projected)" strokeWidth={2} strokeDasharray="6 5" strokeLinecap="round" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--paper)", fill: "var(--color-projected)" }} connectNulls={false} animationBegin={1100} />
          {last && (
            <ReferenceLine x={last.day} stroke="var(--ink)" strokeOpacity={0.7} strokeWidth={1.4} strokeDasharray="3 3" label={{ value: t.chartToday, position: "top", offset: 8, fontSize: 12, fontWeight: 700, fill: "var(--ink)" }} />
          )}
          {last && <ReferenceDot x={last.day} y={last.spendTotal} r={5} fill="var(--color-spend)" stroke="var(--paper)" strokeWidth={2.5} />}
          {runOutRow && runOutRow.projected !== null && runOut !== null && (
            <ReferenceDot
              x={runOut}
              y={runOutRow.projected}
              r={11}
              fill="none"
              stroke="var(--margin)"
              strokeWidth={2}
            />
          )}
        </ComposedChart>
      </ChartContainer>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block w-5 border-t-[3px] border-chart-1" />
          {t.tblSpent}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block w-5 border-t-2 border-ink/70" />
          {t.income}
        </li>
        {runOut !== null && (
          <li className="flex items-center gap-2">
            <span aria-hidden className="inline-block w-5 border-t-2 border-dashed border-chart-3" />
            {t.chartPace}
          </li>
        )}
      </ul>
    </ChartFrame>
  );
}

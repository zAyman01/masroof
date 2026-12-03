"use client";

import { useId, useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { ChartFrame, ChartTable } from "@/components/charts/ChartFrame";
import { TipBox } from "@/components/charts/TipBox";
import { formatMoney } from "@masroof/domain/money";
import type { SafeToSpend } from "@masroof/domain/formulas";
import type { DailySeries } from "@masroof/domain/series";
import { dailyBudget, dailySpend, type DayBar } from "@/lib/chart-data";
import { compactMoney } from "@/lib/chart-format";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";

/**
 * What went out each day of this cycle against the even daily limit (the cycle's money after fixed
 * costs and the goal, split over its days). The limit is a dashed red rule; a day past it is hatched
 * in the warning colour, so it reads without colour too. Amounts sit on an axis outside the plot.
 */
export function DailySpendChart({ daily, sts, t, lang }: { daily: DailySeries; sts: SafeToSpend; t: Dict; lang: Lang }) {
  const rtl = lang === "ar";
  const hatch = `over-${useId().replace(/:/g, "")}`;
  const budget = useMemo(() => dailyBudget(sts.income, sts.fixed, sts.goal, daily.lengthDays), [sts.income, sts.fixed, sts.goal, daily.lengthDays]);
  const bars = useMemo(() => dailySpend(daily, budget), [daily, budget]);
  const money = (v: number) => formatMoney(v, lang);
  const total = useMemo(() => bars.reduce((s, b) => s + b.spend, 0), [bars]);
  const over = useMemo(() => bars.filter((b) => b.over).length, [bars]);
  const config = useMemo(
    () =>
      ({
        spend: { label: t.tblSpent, color: "var(--chart-1)" },
        over: { label: t.chartDailyOver, color: "var(--chart-4)" },
      }) satisfies ChartConfig,
    [t.tblSpent, t.chartDailyOver],
  );
  const summary =
    bars.length === 0
      ? ""
      : fill(t.chartDailySummary, {
          avg: money(Math.round(total / bars.length)),
          budget: money(budget),
          over: localDigits(over, lang),
          days: localDigits(bars.length, lang),
        });

  return (
    <ChartFrame
      t={t}
      title={t.chartDailyTitle}
      summary={summary}
      empty={total === 0}
      table={<ChartTable caption={t.chartDailyTitle} headers={[t.tblDay, t.tblSpent]} rows={bars.map((b) => [localDigits(b.day, lang), money(b.spend)])} />}
    >
      <ChartContainer config={config} className="h-56 w-full">
        <BarChart data={bars} margin={{ top: 22, right: 4, left: 4, bottom: 0 }} barCategoryGap="22%" accessibilityLayer>
          <defs>
            <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="var(--color-over)" fillOpacity={0.25} />
              <line x1="0" y1="0" x2="0" y2="5" stroke="var(--color-over)" strokeWidth="2.2" />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--rule)" strokeDasharray="2 4" />
          <XAxis
            dataKey="day"
            reversed={rtl}
            tickLine={false}
            axisLine={{ stroke: "var(--ink-2)", strokeOpacity: 0.45 }}
            tickMargin={6}
            minTickGap={10}
            tickFormatter={(d: number) => localDigits(d, lang)}
          />
          <YAxis orientation={rtl ? "right" : "left"} width="auto" tickLine={false} axisLine={false} tickCount={4} tickFormatter={(v: number) => compactMoney(v, lang)} />
          <ChartTooltip
            cursor={{ fill: "var(--paper-2)" }}
            content={
              <TipBox<DayBar>
                render={(r) => ({
                  title: `${t.tblDay} ${localDigits(r.day, lang)}`,
                  lines: [
                    { label: r.over ? t.chartDailyOver : t.tblSpent, value: money(r.spend), color: r.over ? "var(--chart-4)" : "var(--chart-1)" },
                    { label: t.chartDailyBudget, value: money(budget), color: "var(--margin)" },
                  ],
                })}
              />
            }
          />
          <Bar dataKey="spend" maxBarSize={20} radius={[3, 3, 0, 0]} animationDuration={900} animationEasing="ease-out">
            {bars.map((b) => (
              <Cell key={b.day} fill={b.over ? `url(#${hatch})` : "var(--color-spend)"} stroke={b.over ? "var(--color-over)" : "none"} strokeWidth={1.5} />
            ))}
          </Bar>
          {budget > 0 && (
            <ReferenceLine
              y={budget}
              stroke="var(--margin)"
              strokeWidth={1.6}
              strokeDasharray="6 4"
              ifOverflow="extendDomain"
            />
          )}
        </BarChart>
      </ChartContainer>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-[2px] bg-chart-1" />
          {t.tblSpent}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="hatch inline-block h-3 w-3 rounded-[2px] border border-chart-4 text-chart-4" />
          {t.chartDailyOver}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block w-5 border-t-2 border-dashed border-margin" />
          {t.chartDailyBudget}
        </li>
      </ul>
    </ChartFrame>
  );
}

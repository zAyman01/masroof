"use client";

import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from "recharts";
import { useId, useMemo } from "react";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { ChartFrame, ChartTable } from "@/components/charts/ChartFrame";
import { TipBox } from "@/components/charts/TipBox";
import { formatMoney } from "@masroof/domain/money";
import type { CyclePoint } from "@masroof/domain/series";
import { cycleBars, type CycleBar } from "@/lib/chart-data";
import { compactMoney } from "@/lib/chart-format";
import type { Dict, Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";

const MONTH_FMT = {
  ar: new Intl.DateTimeFormat("ar-EG", { month: "short" }),
  en: new Intl.DateTimeFormat("en-GB", { month: "short" }),
} as const;

/**
 * Fixed and variable spending per cycle, stacked, newest on the end: fixed is hatched blue, variable
 * solid green, so they differ without colour. The current cycle is full strength. Each column carries
 * its total above it and is named by its month; the amounts axis sits outside the plot.
 */
export function CycleBarsChart({ history, t, lang }: { history: CyclePoint[]; t: Dict; lang: Lang }) {
  const rtl = lang === "ar";
  const hatch = `hatch-${useId().replace(/:/g, "")}`;
  const bars = useMemo(() => {
    const month = MONTH_FMT[lang];
    return cycleBars(history, lang).map((b, i) => ({
      ...b,
      month: month.format(new Date(`${history[i].start}T00:00:00`)),
      total: b.fixed + b.variable,
    }));
  }, [history, lang]);
  const latest = history.at(-1);
  const config = useMemo(
    () =>
      ({
        fixed: { label: t.fixed, color: "var(--chart-2)" },
        variable: { label: t.variable, color: "var(--chart-1)" },
      }) satisfies ChartConfig,
    [t.fixed, t.variable],
  );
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
      <ChartContainer config={config} className="h-60 w-full">
        <BarChart data={bars} margin={{ top: 24, right: 4, left: 4, bottom: 0 }} accessibilityLayer>
          <defs>
            <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-fixed)" strokeWidth="2" />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--rule)" strokeDasharray="2 4" />
          <XAxis dataKey="month" reversed={rtl} tickLine={false} axisLine={{ stroke: "var(--ink-2)", strokeOpacity: 0.45 }} tickMargin={8} />
          <YAxis orientation={rtl ? "right" : "left"} width="auto" tickLine={false} axisLine={false} tickCount={4} tickFormatter={(v: number) => compactMoney(v, lang)} />
          <ChartTooltip
            cursor={{ fill: "var(--paper-2)", radius: 4 } as object}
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
          <Bar dataKey="fixed" stackId="s" maxBarSize={44} animationDuration={900} animationEasing="ease-out" fill={`url(#${hatch})`} stroke="var(--color-fixed)" strokeWidth={1.5}>
            {bars.map((b) => (
              <Cell key={b.label} fillOpacity={b.current ? 1 : 0.6} />
            ))}
          </Bar>
          <Bar dataKey="variable" stackId="s" maxBarSize={44} fill="var(--color-variable)" stroke="var(--paper)" strokeWidth={2} radius={[5, 5, 0, 0]} animationBegin={250} animationDuration={900} animationEasing="ease-out">
            {bars.map((b) => (
              <Cell key={b.label} fillOpacity={b.current ? 1 : 0.6} />
            ))}
            <LabelList
              dataKey="total"
              content={({ x, y, width, value, index }) =>
                // A total needs about 40px; on narrower bars only the current cycle keeps its label.
                Number(width) >= 40 || bars[Number(index)]?.current ? (
                  <text x={Number(x) + Number(width) / 2} y={Number(y) - 8} textAnchor="middle" className="fill-ink text-[11px] font-bold">
                    {compactMoney(Number(value), lang)}
                  </text>
                ) : null
              }
            />
          </Bar>
        </BarChart>
      </ChartContainer>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="hatch inline-block h-3 w-[18px] border border-chart-2 text-chart-2" />
          {t.fixed}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-3 w-[18px] bg-chart-1" />
          {t.variable}
        </li>
      </ul>
    </ChartFrame>
  );
}

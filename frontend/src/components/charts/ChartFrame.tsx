"use client";

import { useId, useState, type ReactNode } from "react";
import { TableIcon, BarChart3Icon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Dict } from "@/lib/i18n";

/** A real table for the "view as table" alternative: every chart ships one. */
export function ChartTable({ caption, headers, rows }: { caption: string; headers: string[]; rows: string[][] }) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="border-b border-border px-2 py-1.5 text-start font-medium text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border/50 last:border-0">
              {r.map((c, j) => (
                <td key={j} className="num px-2 py-1.5">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Card around a chart: title, a one-sentence summary (also the screen-reader description), a
 * "view as table" toggle that swaps the chart for `table`, and an empty state. `children` is the chart.
 */
export function ChartFrame({
  t,
  title,
  summary,
  table,
  empty = false,
  children,
}: {
  t: Dict;
  title: string;
  summary: string;
  table: ReactNode;
  empty?: boolean;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <CardTitle id={`${id}-t`}>{title}</CardTitle>
          <p id={`${id}-s`} className="text-sm text-muted-foreground">
            {empty ? t.chartEmpty : summary}
          </p>
        </div>
        {!empty && (
          <button
            type="button"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {asTable ? <BarChart3Icon className="size-4" aria-hidden /> : <TableIcon className="size-4" aria-hidden />}
            {asTable ? t.chartViewChart : t.chartViewTable}
          </button>
        )}
      </CardHeader>
      {!empty && (
        <CardContent>
          <div role="group" aria-labelledby={`${id}-t`} aria-describedby={`${id}-s`}>
            {asTable ? table : children}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { TableIcon, BarChart3Icon } from "lucide-react";
import type { Dict } from "@/lib/i18n";

/** A real table for the "view as table" alternative: every chart ships one. */
export function ChartTable({ caption, headers, rows }: { caption: string; headers: string[]; rows: string[][] }) {
  return (
    <div data-lenis-prevent tabIndex={0} role="region" aria-label={caption} className="max-h-72 overflow-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="border-b-2 border-margin px-2 py-1.5 text-start text-xs font-bold text-margin">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-rule last:border-0">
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

/** True once the element has scrolled at least a fifth into view (and stays true). */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

/**
 * A chart on the ledger page: title, a one-sentence summary (also the screen-reader description), a
 * "view as table" toggle that swaps the chart for `table`, and an empty state. `children` is the chart;
 * it mounts when the frame scrolls into view, so its entrance animation plays where it can be seen.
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
  const [ref, seen] = useSeen<HTMLElement>();
  return (
    <section ref={ref} aria-labelledby={`${id}-t`} className="min-w-0">
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        {/* The title keeps at least 15rem; when the column is narrower the toggle drops under it. */}
        <div className="min-w-[min(100%,15rem)] flex-1 space-y-1">
          <h2 id={`${id}-t`} className="font-display text-2xl leading-snug font-bold text-balance">
            {title}
          </h2>
          <p id={`${id}-s`} className="text-sm text-ink-2">
            {empty ? t.chartEmpty : summary}
          </p>
        </div>
        {!empty && (
          <button
            type="button"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-green underline decoration-margin underline-offset-[6px] outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {asTable ? <BarChart3Icon className="size-4" aria-hidden /> : <TableIcon className="size-4" aria-hidden />}
            {asTable ? t.chartViewChart : t.chartViewTable}
          </button>
        )}
      </div>
      {empty ? (
        <div aria-hidden className="graph-paper h-32 border border-rule opacity-60" />
      ) : (
        <div role="group" aria-labelledby={`${id}-t`} aria-describedby={`${id}-s`}>
          {asTable ? table : <div key={seen ? "seen" : "wait"} className={seen ? undefined : "invisible"}>{children}</div>}
        </div>
      )}
    </section>
  );
}

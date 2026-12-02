import type { ReactNode } from "react";

export type TipLine = { label: string; value: string; color?: string };

/** Tooltip body for Recharts' `content` prop: `render` turns the hovered row into a title and lines. */
export function TipBox<R>({
  active,
  payload,
  render,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: R }>;
  render: (row: R) => { title: ReactNode; lines: TipLine[] };
}) {
  if (!active || !payload?.length) return null;
  const { title, lines } = render(payload[0].payload);
  return (
    <div className="min-w-32 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-[var(--shadow-2)]">
      <p className="mb-1 font-semibold">{title}</p>
      <ul className="space-y-0.5">
        {lines.map((l) => (
          <li key={l.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {l.color && <span aria-hidden className="size-2 rounded-[2px]" style={{ background: l.color }} />}
              {l.label}
            </span>
            <span className="num font-medium">{l.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

import { Sparkline } from "@/components/charts/Sparkline";
import { cn } from "@/lib/utils";

/** One headline number with its trend over recent cycles. */
export function KpiTile({ label, value, trend, tone }: { label: string; value: string; trend: number[]; tone?: "over" }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-[var(--shadow-1)] ring-1 ring-foreground/10">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("num text-xl font-bold leading-tight", tone === "over" && "text-over")}>{value}</p>
      <Sparkline values={trend} className={cn("text-muted-foreground", tone === "over" && "text-over")} />
    </div>
  );
}

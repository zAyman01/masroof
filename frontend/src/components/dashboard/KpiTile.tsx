import { Sparkline } from "@/components/charts/Sparkline";
import { MoneyCountUp } from "@/components/motion/CountUp";
import type { Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One column of the KPI row: label, a counting money value, and its ink trend over recent cycles. */
export function KpiTile({ label, value, lang, trend, tone, i = 0 }: { label: string; value: number; lang: Lang; trend: number[]; tone?: "over"; i?: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p className="text-[13px] font-semibold text-ink-2">{label}</p>
      <MoneyCountUp value={value} lang={lang} className={cn("num text-xl leading-tight font-bold sm:text-2xl", tone === "over" && "text-stamp")} />
      <Sparkline values={trend} delay={0.4 + i * 0.09} className={cn("mt-1", tone === "over" && "text-stamp")} />
    </div>
  );
}

import { LightbulbIcon } from "lucide-react";
import type { MarketingCopy } from "@/lib/marketing-copy";

export function PatternCoachBlock({ c }: { c: MarketingCopy }) {
  return (
    <section aria-labelledby="coach-title" className="grid items-center gap-6 py-10 md:grid-cols-2">
      <div className="space-y-3">
        <h2 id="coach-title" className="text-2xl font-bold sm:text-3xl">
          {c.coachTitle}
        </h2>
        <p className="max-w-prose text-muted-foreground">{c.coachBody}</p>
      </div>
      <figure className="space-y-2 rounded-2xl bg-card p-5 shadow-[var(--shadow-1)] ring-1 ring-border">
        <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <LightbulbIcon className="size-4 text-chart-3" aria-hidden />
          {c.exampleLabel}
        </p>
        <h3 className="font-semibold">{c.coachFindingTitle}</h3>
        <p className="text-sm text-muted-foreground">{c.coachFindingBody}</p>
      </figure>
    </section>
  );
}

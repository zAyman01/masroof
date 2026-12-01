import Link from "next/link";
import { LightbulbIcon } from "lucide-react";
import type { Finding } from "@masroof/domain/finding";
import type { Category } from "@masroof/domain/types";
import type { Dict, Lang } from "@/lib/i18n";
import { findingCopy } from "@/lib/insights";

/** The single most important finding, linking to all insights. Renders nothing when there is none. */
export function TopInsight({ finding, categories, t, lang }: { finding: Finding | undefined; categories: Category[]; t: Dict; lang: Lang }) {
  if (!finding) return null;
  const byKey = Object.fromEntries(categories.map((c) => [c.key, c]));
  const { title, body } = findingCopy(finding, byKey, t, lang);
  return (
    <section aria-labelledby="top-insight" className="space-y-2 rounded-xl bg-card p-4 shadow-[var(--shadow-1)] ring-1 ring-foreground/10">
      <h2 id="top-insight" className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <LightbulbIcon className="size-4 text-chart-3" aria-hidden />
        {t.topInsightTitle}
      </h2>
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted-foreground">{body}</p>
      <Link href="/insights" className="inline-flex h-11 items-center rounded-lg text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
        {t.allInsights}
      </Link>
    </section>
  );
}

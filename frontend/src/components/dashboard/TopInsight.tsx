import Link from "next/link";
import type { Finding } from "@masroof/domain/finding";
import type { Category } from "@masroof/domain/types";
import { Settle } from "@/components/motion/Settle";
import type { Dict, Lang } from "@/lib/i18n";
import { findingCopy } from "@/lib/insights";
import { navDirection } from "@/lib/nav";

/** The top finding as a taped sticky note in the margin. Renders nothing when there is none. */
export function TopInsight({ finding, categories, t, lang }: { finding: Finding | undefined; categories: Category[]; t: Dict; lang: Lang }) {
  if (!finding) return null;
  const byKey = Object.fromEntries(categories.map((c) => [c.key, c]));
  const { title, body } = findingCopy(finding, byKey, t, lang);
  const turn = navDirection("/dashboard", "/insights");
  return (
    <Settle i={2} className="pt-3">
      <section aria-labelledby="top-insight" className="relative grid gap-2 bg-note px-5 pt-7 pb-5 text-note-ink shadow-[var(--shadow-2)] [rotate:1.5deg]">
        <span aria-hidden className="tape -top-3 start-1/2 -translate-x-1/2 rotate-[-3deg] rtl:translate-x-1/2" />
        <h2 id="top-insight" className="text-[13px] font-bold tracking-wide">
          {t.topInsightTitle}
        </h2>
        <p className="font-display text-2xl leading-snug font-bold">{title}</p>
        <p className="text-sm leading-relaxed">{body}</p>
        <Link
          href="/insights"
          transitionTypes={turn ? [turn] : undefined}
          className="inline-flex h-11 items-center justify-self-start rounded-md text-sm font-semibold underline decoration-note-ink/50 underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {t.allInsights}
        </Link>
      </section>
    </Settle>
  );
}

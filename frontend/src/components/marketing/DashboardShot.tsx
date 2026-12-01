"use client";

import dynamic from "next/dynamic";
import type { Dict, Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

/** Real chart components over clearly labelled example data. Recharts loads only here, below the fold. */
const Inner = dynamic(() => import("@/components/marketing/DashboardShotInner"), {
  ssr: false,
  loading: () => <div aria-hidden className="h-72 animate-pulse rounded-2xl bg-secondary motion-reduce:animate-none" />,
});

export function DashboardShot({ t, c, lang }: { t: Dict; c: MarketingCopy; lang: Lang }) {
  return (
    <section aria-labelledby="shot-title" className="space-y-6 py-10">
      <div className="space-y-2">
        <h2 id="shot-title" className="text-2xl font-bold sm:text-3xl">
          {c.shotTitle}
        </h2>
        <p className="max-w-prose text-muted-foreground">{c.shotBody}</p>
      </div>
      <Inner t={t} lang={lang} />
      <p className="text-center text-xs text-muted-foreground">{c.shotNote}</p>
    </section>
  );
}

import Link from "next/link";
import { PhoneFrame } from "@/components/marketing/PhoneFrame";
import type { MarketingCopy } from "@/lib/marketing-copy";

export function Hero({ c }: { c: MarketingCopy }) {
  return (
    <section className="grid items-center gap-10 py-10 md:grid-cols-2 md:py-16">
      <div className="space-y-6">
        <h1 className="text-4xl leading-tight font-bold text-balance sm:text-5xl">{c.headline}</h1>
        <p className="max-w-prose text-lg text-muted-foreground">{c.sub}</p>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex h-12 items-center rounded-xl bg-primary px-6 text-base font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {c.cta}
          </Link>
          <a
            href="#how"
            className="inline-flex h-12 items-center rounded-xl px-5 text-base font-medium ring-1 ring-border outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {c.ctaSecondary}
          </a>
        </div>
      </div>
      <PhoneFrame c={c} />
    </section>
  );
}

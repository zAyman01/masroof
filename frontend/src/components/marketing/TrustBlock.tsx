import { CalculatorIcon, HandIcon, LockIcon } from "lucide-react";
import type { MarketingCopy } from "@/lib/marketing-copy";

export function TrustBlock({ c }: { c: MarketingCopy }) {
  const items = [
    { Icon: CalculatorIcon, title: c.trust1Title, body: c.trust1Body },
    { Icon: HandIcon, title: c.trust2Title, body: c.trust2Body },
    { Icon: LockIcon, title: c.trust3Title, body: c.trust3Body },
  ];
  return (
    <section aria-labelledby="trust-title" className="space-y-6 py-10">
      <h2 id="trust-title" className="text-2xl font-bold sm:text-3xl">
        {c.trustTitle}
      </h2>
      <ul className="grid gap-4 md:grid-cols-3">
        {items.map(({ Icon, title, body }) => (
          <li key={title} className="space-y-2 rounded-2xl bg-card p-5 shadow-[var(--shadow-1)] ring-1 ring-border">
            <Icon className="size-6 text-primary" aria-hidden />
            <h3 className="text-lg font-semibold">{title}</h3>
            <p className="text-sm text-muted-foreground">{body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

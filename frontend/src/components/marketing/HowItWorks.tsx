import type { MarketingCopy } from "@/lib/marketing-copy";

export function HowItWorks({ c }: { c: MarketingCopy }) {
  const steps = [
    [c.step1Title, c.step1Body],
    [c.step2Title, c.step2Body],
    [c.step3Title, c.step3Body],
  ];
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-20 space-y-6 py-10">
      <h2 id="how-title" className="text-2xl font-bold sm:text-3xl">
        {c.howTitle}
      </h2>
      <ol className="grid gap-4 md:grid-cols-3">
        {steps.map(([title, body], i) => (
          <li key={title} className="space-y-2 rounded-2xl bg-card p-5 shadow-[var(--shadow-1)] ring-1 ring-border">
            <span aria-hidden className="grid size-9 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground num">
              {i + 1}
            </span>
            <h3 className="text-lg font-semibold">{title}</h3>
            <p className="text-sm text-muted-foreground">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

import type { MarketingCopy } from "@/lib/marketing-copy";
import { Words } from "./Words";

/** Common questions, plain and short; each opens to its answer and its pen-drawn plus, just before the question, turns into a cross. */
export function Questions({ c }: { c: MarketingCopy }) {
  const qa = c.faq.split(";").map((p) => p.split("|"));
  return (
    <section id="faq" aria-labelledby="faq-title" className="screen scroll-mt-16 border-t border-rule">
      <div className="wrap grid gap-12 lg:grid-cols-[.7fr_1.3fr] lg:gap-20">
        <h2 id="faq-title" className="headline lg:sticky lg:top-28 lg:self-start">
          <Words text={c.faqTitle} />
        </h2>
        <div className="border-t border-ink">
          {qa.map(([q, a]) => (
            <details key={q} className="qa group border-b border-rule">
              <summary className="flex min-h-[4.5rem] items-center gap-4 py-4 font-display text-xl font-bold transition-colors hover:text-green sm:text-2xl">
                <svg aria-hidden viewBox="0 0 24 24" className="qa-mark drawn size-6 shrink-0 text-margin" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="M12 3.5c.3 5.6-.2 11.2.2 17M3.6 12.3c5.7-.4 11.2.2 16.8-.3" />
                </svg>
                {q}
              </summary>
              <p className="prose-serif ps-10 pb-6">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

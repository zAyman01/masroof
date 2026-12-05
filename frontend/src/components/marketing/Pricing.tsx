import { Check, Minus } from "lucide-react";
import Link from "next/link";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { cn } from "@/lib/utils";
import { Words } from "./Words";

/**
 * Subscription tiers rendered as Masroof stationery editions: Free (ruled ledger page),
 * Plus (embossed green bookcloth cover with gold foil), Family (taped household sheet),
 * and Employers & banks (archival office slip). Paid plans are marketing copy only.
 */
export function Pricing({ c }: { c: MarketingCopy }) {
  const plans = c.plans.split(";").map((row) => row.split("|"));
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="screen scroll-mt-16 border-t border-rule paper-stock-2">
      <div className="wrap">
        <p className="kicker">{c.navPricing}</p>
        <h2 id="pricing-title" className="headline mt-2 max-w-3xl">
          <Words text={c.pricingTitle} />
        </h2>

        <div className="mt-12 grid items-stretch gap-6 md:grid-cols-2 xl:grid-cols-4">
          {plans.map(([id, name, price, unit, period, rawFeatures, note]) => {
            const isPlus = id === "plus";
            const isFamily = id === "family";
            const isBiz = id === "business";
            const features = rawFeatures.split("~");

            const cardBody = (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h3 className={cn("font-display text-lg font-bold", isPlus ? "text-foil" : "text-ink-2")}>{name}</h3>
                  {isPlus && (
                    <span className="rounded-[2px] border border-foil/60 bg-cover-2/75 px-2.5 py-0.5 text-xs font-bold text-foil">
                      {c.planRecommended}
                    </span>
                  )}
                </div>

                <p className="mt-4 flex items-baseline gap-1.5">
                  <span
                    className={cn(
                      "num font-display text-5xl leading-none font-black tracking-tight",
                      isPlus ? "text-paper dark:text-ink" : "text-ink",
                    )}
                  >
                    {price}
                  </span>
                  <span className={cn("text-sm font-bold", isPlus ? "text-cover-fg/85" : "text-ink-2")}>{unit}</span>
                </p>
                <p className={cn("mt-1.5 text-sm", isPlus ? "text-cover-fg/85" : "text-ink-2")}>{period}</p>

                <ul className="my-6 grid gap-2.5 text-sm">
                  {features.map((item) => {
                    const excluded = item.startsWith("-");
                    const label = excluded ? item.slice(1) : item;
                    return (
                      <li
                        key={label}
                        className={cn(
                          "flex items-start gap-2.5 border-t border-dashed pt-2.5",
                          isPlus ? "border-cover-fg/20" : "border-rule",
                          excluded && (isPlus ? "text-cover-fg/65" : "text-ink-2/75"),
                        )}
                      >
                        {excluded ? (
                          <Minus
                            className={cn("mt-0.5 size-4 shrink-0", isPlus ? "text-cover-fg/65" : "text-pencil")}
                            aria-hidden="true"
                          />
                        ) : (
                          <Check
                            className={cn("mt-0.5 size-4 shrink-0", isPlus ? "text-foil" : "text-green")}
                            aria-hidden="true"
                          />
                        )}
                        <span className={cn(excluded && "line-through decoration-margin/60")}>
                          <span className="sr-only">{excluded ? c.planExcluded : c.planIncluded}: </span>
                          {label}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-auto grid gap-5">
                  <p
                    className={cn(
                      "border-s-2 ps-3 font-hand text-base leading-snug",
                      isPlus ? "border-foil/60 text-cover-fg" : "border-margin/50 text-ink-2",
                    )}
                  >
                    {note}
                  </p>
                  {isBiz ? (
                    <span className="inline-flex min-h-12 items-center justify-center rounded-[3px] border-2 border-dashed border-ink-2/45 px-4 font-display text-base font-bold text-ink-2">
                      {c.soonLabel}
                    </span>
                  ) : isPlus ? (
                    <Link
                      href="/signup"
                      className="inline-flex min-h-12 items-center justify-center rounded-full bg-foil px-6 text-base font-bold text-[#1d2128] shadow-[0_2px_0_rgb(0_0_0/0.35)] transition-[translate,opacity] duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                    >
                      {c.planCta}
                    </Link>
                  ) : (
                    <Link
                      href="/signup"
                      className="inline-flex min-h-12 items-center justify-center rounded-full border border-green px-6 text-base font-bold text-green transition-colors hover:bg-green hover:text-paper"
                    >
                      {c.planCta}
                    </Link>
                  )}
                </div>
              </>
            );

            if (isPlus) {
              return (
                <article
                  key={id}
                  className="cloth relative flex flex-col rounded-[3px] border-2 border-foil/75 p-6 text-cover-fg shadow-[var(--shadow-2)] transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 xl:-translate-y-2"
                >
                  {cardBody}
                </article>
              );
            }

            if (isFamily) {
              return (
                <article
                  key={id}
                  className="relative flex transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <span aria-hidden="true" className="tape -top-3 end-6 rotate-[2deg]" />
                  <div className="sheet flex w-full flex-col border border-rule border-t-[3px] border-t-green p-6">
                    {cardBody}
                  </div>
                </article>
              );
            }

            if (isBiz) {
              return (
                <article
                  key={id}
                  className="relative flex flex-col rounded-[3px] border border-dashed border-ink-2/50 bg-paper-2/70 p-6 transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  {cardBody}
                </article>
              );
            }

            return (
              <article
                key={id}
                className="sheet flex flex-col border border-rule border-t-[3px] border-t-ink p-6 transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
              >
                {cardBody}
              </article>
            );
          })}
        </div>

        <p className="mt-8 border-t border-rule pt-4 text-sm text-ink-2">{c.pricingBody}</p>
      </div>
    </section>
  );
}

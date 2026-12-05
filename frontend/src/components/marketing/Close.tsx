import Link from "next/link";
import { Stamp } from "@/components/motion/Stamp";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { Envelope } from "./Envelope";
import { primaryButton } from "./Hero";

/** The close: one line to start, what setup asks for, and a sealed envelope stamped as logged. */
export function Close({ c }: { c: MarketingCopy }) {
  return (
    <section aria-labelledby="close-title" className="screen page-ruled overflow-x-clip border-t border-rule bg-paper-2">
      <div className="wrap grid items-center gap-14 lg:grid-cols-[1.3fr_.7fr]">
        <div className="grid justify-items-start gap-6">
          <h2 id="close-title" className="font-display text-[clamp(2.5rem,5.8vw,5.5rem)] leading-[1.3] font-bold text-balance">
            {c.closeTitle}
          </h2>
          <p className="prose-serif">{c.closeBody}</p>
          <Link href="/signup" className={primaryButton}>
            {c.closeCta}
          </Link>
        </div>
        <div aria-hidden className="relative mx-auto w-full max-w-xs -rotate-3">
          <Envelope label={c.envelopeDays} />
          <span className="absolute end-3 -top-6 z-[2]">
            <Stamp inView rotate={-12} className="bg-paper/70 text-2xl">
              {c.receiptSaved}
            </Stamp>
          </span>
        </div>
      </div>
    </section>
  );
}

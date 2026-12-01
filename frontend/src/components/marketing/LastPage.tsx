import Link from "next/link";
import { Pen } from "@/components/motion/Pen";
import type { MarketingCopy } from "@/lib/marketing-copy";

/** The closing page: CTA, a signature line that draws itself, and a faint "مصروف" watermark that slides with the scroll. */
export function LastPage({ c, brand }: { c: MarketingCopy; brand: string }) {
  return (
    <div className="relative grid min-h-[420px] content-center justify-items-start gap-[18px]">
      <span aria-hidden className="last-watermark pointer-events-none absolute -start-[2%] -bottom-[12%] font-hand text-[clamp(6rem,26vw,20rem)] leading-none font-bold whitespace-nowrap text-green opacity-[.07]">
        {brand}
      </span>
      <p className="kicker">{c.lastKicker}</p>
      <h2 className="font-display text-[clamp(2.125rem,4.6vw,3.875rem)] leading-tight font-bold">{c.lastTitle}</h2>
      <p className="max-w-[38ch] text-lg text-ink-2">{c.lastBody}</p>
      <Link
        href="/login"
        className="inline-flex min-h-[50px] items-center justify-center rounded-md bg-green px-6 text-[17px] font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px motion-reduce:transition-none"
      >
        {c.lastCta}
      </Link>
      <p className="mt-2.5 flex items-end gap-3 text-[15px] text-ink-2">
        {c.signature}
        <svg aria-hidden viewBox="0 0 190 50" className="h-[50px] w-[190px] overflow-visible border-b-[1.5px] border-ink-2 text-blue rtl:-scale-x-100">
          <Pen d="M176 30 C160 10 150 40 136 28 C126 18 118 36 104 30 C92 24 96 12 84 16 C70 22 78 40 60 36 C44 32 40 20 28 26 C20 30 18 36 10 34" duration={1.6} delay={0.2} inView />
        </svg>
      </p>
    </div>
  );
}

import { Logo } from "@/components/Logo";
import type { MarketingCopy } from "@/lib/marketing-copy";

/** A ruled sign-off line at the foot of the notebook. */
export function Footer({ c }: { c: MarketingCopy }) {
  return (
    <footer className="mx-auto mt-10 flex w-full max-w-6xl flex-col items-start gap-3 border-t-[3px] border-double border-ink px-4 py-8 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <Logo className="text-green" />
      <p>{c.footerNote}</p>
    </footer>
  );
}

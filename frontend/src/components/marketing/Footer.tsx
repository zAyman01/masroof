import { Logo } from "@/components/Logo";
import type { MarketingCopy } from "@/lib/marketing-copy";

export function Footer({ c }: { c: MarketingCopy }) {
  return (
    <footer className="mx-auto mt-20 flex w-full max-w-6xl flex-col items-start gap-3 border-t border-border px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <Logo />
      <p>{c.footerNote}</p>
    </footer>
  );
}

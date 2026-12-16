import Link from "next/link";
import { LangToggle } from "@/components/LangToggle";
import { Logo } from "@/components/Logo";
import type { Dict, Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

/**
 * The colophon: the mark, the page's links and the one line of small print, over the name set large
 * across the full column.
 */
export function Footer({ c, t }: { c: MarketingCopy; t: Dict }) {
  const link = "inline-flex min-h-11 items-center text-ink-2 underline decoration-transparent decoration-2 underline-offset-[7px] transition-colors hover:text-ink hover:decoration-margin";
  return (
    <footer className="overflow-hidden border-t border-ink paper-stock">
      <div className="wrap grid gap-8 pt-12 md:grid-cols-[1fr_auto] md:items-start">
        <div className="grid gap-3">
          <Logo className="text-green" />
          <p className="max-w-[46ch] text-sm text-ink-2">{c.footerNote}</p>
        </div>
        <nav aria-label={t.appName} className="flex flex-wrap gap-x-7 font-bold">
          <Link href="/login" className={`${link} text-green`}>
            {t.signIn}
          </Link>
          <Link href="/#how" className={link}>
            {c.navHow}
          </Link>
          <Link href="/#faq" className={link}>
            {c.navQuestions}
          </Link>
          <LangToggle to={c.langToggleTo as Lang} className={link}>
            {c.langToggle}
          </LangToggle>
        </nav>
      </div>
      <p aria-hidden className="wrap mt-4 pb-6 text-center font-display text-[clamp(5rem,22vw,19rem)] leading-[1.3] font-bold whitespace-nowrap text-green select-none">
        {t.appName}
      </p>
    </footer>
  );
}

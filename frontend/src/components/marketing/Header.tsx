import Link from "next/link";
import { LangToggle } from "@/components/LangToggle";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { Dict, Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

const quiet =
  "h-11 items-center px-1.5 sm:px-2 text-xs sm:text-sm font-medium whitespace-nowrap text-ink-2 underline decoration-transparent decoration-2 underline-offset-[7px] transition-colors hover:text-ink hover:decoration-margin";

/**
 * The masthead: the mark, the section anchors, language, theme and sign-in, on the same column as
 * every section. A green line along its bottom edge tracks how far down the page you are. The language
 * link goes through /lang so it sticks.
 */
export function Header({ t, c }: { t: Dict; c: MarketingCopy }) {
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 pt-[env(safe-area-inset-top)]">
      <div className="wrap flex h-16 items-center justify-between gap-2">
        <Link href="/" className="shrink-0 rounded-md">
          <Logo className="text-green" />
        </Link>
        <nav aria-label={t.appName} className="flex min-w-0 items-center gap-0.5 sm:gap-2">
          <Link href="/#features" className={`${quiet} hidden md:inline-flex`}>
            {c.navFeatures}
          </Link>
          <Link href="/#how" className={`${quiet} hidden lg:inline-flex`}>
            {c.navHow}
          </Link>
          <Link href="/#pricing" className={`${quiet} hidden md:inline-flex`}>
            {c.navPricing}
          </Link>
          <Link href="/#faq" className={`${quiet} hidden lg:inline-flex`}>
            {c.navQuestions}
          </Link>
          {/* A client-side toggle: it writes the language cookie, so the next load paints in that language. */}
          <LangToggle to={c.langToggleTo as Lang} className={`${quiet} inline-flex shrink-0`}>
            {c.langToggle}
          </LangToggle>
          <ThemeToggle t={t} />
          <Link href="/login" className="ms-0.5 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-green px-3 text-xs font-bold text-green transition-colors hover:bg-green hover:text-paper sm:ms-1 sm:px-4 sm:text-sm">
            {t.signIn}
          </Link>
        </nav>
      </div>
      <span aria-hidden className="read-progress" />
    </header>
  );
}

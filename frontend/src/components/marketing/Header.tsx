import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { Dict } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

const quiet =
  "h-11 items-center px-2 text-sm font-medium text-ink-2 underline decoration-transparent decoration-2 underline-offset-[7px] transition-colors hover:text-ink hover:decoration-margin";

/**
 * The masthead: the mark, the page's two anchors, language, theme and sign-in, on the same column as
 * every section. A green line along its bottom edge tracks how far down the page you are. The language
 * link goes through /lang so it sticks.
 */
export function Header({ t, c }: { t: Dict; c: MarketingCopy }) {
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/85 backdrop-blur-md supports-[backdrop-filter]:bg-paper/75">
      <div className="wrap flex h-16 items-center justify-between gap-2">
        <Link href="/" className="rounded-md">
          <Logo className="text-green" />
        </Link>
        <nav aria-label={t.appName} className="flex items-center gap-1 sm:gap-2">
          <Link href="/#how" className={`${quiet} hidden md:inline-flex`}>
            {c.navHow}
          </Link>
          <Link href="/#faq" className={`${quiet} hidden md:inline-flex`}>
            {c.navQuestions}
          </Link>
          {/* A route handler, not a page: a plain anchor so the cookie is set before the page reloads. */}
          <a href={`/lang?to=${c.langToggleTo}`} lang={c.langToggleTo} className={`${quiet} inline-flex`}>
            {c.langToggle}
          </a>
          <ThemeToggle t={t} />
          <Link href="/login" className="ms-1 inline-flex min-h-10 items-center rounded-full border border-green px-4 text-sm font-bold text-green transition-colors hover:bg-green hover:text-paper">
            {t.signIn}
          </Link>
        </nav>
      </div>
      <span aria-hidden className="read-progress" />
    </header>
  );
}

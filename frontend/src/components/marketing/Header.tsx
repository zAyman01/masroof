import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { Dict } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

const quiet =
  "inline-flex h-11 items-center px-2 text-sm font-medium underline decoration-ink-2/40 decoration-1 underline-offset-[6px] outline-none hover:decoration-margin focus-visible:ring-3 focus-visible:ring-ring/50";

/** The notebook's top line: brand, language switch, theme and an underlined sign-in link. The language link goes through /lang so it sticks. */
export function Header({ t, c }: { t: Dict; c: MarketingCopy }) {
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 border-b border-rule px-4 py-3 sm:px-6">
      <Link href="/" className="rounded-md text-green outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <Logo className="text-green" />
      </Link>
      <nav aria-label={t.appName} className="flex items-center gap-1 sm:gap-3">
        {/* A route handler, not a page: a plain anchor so the cookie is set before the page reloads. */}
        <a href={`/lang?to=${c.langToggleTo}`} lang={c.langToggleTo} className={quiet}>
          {c.langToggle}
        </a>
        <ThemeToggle t={t} />
        <Link href="/login" className={`${quiet} font-bold text-green`}>
          {t.signIn}
        </Link>
      </nav>
    </header>
  );
}

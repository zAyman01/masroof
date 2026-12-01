import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { Dict } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";

/** Logo, language switch, theme and the sign-in button. The language link goes through /lang so it sticks. */
export function Header({ t, c }: { t: Dict; c: MarketingCopy }) {
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-6">
      <Link href="/" className="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <Logo />
      </Link>
      <div className="flex items-center gap-1 sm:gap-2">
        {/* A route handler, not a page: a plain anchor so the cookie is set before the page reloads. */}
        <a
          href={`/lang?to=${c.langToggleTo}`}
          lang={c.langToggleTo}
          className="inline-flex h-11 items-center rounded-xl px-3 text-sm font-medium outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {c.langToggle}
        </a>
        <ThemeToggle t={t} />
        <Link
          href="/login"
          className="inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {t.signIn}
        </Link>
      </div>
    </header>
  );
}

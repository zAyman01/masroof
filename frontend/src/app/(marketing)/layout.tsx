import Link from "next/link";
import { Logo } from "@/components/Logo";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export default async function MarketingLayout({ children }: LayoutProps<"/">) {
  const t = dict(await resolveLang());
  return (
    <>
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Link href="/" className="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Logo />
        </Link>
        <Link
          href="/login"
          className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {t.signIn}
        </Link>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {children}
      </main>
    </>
  );
}

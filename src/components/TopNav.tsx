"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { Dict } from "@/lib/i18n";

/** Temporary top links (Task 14 replaces this with the real NavBar). */
export function TopNav({ t, hasProfile }: { t: Dict; hasProfile: boolean }) {
  const pathname = usePathname();
  const links = hasProfile
    ? [
        { href: "/dashboard", label: t.navDashboard },
        { href: "/add", label: t.navAdd },
        { href: "/setup", label: t.navSetup },
      ]
    : [];
  return (
    <header className="border-b border-border/70 bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/70">
      <nav aria-label={t.appName} className="mx-auto flex h-14 w-full max-w-2xl items-center gap-1 px-4 sm:px-6">
        <Link
          href={hasProfile ? "/dashboard" : "/setup"}
          className="me-auto rounded-md text-xl font-bold tracking-tight text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {t.appName}
        </Link>
        {links.map((l) => {
          const active = pathname === l.href;
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                active && "bg-secondary text-foreground",
              )}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

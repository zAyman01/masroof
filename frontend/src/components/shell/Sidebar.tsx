"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOutIcon } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { isActive, SIDEBAR_ITEMS } from "@/lib/nav";
import type { Dict } from "@/lib/i18n";
import { signOut } from "@/lib/sign-out";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** Desktop navigation from `lg`: logo, every screen, theme and sign out. */
export function Sidebar({ t }: { t: Dict }) {
  const pathname = usePathname();
  return (
    <aside className="fixed inset-y-0 start-0 z-30 hidden w-60 flex-col border-e border-sidebar-border bg-sidebar px-3 py-4 lg:flex">
      <Link href="/dashboard" className={cn("mb-6 rounded-lg px-2 py-1", focusRing)}>
        <Logo />
      </Link>
      <nav aria-label={t.navMain} className="flex-1">
        <ul className="space-y-1">
          {SIDEBAR_ITEMS.map(({ href, labelKey, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
                    focusRing,
                    active && "bg-sidebar-accent text-foreground",
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                  {t[labelKey]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="flex items-center justify-between border-t border-sidebar-border pt-3">
        <ThemeToggle t={t} />
        <button
          type="button"
          onClick={signOut}
          className={cn("inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground", focusRing)}
        >
          <LogOutIcon className="size-5 rtl:rotate-180" aria-hidden />
          {t.signOut}
        </button>
      </div>
    </aside>
  );
}

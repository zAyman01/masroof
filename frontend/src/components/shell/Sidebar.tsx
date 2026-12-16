"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOutIcon } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { isActive, navigationItems } from "@/lib/nav";
import type { Dict } from "@/lib/i18n";
import { useSignOut } from "@/lib/use-sign-out";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Desktop navigation from `lg`: the notebook's edge. Each screen is an index tab; the active tab is
 * paper-coloured, marked with a red edge and pokes out over the page edge.
 */
export function Sidebar({ t, hasSpendingChannels = false }: { t: Dict; hasSpendingChannels?: boolean }) {
  const pathname = usePathname();
  const signOut = useSignOut();
  const items = navigationItems(hasSpendingChannels);
  return (
    <aside className="fixed inset-y-0 start-0 z-30 hidden w-60 flex-col border-e border-rule bg-paper-2 py-4 ps-3 shadow-[inset_-10px_0_18px_-16px_rgb(0_0_0/0.35)] lg:flex rtl:shadow-[inset_10px_0_18px_-16px_rgb(0_0_0/0.35)]">
      <Link href="/dashboard" className={cn("mb-6 me-3 rounded-md px-2 py-1", focusRing)}>
        <Logo />
      </Link>
      <nav aria-label={t.navMain} className="flex-1">
        <ul className="space-y-1.5">
          {items.map(({ href, labelKey, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-me-px flex h-11 items-center gap-3 rounded-s-md border-y border-s border-transparent px-3 text-sm font-medium text-ink-2 transition-colors hover:bg-paper/60 hover:text-ink",
                    focusRing,
                    active && "border-rule border-s-4 border-s-margin bg-paper font-bold text-ink",
                  )}
                >
                  <Icon className={cn("size-5", active && "text-green")} aria-hidden />
                  {t[labelKey]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="me-3 flex items-center justify-between border-t border-rule pt-3">
        <ThemeToggle t={t} />
        <button
          type="button"
          onClick={signOut}
          className={cn("inline-flex h-11 items-center gap-2 rounded-md px-3 text-sm text-ink-2 hover:bg-paper/60 hover:text-ink", focusRing)}
        >
          <LogOutIcon className="size-5 rtl:rotate-180" aria-hidden />
          {t.signOut}
        </button>
      </div>
    </aside>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboardIcon,
  LightbulbIcon,
  LogOutIcon,
  MessageCircleIcon,
  PlusIcon,
  SettingsIcon,
  TargetIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Dict } from "@/lib/i18n";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type NavLink = { href: string; label: string; icon: LucideIcon };

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Brand and settings in the top bar. The five main links sit in the top bar from `sm` up and in a
 * bottom tab bar on phones (thumb reach). Before setup only the brand shows. Sign out shows
 * everywhere except /login (the proxy keeps signed-out visitors on /login).
 */
export function NavBar({ t, hasProfile }: { t: Dict; hasProfile: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const signedIn = pathname !== "/login";
  async function signOut() {
    await createSupabaseBrowserClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  const links: NavLink[] = hasProfile
    ? [
        { href: "/dashboard", label: t.navDashboard, icon: LayoutDashboardIcon },
        { href: "/add", label: t.navAdd, icon: PlusIcon },
        { href: "/chat", label: t.navChat, icon: MessageCircleIcon },
        { href: "/goals", label: t.navGoals, icon: TargetIcon },
        { href: "/insights", label: t.navInsights, icon: LightbulbIcon },
      ]
    : [];
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border/70 bg-card/95">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center gap-1 px-4 sm:px-6">
          <Link
            href={hasProfile ? "/dashboard" : "/setup"}
            className={cn("me-auto rounded-md text-xl font-bold tracking-tight text-primary", focusRing)}
          >
            {t.appName}
          </Link>
          {hasProfile && (
            <nav aria-label={t.navMain} className="hidden items-center gap-0.5 sm:flex">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={isActive(l.href) ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                    focusRing,
                    isActive(l.href) && "bg-secondary text-foreground",
                  )}
                >
                  {l.label}
                </Link>
              ))}
            </nav>
          )}
          {hasProfile && (
            <Link
              href="/setup"
              aria-current={isActive("/setup") ? "page" : undefined}
              className={cn(
                "ms-1 inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground",
                focusRing,
                isActive("/setup") && "bg-secondary text-foreground",
              )}
            >
              <SettingsIcon className="size-5" aria-hidden />
              <span className="sr-only">{t.navSetup}</span>
            </Link>
          )}
          {signedIn && (
            <button
              type="button"
              onClick={signOut}
              className={cn(
                "ms-1 inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground",
                focusRing,
              )}
            >
              <LogOutIcon className="size-5 rtl:rotate-180" aria-hidden />
              <span className="sr-only">{t.signOut}</span>
            </button>
          )}
        </div>
      </header>

      {hasProfile && (
        <nav
          aria-label={t.navMain}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] sm:hidden"
        >
          <ul className="grid grid-cols-5">
            {links.map((l) => {
              const active = isActive(l.href);
              const Icon = l.icon;
              return (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground",
                      focusRing,
                      active && "text-primary",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                        active && "bg-primary/12",
                      )}
                    >
                      <Icon className="size-5" aria-hidden />
                    </span>
                    {l.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </>
  );
}

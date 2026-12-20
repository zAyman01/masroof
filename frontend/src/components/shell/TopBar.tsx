"use client";

import Link from "next/link";
import { useRef } from "react";
import { EllipsisVerticalIcon, BookOpenIcon, LightbulbIcon, ListTreeIcon, LogOutIcon, SettingsIcon } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { Dict } from "@/lib/i18n";
import { useSignOut } from "@/lib/use-sign-out";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const iconBtn = "inline-flex size-11 items-center justify-center rounded-md text-ink-2 hover:bg-paper hover:text-ink";
const menuItem = "flex h-12 w-full items-center gap-3 rounded-sm px-3 text-start text-ink hover:bg-paper-2";

/**
 * Below `lg`: the brand, the theme, and a menu with settings and sign out (kept off the bar so sign
 * out is never one stray tap away). The menu is a native popover: light dismiss, Escape and focus
 * return come from the browser. It clears the status bar (safe area) in an installed app.
 */
export function TopBar({ t, hasProfile }: { t: Dict; hasProfile: boolean }) {
  const menu = useRef<HTMLDivElement>(null);
  const close = () => menu.current?.hidePopover();
  const signOut = useSignOut();
  return (
    <header className="paper-stock-2 sticky top-0 z-20 border-b border-rule pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-1 ps-[max(1rem,env(safe-area-inset-left))] pe-[max(0.5rem,env(safe-area-inset-right))] sm:ps-[max(1.5rem,env(safe-area-inset-left))] sm:pe-[max(1.5rem,env(safe-area-inset-right))]">
        <Link href={hasProfile ? "/dashboard" : "/setup"} className={cn("me-auto inline-flex min-h-11 items-center rounded-lg", focusRing)}>
          <Logo />
        </Link>
        <ThemeToggle t={t} />
        <button type="button" popoverTarget="app-menu" className={cn(iconBtn, focusRing)}>
          <EllipsisVerticalIcon className="size-5" aria-hidden />
          <span className="sr-only">{t.navMenu}</span>
        </button>
        <div
          ref={menu}
          id="app-menu"
          popover="auto"
          className="paper-stock m-0 w-56 rounded-sm p-1.5 shadow-(--shadow-2) inset-auto end-3 top-[calc(env(safe-area-inset-top)+3.5rem)] ring-1 ring-rule"
        >
          {hasProfile && (
            <Link href="/channels" onClick={close} className={cn(menuItem, focusRing)}>
              <ListTreeIcon className="size-5 text-ink-2" aria-hidden />
              {t.navChannels}
            </Link>
          )}
          {hasProfile && (
            <Link href="/daftar" onClick={close} className={cn(menuItem, focusRing)}>
              <BookOpenIcon className="size-5 text-ink-2" aria-hidden />
              {t.navDaftar}
            </Link>
          )}
          {hasProfile && (
            <Link href="/insights" onClick={close} className={cn(menuItem, focusRing)}>
              <LightbulbIcon className="size-5 text-ink-2" aria-hidden />
              {t.navInsights}
            </Link>
          )}
          {hasProfile && (
            <Link href="/settings" onClick={close} className={cn(menuItem, focusRing)}>
              <SettingsIcon className="size-5 text-ink-2" aria-hidden />
              {t.navSetup}
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              close();
              void signOut();
            }}
            className={cn(menuItem, "text-margin", focusRing)}
          >
            <LogOutIcon className="size-5 rtl:rotate-180" aria-hidden />
            {t.signOut}
          </button>
        </div>
      </div>
    </header>
  );
}

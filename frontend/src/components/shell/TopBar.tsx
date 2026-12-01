"use client";

import Link from "next/link";
import { LogOutIcon, SettingsIcon } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { Dict } from "@/lib/i18n";
import { signOut } from "@/lib/sign-out";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const iconBtn = "inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground";

/** Brand, theme, settings and sign out. Below `lg` only; the sidebar carries them on desktop. */
export function TopBar({ t, hasProfile }: { t: Dict; hasProfile: boolean }) {
  return (
    <header className="sticky top-0 z-20 border-b border-border/70 bg-card/95 backdrop-blur lg:hidden">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-1 px-4 sm:px-6">
        <Link href={hasProfile ? "/dashboard" : "/setup"} className={cn("me-auto rounded-lg", focusRing)}>
          <Logo />
        </Link>
        <ThemeToggle t={t} />
        {hasProfile && (
          <Link href="/setup" className={cn(iconBtn, focusRing)}>
            <SettingsIcon className="size-5" aria-hidden />
            <span className="sr-only">{t.navSetup}</span>
          </Link>
        )}
        <button
          type="button"
          onClick={signOut}
          className={cn(iconBtn, focusRing)}
        >
          <LogOutIcon className="size-5 rtl:rotate-180" aria-hidden />
          <span className="sr-only">{t.signOut}</span>
        </button>
      </div>
    </header>
  );
}

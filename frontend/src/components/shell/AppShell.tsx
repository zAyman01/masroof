"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Sidebar } from "./Sidebar";
import { TabBar } from "./TabBar";
import { TopBar } from "./TopBar";

/**
 * Signed-in layout: top bar and bottom tabs below `lg`, sidebar from `lg`. Content never sits
 * under the tab bar (padding reserves its height plus the safe area), and focus moves to the
 * main region after each navigation so keyboard and screen-reader users land on the new page.
 * Before setup only the top bar shows (no tabs, no sidebar).
 */
export function AppShell({ t, hasProfile, children }: { t: Dict; hasProfile: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);
  const wide = pathname === "/dashboard";
  return (
    <>
      <TopBar t={t} hasProfile={hasProfile} />
      {hasProfile && <Sidebar t={t} />}
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className={cn(
          "mx-auto w-full flex-1 px-4 pt-6 outline-none sm:px-6",
          hasProfile && "pb-[calc(var(--tab-height)+env(safe-area-inset-bottom)+1.5rem)] lg:ps-[calc(15rem+1.5rem)] lg:pb-10",
          !hasProfile && "pb-16",
          wide ? "max-w-3xl lg:max-w-[calc(1200px+15rem)]" : "max-w-3xl lg:max-w-[calc(46rem+15rem)]",
        )}
      >
        {children}
      </main>
      {hasProfile && <TabBar t={t} />}
    </>
  );
}

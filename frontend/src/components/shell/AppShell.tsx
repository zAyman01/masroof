"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Sidebar } from "./Sidebar";
import { TabBar } from "./TabBar";
import { TopBar } from "./TopBar";

/**
 * Signed-in layout: the page is a sheet of ledger paper on the desk. Top bar and bottom tabs below
 * `lg`, sidebar from `lg`. Content never sits under the tab bar (padding reserves its height plus the
 * safe area), and focus moves to the main region after each navigation so keyboard and screen-reader
 * users land on the new page. Before setup only the top bar shows (no tabs, no sidebar).
 */
export function AppShell({ t, hasProfile, hasSpendingChannels = false, children }: { t: Dict; hasProfile: boolean; hasSpendingChannels?: boolean; children: ReactNode }) {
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
      <TopBar t={t} hasProfile={hasProfile} hasSpendingChannels={hasSpendingChannels} />
      {hasProfile && <Sidebar t={t} hasSpendingChannels={hasSpendingChannels} />}
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className={cn(
          "mx-auto w-full flex-1 pt-3 ps-[max(0.5rem,env(safe-area-inset-left))] pe-[max(0.5rem,env(safe-area-inset-right))] outline-none sm:px-6 sm:pt-6",
          hasProfile && "pb-[calc(var(--tab-height)+env(safe-area-inset-bottom)+3rem)] lg:ps-[calc(15rem+1.5rem)] lg:pe-6 lg:pb-10",
          !hasProfile && "pb-[max(4rem,env(safe-area-inset-bottom))]",
          wide ? "max-w-3xl lg:max-w-[calc(1240px+15rem)]" : "max-w-3xl lg:max-w-[calc(48rem+15rem)]",
        )}
      >
        <div key={pathname} className="page-enter sheet foxing min-h-[60dvh] px-3 py-5 sm:px-8 sm:py-8">
          {children}
        </div>
      </main>
      {hasProfile && <TabBar t={t} />}
    </>
  );
}

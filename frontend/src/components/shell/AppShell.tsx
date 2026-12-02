"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, ViewTransition, type ReactNode } from "react";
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
 *
 * The sheet is keyed by pathname inside a `<ViewTransition>`: nav links tag their navigation
 * `turn-forward` or `turn-back` and the page turns around the spine. Untyped transitions (browser
 * back, `router.refresh()`, same-route updates) do not turn.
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
          "mx-auto w-full flex-1 px-2 pt-3 outline-none sm:px-6 sm:pt-6",
          hasProfile && "pb-[calc(var(--tab-height)+env(safe-area-inset-bottom)+1.5rem)] lg:ps-[calc(15rem+1.5rem)] lg:pb-10",
          !hasProfile && "pb-16",
          wide ? "max-w-3xl lg:max-w-[calc(1240px+15rem)]" : "max-w-3xl lg:max-w-[calc(48rem+15rem)]",
        )}
      >
        <ViewTransition
          key={pathname}
          default="none"
          enter={{ "turn-forward": "turn-in", "turn-back": "turn-in-back", default: "none" }}
          exit={{ "turn-forward": "turn-out", "turn-back": "turn-out-back", default: "none" }}
        >
          <div className="sheet grain foxing min-h-[60vh] px-4 py-6 sm:px-8 sm:py-8">{children}</div>
        </ViewTransition>
      </main>
      {hasProfile && <TabBar t={t} />}
    </>
  );
}

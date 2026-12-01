"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isActive, TAB_ITEMS } from "@/lib/nav";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** Phone and tablet navigation: four labelled tabs, Ask raised in the middle. Hidden from `lg`. */
export function TabBar({ t }: { t: Dict }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label={t.navMain}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-2)] lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-4">
        {TAB_ITEMS.map(({ href, labelKey, icon: Icon, primary }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors",
                  focusRing,
                  active && "text-primary",
                )}
              >
                {primary ? (
                  <span className="-mt-6 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-2)] ring-4 ring-card transition-transform active:scale-95 motion-reduce:transition-none">
                    <Icon className="size-6" aria-hidden />
                  </span>
                ) : (
                  <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-primary/12")}>
                    <Icon className="size-5" aria-hidden />
                  </span>
                )}
                <span className={cn(active && "font-semibold")}>{t[labelKey]}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Pen } from "@/components/motion/Pen";
import { useDir } from "@/components/motion/MotionRoot";
import { isActive, navDirection, TAB_ITEMS } from "@/lib/nav";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Phone and tablet navigation: a paper strip with four labelled tabs, Ask raised in green ink in the
 * middle. The active tab is underlined by a pen stroke that slides between tabs and redraws. Hidden from `lg`.
 */
export function TabBar({ t }: { t: Dict }) {
  const pathname = usePathname();
  const dir = useDir();
  const activeIndex = TAB_ITEMS.findIndex((i) => isActive(pathname, i.href));
  return (
    <nav
      aria-label={t.navMain}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-paper-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_-12px_rgb(0_0_0/0.3)] lg:hidden"
    >
      <ul className="relative mx-auto grid max-w-lg grid-cols-4">
        {TAB_ITEMS.map(({ href, labelKey, icon: Icon, primary }) => {
          const active = isActive(pathname, href);
          const turn = navDirection(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                transitionTypes={turn ? [turn] : undefined}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-ink-2 transition-colors",
                  focusRing,
                  active && "font-bold text-green",
                )}
              >
                {primary ? (
                  <span className="-mt-6 flex size-12 items-center justify-center rounded-full bg-green text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] ring-4 ring-paper-2 transition-transform active:scale-95 motion-reduce:transition-none">
                    <Icon className="size-6" aria-hidden />
                  </span>
                ) : (
                  <Icon className="size-5" aria-hidden />
                )}
                <span>{t[labelKey]}</span>
              </Link>
            </li>
          );
        })}
        {activeIndex >= 0 && (
          <li
            aria-hidden
            className="pointer-events-none absolute bottom-1.5 start-0 h-2 w-1/4 px-5 text-green transition-transform duration-500 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none"
            style={{ transform: `translateX(${(dir === "rtl" ? -100 : 100) * activeIndex}%)` }}
          >
            <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="size-full overflow-visible rtl:-scale-x-100">
              <Pen key={activeIndex} d="M2 5 C30 2 70 7 98 3" delay={0.2} duration={0.4} vectorEffect="non-scaling-stroke" />
            </svg>
          </li>
        )}
      </ul>
    </nav>
  );
}

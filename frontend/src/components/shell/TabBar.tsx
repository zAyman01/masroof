"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Pen } from "@/components/motion/Pen";
import { useDir } from "@/components/motion/MotionRoot";
import { isActive, TAB_ITEMS } from "@/lib/nav";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const COLS = TAB_ITEMS.length;

/**
 * Phone and tablet navigation: the notebook's tear-off strip, perforated along its top edge, with
 * all five screens. Ask sits in the centre as a green ink disc lifted off the strip. The active tab
 * is underlined by a pen stroke that slides between tabs and redraws. It clears the home indicator
 * (safe area) in an installed app. Hidden from `lg`.
 */
export function TabBar({ t }: { t: Dict }) {
  const pathname = usePathname();
  const dir = useDir();
  const activeIndex = TAB_ITEMS.findIndex((i) => isActive(pathname, i.href));
  return (
    <nav
      aria-label={t.navMain}
      className="paper-stock-2 fixed inset-x-0 bottom-0 z-30 ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_22px_-14px_rgb(0_0_0/0.45)] lg:hidden"
    >
      {/* Perforation: where the strip would tear off the page. */}
      <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-[repeating-linear-gradient(90deg,var(--ink-2)_0_3px,transparent_3px_8px)] opacity-50" />
      <ul className="relative mx-auto grid h-(--tab-height) max-w-lg grid-cols-5 px-1">
        {TAB_ITEMS.map(({ href, labelKey, icon: Icon, primary }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="min-w-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full flex-col items-center justify-center gap-1 rounded-md text-[0.6875rem] leading-none font-medium text-ink-2 transition-colors active:text-ink",
                  focusRing,
                  active && "font-bold text-green",
                )}
              >
                {primary ? (
                  <span
                    className={cn(
                      "-mt-7 grid size-13 place-items-center rounded-full bg-green text-paper ring-[5px] ring-paper-2 transition-transform active:scale-95 motion-reduce:transition-none",
                      "shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)]",
                    )}
                  >
                    <Icon className="size-6" aria-hidden />
                  </span>
                ) : (
                  <Icon className="size-[1.375rem]" aria-hidden />
                )}
                <span className="max-w-full truncate px-0.5">{t[labelKey]}</span>
              </Link>
            </li>
          );
        })}
        {activeIndex >= 0 && (
          <li
            aria-hidden
            className="pointer-events-none absolute bottom-1 start-1 h-2 px-4 text-green transition-transform duration-500 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none"
            style={{ width: `calc((100% - 0.5rem) / ${COLS})`, transform: `translateX(${(dir === "rtl" ? -100 : 100) * activeIndex}%)` }}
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

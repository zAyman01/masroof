"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useRef, useSyncExternalStore, type MouseEvent } from "react";
import type { Dict } from "@/lib/i18n";
import { canAnimateTheme, circleReveal } from "@/lib/reveal";
import { resolveTheme, THEME_KEY, type Theme } from "@/lib/theme";

const ORDER: Theme[] = ["light", "dark"];

function stored(): Theme {
  try {
    return resolveTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "light";
  }
}

const listeners = new Set<() => void>();
function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * Toggles between light and dark themes and persists the choice. Where View Transitions exist
 * (and motion is allowed) the new theme spreads as a circle from the button; otherwise it flips at
 * once. A click during a running reveal finishes that one instantly and flips without animating.
 */
export function ThemeToggle({ t }: { t: Dict }) {
  // Server and hydration render "light"; the stored choice applies right after, with no mismatch.
  const theme = useSyncExternalStore(subscribe, stored, () => "light" as Theme);
  const running = useRef<ViewTransition | null>(null);
  const next = (e: MouseEvent<HTMLButtonElement>) => {
    const n = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
    const apply = () => {
      try {
        localStorage.setItem(THEME_KEY, n);
      } catch {}
      listeners.forEach((l) => l());
      document.documentElement.classList.toggle("dark", n === "dark");
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!canAnimateTheme(document, reduced, running.current !== null)) {
      running.current?.skipTransition();
      apply();
      return;
    }
    const { cx, cy, r } = circleReveal(e.currentTarget.getBoundingClientRect(), window.innerWidth, window.innerHeight);
    const vt = document.startViewTransition(apply);
    running.current = vt;
    vt.updateCallbackDone.catch(() => {});
    vt.ready
      .then(() =>
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${cx}px ${cy}px)`, `circle(${r}px at ${cx}px ${cy}px)`] },
          { duration: 700, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" },
        ),
      )
      .catch(() => {});
    vt.finished
      .catch(() => {})
      .finally(() => {
        if (running.current === vt) running.current = null;
      });
  };
  const Icon = theme === "dark" ? MoonIcon : SunIcon;
  const label = theme === "dark" ? t.themeDark : t.themeLight;
  return (
    <button
      type="button"
      onClick={next}
      aria-label={label}
      title={label}
      className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}

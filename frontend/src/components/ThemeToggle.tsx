"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useState } from "react";
import type { Dict } from "@/lib/i18n";
import { resolveTheme, THEME_KEY, type Theme } from "@/lib/theme";

const ORDER: Theme[] = ["system", "light", "dark"];

function stored(): Theme {
  try {
    const s = localStorage.getItem(THEME_KEY);
    return s === "light" || s === "dark" ? s : "system";
  } catch {
    return "system";
  }
}

/** Cycles system, light, dark. Persists the choice and flips the `dark` class at once. */
export function ThemeToggle({ t }: { t: Dict }) {
  const [theme, setTheme] = useState<Theme>(() => (typeof window === "undefined" ? "system" : stored()));
  const next = () => {
    const n = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
    setTheme(n);
    try {
      if (n === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, n);
    } catch {}
    const dark = resolveTheme(n === "system" ? null : n, window.matchMedia("(prefers-color-scheme: dark)").matches) === "dark";
    document.documentElement.classList.toggle("dark", dark);
  };
  const Icon = theme === "light" ? SunIcon : theme === "dark" ? MoonIcon : MonitorIcon;
  const label = theme === "light" ? t.themeLight : theme === "dark" ? t.themeDark : t.themeSystem;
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

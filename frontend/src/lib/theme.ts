export type Theme = "light" | "dark" | "system";
export const THEME_KEY = "masroof-theme";

export function resolveTheme(stored: string | null, prefersDark: boolean): "light" | "dark" {
  if (stored === "light" || stored === "dark") return stored;
  return prefersDark ? "dark" : "light";
}

/** Runs before first paint so the page never flashes the wrong theme. Mirrors `resolveTheme`. */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("${THEME_KEY}");var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

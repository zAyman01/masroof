export type Theme = "light" | "dark";
export const THEME_KEY = "masroof-theme";

export function resolveTheme(stored: string | null): Theme {
  return stored === "dark" ? "dark" : "light";
}

/** Runs before first paint so the page never flashes the wrong theme. Mirrors `resolveTheme`. */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("${THEME_KEY}");document.documentElement.classList.toggle("dark",s==="dark")}catch(e){}})()`;

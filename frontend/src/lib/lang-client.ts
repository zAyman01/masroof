/**
 * Sets the document language and direction before the first paint, from the `masroof-lang`
 * cookie. The static export bakes Arabic into the HTML, so this is what makes an English user see
 * English (and LTR) from the very first frame instead of after hydration.
 */
export const LANG_INIT_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )masroof-lang=([^;]*)/);var l=m?decodeURIComponent(m[1]):"ar";if(l!=="en"&&l!=="ar"){l="ar";}var d=document.documentElement;d.setAttribute("lang",l);d.setAttribute("dir",l==="ar"?"rtl":"ltr");if(l==="en"){var k=document.createElement("link");k.rel="preload";k.href="/fonts/playpen-sans-arabic-latin.woff2";k.as="font";k.type="font/woff2";k.crossOrigin="anonymous";document.head.appendChild(k);}}catch(e){}})();`;

export const LANG_COOKIE = "masroof-lang";
const YEAR = 60 * 60 * 24 * 365;

export type Lang = "ar" | "en";

/** The language cookie is readable by the browser so the first paint can pick a language. */
export function readLangCookie(): Lang | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${LANG_COOKIE}=`));
  const value = match?.slice(LANG_COOKIE.length + 1);
  return value === "en" || value === "ar" ? value : null;
}

export function writeLangCookie(lang: Lang): void {
  if (typeof document === "undefined") return;
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=${YEAR}; samesite=lax`;
}

/** Applies a language to the document itself, the way LANG_INIT_SCRIPT does before the first paint. */
export function applyLang(lang: Lang): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("lang", lang);
  document.documentElement.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
}

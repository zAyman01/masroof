import ar from "@/locales/ar.json";
import en from "@/locales/en.json";

/**
 * Every UI string, in Arabic and English. `ar` is the source of truth for the key set; `en` must
 * have exactly the same keys (enforced by the `Dict` type and a unit test). The strings live in
 * `src/locales/*.json` so the client can load one language at a time and switch without asking
 * the backend for anything.
 */
export type Lang = "ar" | "en";
export type DictKey = keyof typeof ar;
export type Dict = Record<DictKey, string>;

export const DICTS: Record<Lang, Dict> = { ar, en };

export function dict(lang: Lang): Dict {
  return DICTS[lang];
}

export function dirOf(lang: Lang): "rtl" | "ltr" {
  return lang === "ar" ? "rtl" : "ltr";
}

/** Latin digits to Arabic-Indic, for small numbers outside formatMoney (days, ids, dates). */
export function localDigits(text: string | number, lang: Lang): string {
  const s = String(text);
  return lang === "ar" ? s.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]) : s;
}

/** D/M from YYYY-MM-DD, in the language's digits. */
export function shortDate(date: string, lang: Lang): string {
  const [, m, d] = date.split("-");
  return localDigits(`${Number(d)}/${Number(m)}`, lang);
}

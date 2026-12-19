import type { Lang } from "./i18n";

/**
 * The four suggested spending-channel kind names. The stored kind name is the user's data
 * (they can rename a channel), so only the display is translated: an Arabic interface shows
 * "فيزا المرتب" while the backend keeps "Payroll card".
 */
const PRESETS: Record<string, { ar: string; en: string }> = {
  "payroll card": { ar: "فيزا المرتب", en: "Payroll card" },
  cash: { ar: "كاش", en: "Cash" },
  spending: { ar: "المصروف", en: "Spending" },
  savings: { ar: "الادخار", en: "Savings" },
};

/** The kind name in the interface language; anything the user typed is returned unchanged. */
export function channelKindName(kindName: string, lang: Lang): string {
  const preset = PRESETS[kindName.trim().toLowerCase().replace(/\s+/g, " ")];
  if (!preset) return kindName;
  return lang === "ar" ? preset.ar : preset.en;
}

import type { Piasters } from "@masroof/domain/types";
import { localDigits, type Lang } from "./i18n";

/** Axis-sized money: 12.5K, 2.5M, 600. Whole-EGP display rounding only; Arabic gets Arabic digits and words. */
export function compactMoney(p: Piasters, lang: Lang): string {
  const egp = Math.round(Math.abs(p) / 100);
  const sign = p < 0 ? "-" : "";
  let text: string;
  let suffix = "";
  if (egp >= 1_000_000 || egp >= 1000) {
    const million = egp >= 1_000_000;
    const tenths = Math.round(egp / (million ? 100_000 : 100));
    text = tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
    suffix = million ? (lang === "ar" ? " مليون" : "M") : lang === "ar" ? " ألف" : "K";
  } else {
    text = String(egp);
  }
  const num = lang === "ar" ? localDigits(text, "ar").replace(".", "٫") : text;
  return `${sign}${num}${suffix}`;
}

/** Fills `{name}` placeholders in an i18n template; unknown placeholders stay as written. */
export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

import { formatMoney } from "@masroof/domain/money";
import type { Piasters } from "@masroof/domain/types";
import { localDigits, type Lang } from "./i18n";

const STEPS = [
  { at: 1_000_000_000, en: "B", ar: " مليار" },
  { at: 1_000_000, en: "M", ar: " مليون" },
  { at: 1000, en: "K", ar: " ألف" },
] as const;

/**
 * Axis-sized money: 600, 12.5K, 2.5M, 1.2B (Arabic: ١٢٫٥ ألف, ٢٫٥ مليون, ١٫٢ مليار). One decimal at
 * most, dropped when it is zero; a value that rounds up to the next unit moves to it (999,950 is 1M,
 * never 1000K). Whole-EGP display rounding only; Arabic gets Arabic digits.
 */
export function compactMoney(p: Piasters, lang: Lang): string {
  const egp = Math.round(Math.abs(p) / 100);
  const sign = p < 0 ? "-" : "";
  let text = String(egp);
  let suffix = "";
  for (let i = 0; i < STEPS.length; i++) {
    const step = STEPS[i];
    if (egp < step.at * 0.99995) continue;
    let tenths = Math.round((egp / step.at) * 10);
    let unit: (typeof STEPS)[number] = step;
    // 999.96K rounds to 1000K: carry it into the next unit up.
    if (tenths >= 10_000 && i > 0) {
      unit = STEPS[i - 1];
      tenths = Math.round((egp / unit.at) * 10);
    }
    text = tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
    suffix = lang === "ar" ? unit.ar : unit.en;
    break;
  }
  const num = lang === "ar" ? localDigits(text, "ar").replace(".", "٫") : text;
  return `${sign}${num}${suffix}`;
}

/**
 * Money for a fixed-width place on the page: the exact figure (formatMoney) while it is under `from`
 * pounds, the compact one with the currency above it (1.3M EGP, ١٫٣ مليون ج.م). Pair it with the
 * exact figure for assistive tech or a title wherever it compacts.
 */
export function fitMoney(p: Piasters, lang: Lang, from = 100_000): string {
  if (Math.abs(p) < from * 100) return formatMoney(p, lang);
  return `${compactMoney(p, lang)} ${lang === "ar" ? "ج.م" : "EGP"}`;
}

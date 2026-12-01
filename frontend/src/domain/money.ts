import { normalizeDigits } from "./text";
import type { Piasters } from "./types";

const DECIMAL_RE = /^\d+(\.\d{1,2})?$/;

/**
 * Parse an EGP amount into integer piasters. Accepts Arabic-Indic digits and
 * thousands/decimal separators. Throws on non-numeric, negative, or more than
 * 2 decimals. Parses the decimal string directly: no float math.
 */
export function toPiasters(egp: string | number): Piasters {
  if (typeof egp === "number" && !Number.isFinite(egp)) {
    throw new Error(`Invalid amount: ${egp}`);
  }
  const text = normalizeDigits(String(egp).trim());
  if (!DECIMAL_RE.test(text)) throw new Error(`Invalid amount: ${String(egp)}`);
  const [whole, frac = ""] = text.split(".");
  const piasters = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(piasters)) throw new Error(`Amount too large: ${String(egp)}`);
  return piasters;
}

/** a / b rounded half up. Throws if b <= 0, a < 0, or either is not an integer. */
export function divRoundHalfUp(a: Piasters, b: number): Piasters {
  if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Error("divRoundHalfUp: integers only");
  if (b <= 0) throw new Error("divRoundHalfUp: divisor must be > 0");
  if (a < 0) throw new Error("divRoundHalfUp: dividend must be >= 0");
  const q = Math.floor(a / b);
  const r = a - q * b;
  return r * 2 >= b ? q + 1 : q;
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/**
 * en: `1,234.50 EGP`; ar: `١٬٢٣٤٫٥٠ ج.م`. Whole pounds show no decimals,
 * otherwise 2. Thousands grouped. Negative amounts get a `-` prefix.
 */
export function formatMoney(p: Piasters, locale: "ar" | "en"): string {
  if (!Number.isInteger(p)) throw new Error(`formatMoney: piasters must be an integer, got ${p}`);
  const abs = Math.abs(p);
  const pounds = Math.floor(abs / 100);
  const cents = abs % 100;
  let text = String(pounds).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (cents !== 0) text += `.${String(cents).padStart(2, "0")}`;
  const sign = p < 0 ? "-" : "";
  if (locale === "en") return `${sign}${text} EGP`;
  const ar = text.replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]).replace(/,/g, "٬").replace(/\./g, "٫");
  return `${sign}${ar} ج.م`;
}

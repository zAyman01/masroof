const ARABIC_INDIC_ZERO = 0x0660;

/**
 * Arabic-Indic digits -> Latin, removes thousands separators (`٬` and `,`),
 * maps the Arabic decimal separator `٫` to `.`.
 */
export function normalizeDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - ARABIC_INDIC_ZERO))
    .replace(/[٬,]/g, "")
    .replace(/٫/g, ".");
}

const MERCHANT_MAX = 60;

/** lowercase, collapse whitespace, trim, unify Arabic letter variants. No length cap. */
export function foldText(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

/** trim, lowercase, collapse whitespace, unify Arabic letter variants, cap at 60 chars. */
export function normalizeMerchant(s: string): string {
  return foldText(s).slice(0, MERCHANT_MAX).trimEnd();
}

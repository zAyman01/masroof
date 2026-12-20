import type { DictKey, Lang } from "./i18n";

/**
 * The slice of the progress strip to draw. Up to ten boxes fit one row; a longer
 * plan shows ten boxes around the next unpaid installment (keeping four recent
 * checks in view, and filling the row at either end), expandable to the whole plan.
 */
export function progressWindow(total: number, paid: number, options: { expanded?: boolean } = {}): { start: number; count: number; long: boolean } {
  const count = options.expanded ? total : Math.min(total, 10);
  const start = Math.max(0, Math.min(paid - 4, total - count));
  return { start, count, long: total > 10 };
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date with a named month, in the language's script but with Latin digits:
 * `12 أبريل 2027` / `12 Apr 2027`. UTC keeps the calendar day stable everywhere.
 */
export function namedDate(date: string, lang: Lang): string {
  const match = DATE.exec(date);
  if (!match) return date;
  const value = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: lang === "ar" ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
}

/** The row status as a dictionary key. */
export function rowStatusKey(status: "unpaid" | "partially_paid" | "settled"): DictKey {
  if (status === "settled") return "daftarSettled";
  return status === "partially_paid" ? "daftarPartial" : "daftarUnpaid";
}

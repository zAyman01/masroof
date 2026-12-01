import { foldText, normalizeDigits } from "@masroof/domain/text";
import type { LedgerRow } from "./dashboard";

export type LedgerFilter = { query: string; type: "all" | "income" | "expense"; nature: "all" | "fixed" | "variable" };

const fold = (s: string) => foldText(normalizeDigits(s));

/** Rows matching the filter, order kept. The query matches merchant, note and both category names. */
export function filterRows(rows: LedgerRow[], f: LedgerFilter): LedgerRow[] {
  const q = fold(f.query);
  return rows.filter(
    (r) =>
      (f.type === "all" || r.type === f.type) &&
      (f.nature === "all" || r.nature === f.nature) &&
      (q === "" || [r.merchantNorm, r.note, r.nameAr, r.nameEn].some((s) => fold(s).includes(q))),
  );
}

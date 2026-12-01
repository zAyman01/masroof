import type { Category, Nature, Piasters, Txn } from "@masroof/domain/types";

export type LedgerRow = {
  id: number;
  date: string;
  amount: Piasters;
  type: "income" | "expense";
  nature: Nature;
  categoryKey: string;
  nameAr: string;
  nameEn: string;
  note: string;
  merchantNorm: string;
};

/** Ledger rows, newest first: date descending, then id descending. */
export function ledgerRows(txns: Txn[], categories: Record<number, Category>): LedgerRow[] {
  return [...txns]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map((t) => {
      const c = categories[t.categoryId];
      return {
        id: t.id,
        date: t.date,
        amount: t.amount,
        type: t.type,
        nature: t.nature,
        categoryKey: c?.key ?? "",
        nameAr: c?.nameAr ?? "",
        nameEn: c?.nameEn ?? "",
        note: t.note,
        merchantNorm: t.merchantNorm,
      };
    });
}

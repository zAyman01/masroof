import type { Category, Nature, Piasters, Txn } from "@/domain/types";

export type CategoryTotal = { key: string; nameAr: string; nameEn: string; nature: Nature; total: Piasters };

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

/** Expense totals per category for the given txns, largest first (ties by key). */
export function categoryTotals(txns: Txn[], categories: Record<number, Category>): CategoryTotal[] {
  const totals = new Map<number, Piasters>();
  for (const t of txns) {
    if (t.type !== "expense") continue;
    totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) + t.amount);
  }
  return [...totals]
    .flatMap(([id, total]) => {
      const c = categories[id];
      return c ? [{ key: c.key, nameAr: c.nameAr, nameEn: c.nameEn, nature: c.nature, total }] : [];
    })
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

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

/** Share of `part` in `part + rest` as a whole percent (0 when both are 0). Display only. */
export function sharePercent(part: Piasters, rest: Piasters): number {
  const total = part + rest;
  return total > 0 ? Math.round((part * 100) / total) : 0;
}

import type { Category, Nature, Piasters, Txn } from "./types";

export type CategoryTotal = { key: string; nameAr: string; nameEn: string; nature: Nature; total: Piasters };

/**
 * Expense totals per (category, effective nature), largest first (ties by key, then nature).
 * Nature is the txn's own (nature_override applied), so a fixed-overridden charge in a variable
 * category is a separate fixed row, matching the ledger tags and the safe-to-spend split.
 */
export function categoryTotals(txns: Txn[], categories: Record<number, Category>): CategoryTotal[] {
  const totals = new Map<string, { categoryId: number; nature: Nature; total: Piasters }>();
  for (const t of txns) {
    if (t.type !== "expense") continue;
    const k = `${t.categoryId}:${t.nature}`;
    const cur = totals.get(k) ?? { categoryId: t.categoryId, nature: t.nature, total: 0 };
    cur.total += t.amount;
    totals.set(k, cur);
  }
  return [...totals.values()]
    .flatMap(({ categoryId, nature, total }) => {
      const c = categories[categoryId];
      return c ? [{ key: c.key, nameAr: c.nameAr, nameEn: c.nameEn, nature, total }] : [];
    })
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key) || a.nature.localeCompare(b.nature));
}

/** Share of `part` in `part + rest` as a whole percent (0 when both are 0). Display only. */
export function sharePercent(part: Piasters, rest: Piasters): number {
  const total = part + rest;
  return total > 0 ? Math.round((part * 100) / total) : 0;
}

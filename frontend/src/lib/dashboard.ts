import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { SafeToSpend } from "@masroof/domain/formulas";
import type { CyclePoint, DailySeries } from "@masroof/domain/series";
import type { Category, Cycle, Nature, Piasters, Txn } from "@masroof/domain/types";

export type LedgerRow = {
  id: number;
  date: string;
  amount: Piasters;
  type: "income" | "expense";
  nature: Nature;
  spendingChannelId?: number | null;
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
        spendingChannelId: t.spendingChannelId ?? null,
        categoryKey: c?.key ?? "",
        nameAr: c?.nameAr ?? "",
        nameEn: c?.nameEn ?? "",
        note: t.note,
        merchantNorm: t.merchantNorm,
      };
    });
}

/** `GET /api/dashboard` response. */
export type DashboardDto = {
  today: string;
  cycle: Cycle;
  safeToSpend: SafeToSpend;
  categoryTotals: CategoryTotal[];
  ledgerRows: LedgerRow[];
  daily: DailySeries;
  history: CyclePoint[];
};

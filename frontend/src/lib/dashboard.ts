import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { SafeToSpend } from "@masroof/domain/formulas";
import type { CyclePoint, DailySeries } from "@masroof/domain/series";
import type { Category, Cycle, Nature, Piasters, Txn } from "@masroof/domain/types";

/** Which installment a linked expense pays: the plan it settles and the row inside it. */
export type InstallmentAttribution = {
  planId: number;
  planName: string;
  rowId: number;
  sequence: number;
  /**
   * The rows a payoff covers, when the expense paid a whole plan off. One expense, many rows:
   * the first one is the row above.
   */
  allocations?: { rowId: number; sequence: number; amount: number }[];
};

/** Which debt a linked expense repays: the debt it reduces. */
export type DebtAttribution = {
  debtId: number;
  debtName: string;
};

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
  /** The installment this expense pays, when it is linked to one. */
  installment?: InstallmentAttribution | null;
  /** The debt this expense repays, when it is linked to one. */
  debt?: DebtAttribution | null;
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
        installment: null,
        debt: null,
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

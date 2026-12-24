import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import {
  ensureSalary,
  listFixedItemRetirements,
  getUser,
  listFixedItems,
  listGoals,
  listInstallmentCancellations,
  listInstallmentPayments,
  listPersonalDebtRepayments,
  listPersonalDebtScheduleRows,
  listPersonalDebtSchedules,
  listPersonalDebts,
  listScheduledInstallments,
  listTxns,
  pendingSalary,
} from "../db/repo";
import { CONFIG } from "@masroof/domain/config";
import { completedCycles, cycleFor } from "@masroof/domain/cycle";
import type { CycleData, LedgerSnapshot } from "@masroof/domain/snapshot";
import type { Category, Txn } from "@masroof/domain/types";

import { listContributionAllocations, toInstallmentsState } from "./installment-state";
import type { InstallmentAttribution } from "./installment-state";
import { toDebtsState } from "./debt-state";
import type { DebtAttribution } from "./debt-state";

/**
 * Build the user's ledger snapshot at `today`. Idempotently adds the current cycle's
 * salary first (simulated for previews). `past` runs from the most recent
 * completed cycle back to the oldest one with at least one txn.
 */
export async function buildSnapshot(db: Db, userId: number, today: string, options: { readOnly?: boolean } = {}): Promise<LedgerSnapshot> {
  const [user, categoryList] = await Promise.all([getUser(db, userId), getCategories(db, userId)]);
  const cycle = cycleFor(today, user.payDay);
  const prefetched = { user, categories: categoryList };
  if (!options.readOnly) await ensureSalary(db, userId, cycle, prefetched);
  const cycles = completedCycles(today, user.payDay, CONFIG.lookbackCycles);
  const rangeStart = cycles.length > 0 ? cycles[cycles.length - 1]!.start : cycle.start;

  const [allTxns, fixedItems, goals, scheduled, installmentPayments, installmentAllocations, installmentCancellations, retirements, debts, debtRepayments, debtSchedules, debtScheduleRows] = await Promise.all([
    listTxns(db, userId, rangeStart, cycle.end),
    listFixedItems(db, userId),
    listGoals(db, userId),
    listScheduledInstallments(db, userId),
    listInstallmentPayments(db, userId),
    listContributionAllocations(db, userId),
    listInstallmentCancellations(db, userId),
    listFixedItemRetirements(db, userId),
    listPersonalDebts(db, userId),
    listPersonalDebtRepayments(db, userId),
    listPersonalDebtSchedules(db, userId),
    listPersonalDebtScheduleRows(db, userId),
  ]);

  const currentTxns: Txn[] = [];
  if (options.readOnly) {
    const salary = await pendingSalary(db, userId, cycle, prefetched);
    if (salary) currentTxns.push({ id: -2, ...salary.row, nature: salary.nature, essential: salary.essential });
  }
  const pastBuckets: Txn[][] = cycles.map(() => []);
  for (const t of allTxns) {
    if (t.date >= cycle.start && t.date <= cycle.end) {
      currentTxns.push(t);
      continue;
    }
    for (let i = 0; i < cycles.length; i++) {
      const c = cycles[i]!;
      if (t.date >= c.start && t.date <= c.end) {
        pastBuckets[i]!.push(t);
        break;
      }
    }
  }

  const past: CycleData[] = cycles.map((c, i) => ({ cycle: c, txns: pastBuckets[i]! }));
  const oldest = past.findLastIndex((c) => c.txns.length > 0);
  return {
    today,
    salary: user.salary,
    current: { cycle, txns: currentTxns },
    past: past.slice(0, oldest + 1),
    categories: Object.fromEntries(categoryList.map((c) => [c.id, c])),
    // The costs that were moved into an installment plan keep their row: they stop reserving from
    // the cycle the move happened in, so the cycles that closed before it keep their reserve.
    fixedItems: [
      ...fixedItems.map((f) => ({ id: f.id, categoryId: f.categoryId, expected: f.expectedAmount, retiredFrom: null })),
      ...retirements.map((r) => ({
        id: r.fixedItemId,
        categoryId: r.categoryId,
        expected: r.expectedAmount,
        retiredFrom: r.retiredFrom,
      })),
    ],
    installments: {
      ...toInstallmentsState(scheduled, installmentPayments, {
        allocations: installmentAllocations,
        cancellations: installmentCancellations,
      }),
      statements: await db.listStatements(userId),
    },
    // The personal debts and the repayments that reduce them: a flexible debt reserves nothing,
    // and a scheduled one reserves the dues that are due by the cycle's end.
    debts: toDebtsState(debts, debtRepayments, debtSchedules, debtScheduleRows),
    goals,
  };
}

/** Newest-first rows with category names, as the dashboard and ledger screens show them. */
export function ledgerRows(
  txns: Txn[],
  categories: Record<number, Category>,
  attributions?: Map<number, InstallmentAttribution>,
  debts?: Map<number, DebtAttribution>,
) {
  return [...txns]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map((t) => {
      const cat = categories[t.categoryId];
      return {
        id: t.id,
        date: t.date,
        amount: t.amount,
        type: t.type,
        nature: t.nature,
        spendingChannelId: t.spendingChannelId ?? null,
        categoryKey: cat?.key ?? "",
        nameAr: cat?.nameAr ?? "",
        nameEn: cat?.nameEn ?? "",
        note: t.note,
        merchantNorm: t.merchantNorm,
        /** The installment this expense pays, when it is linked to one. */
        installment: attributions?.get(t.id) ?? null,
        /** The debt this expense repays, when it is linked to one. */
        debt: debts?.get(t.id) ?? null,
      };
    });
}

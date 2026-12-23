import type { Cycle, Piasters } from "./types";

/**
 * Personal debts: money owed to a person, with no agreed dates.
 *
 * A flexible debt keeps the original amount, the repayments that actually happened and what is
 * left. It has no schedule: no due date, no count and no reserve are ever invented for it, and a
 * promise or a note is never a payment.
 *
 * The repayment itself is a Ledger expense. It is counted once, through the debt, and leaves the
 * ordinary deductions: the money a repayment takes is the money that was owed.
 */

/** One debt: the amount it was owed for, and nothing else. */
export type DebtState = {
  id: number;
  originalAmount: Piasters;
};

/** One repayment of a debt: a Ledger expense that reduces what the debt owes. */
export type DebtRepaymentState = {
  debtId: number;
  transactionId: number;
  amount: Piasters;
  /** The expense's date: it decides the Pay Cycle the repayment counts in. */
  date: string;
};

/** The user's debts and the repayments that reduce them. */
export type DebtsState = {
  debts: DebtState[];
  repayments: DebtRepaymentState[];
};

export const EMPTY_DEBTS: DebtsState = { debts: [], repayments: [] };

/** What the repayments of one debt paid in all. */
export function debtPaid(repayments: DebtRepaymentState[]): Piasters {
  return repayments.reduce((sum, repayment) => sum + repayment.amount, 0);
}

/** What a debt still owes: the original amount minus the repayments that count. Never negative. */
export function debtRemaining(originalAmount: Piasters, repayments: DebtRepaymentState[]): Piasters {
  return Math.max(0, originalAmount - debtPaid(repayments));
}

/**
 * Whether a repayment of `amount` still fits what the debt owes.
 *
 * A debt is never overpaid: the amount has to be positive and the repayments may never add up to
 * more than the original amount.
 */
export function debtRepaymentFits(
  originalAmount: Piasters,
  repayments: DebtRepaymentState[],
  amount: Piasters,
): boolean {
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  return debtPaid(repayments) + amount <= originalAmount;
}

/** The transaction ids of every repayment, for keeping them out of the ordinary deductions. */
export function linkedDebtTxnIds(debts: DebtsState | undefined): Set<number> {
  return new Set((debts?.repayments ?? []).map((repayment) => repayment.transactionId));
}

/**
 * The debts' share of one Pay Cycle.
 *
 * A flexible debt reserves nothing: there is no due date to reserve against, so an informal
 * promise never holds spending room back. The repayments that actually happened count once, in the
 * cycle they were made in, and the unpaid remainder reserves nothing at all.
 */
export function debtImpact(
  debts: DebtsState | undefined,
  cycle: Cycle,
): { actual: Piasters; reserve: Piasters; total: Piasters } {
  const repayments = debts?.repayments ?? [];
  let actual = 0;
  for (const repayment of repayments) {
    if (repayment.date >= cycle.start && repayment.date <= cycle.end) actual += repayment.amount;
  }
  return { actual, reserve: 0, total: actual };
}

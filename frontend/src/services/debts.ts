import type { Cycle } from "@masroof/domain/types";

/**
 * One repayment of a debt, as `/api/debts` returns it: the expense that reduced what the debt
 * owed.
 */
export type DebtRepaymentDto = {
  /** The repayment's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  amount: number;
  date: string;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  spendingChannelId: number | null;
  /** The channel's name; null when the expense has no channel (Unassigned). */
  channelName: string | null;
  merchantNorm: string;
  note: string;
};

/** One debt with its balance. Money is in piasters. */
export type PersonalDebtDto = {
  id: number;
  /** The person the money is owed to, or what it was borrowed for. */
  name: string;
  /** The amount that was owed to begin with. */
  originalAmount: number;
  /** The user's own note. A promise or a note is never a payment. */
  notes: string | null;
  createdAt: number;
  /** What the repayments paid in all. */
  paidAmount: number;
  /** What the debt still owes. */
  remainingAmount: number;
  /** The debt is paid off: nothing is left to repay. */
  settled: boolean;
  /** The repayments that count, newest first. */
  repayments: DebtRepaymentDto[];
};

/** `GET /api/debts`: the debts and this Pay Cycle's numbers. */
export type DebtsDto = {
  today: string;
  cycle: Cycle;
  /** The repayments dated in this Pay Cycle. */
  paidThisCycle: number;
  /** The debts reserve nothing: an undated debt has no due to hold money back. */
  reservedThisCycle: number;
  /** What the debts still owe in all. */
  totalOwed: number;
  debts: PersonalDebtDto[];
};

/** `POST /api/debts`: a new debt. */
export type CreateDebtBody = {
  /** The person the money is owed to, or what it was borrowed for. */
  name: string;
  /** The amount that was owed, in EGP. */
  originalAmount: string;
  /** The user's own note. Blank means none. */
  notes?: string | null;
};

/** `POST /api/debts/:id/preview`: what a repayment would do, before writing anything. */
export type DebtPaymentPreviewDto = {
  debtId: number;
  debtName: string;
  date: string;
  cycle: Cycle;
  inCurrentCycle: boolean;
  amount: number;
  remainingBefore: number;
  /** What the debt still owes after this repayment. */
  remainingAfter: number;
  safeToSpendBefore: { available: number; safePerDay: number };
  safeToSpendAfter: { available: number; safePerDay: number };
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

/** `POST /api/debts/:id/repayments`. */
export type DebtRepaymentResultDto = {
  repaymentId: number;
  transactionId: number;
  debtId: number;
  amount: number;
  date: string;
  replayed: boolean;
};

/** A Ledger expense the user can repay a debt with, with what the picker shows. */
export type LinkableDebtExpenseDto = {
  id: number;
  date: string;
  amount: number;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  spendingChannelId: number | null;
  /** The channel's name; null when the expense has no channel (Unassigned). */
  channelName: string | null;
  merchantNorm: string;
  note: string;
  /** The expense fits what the debt still owes. */
  fits: boolean;
};

/** The page cursor: the rows older than this one. */
export type LinkableCursor = { date: string; id: number };

/** `GET /api/debts/:id/linkable`: the expenses to pick from, and what the debt still owes. */
export type LinkableDebtExpensesDto = {
  expenses: LinkableDebtExpenseDto[];
  /** The next page: the rows older than the last one on this page. */
  nextCursor: LinkableCursor | null;
  /** What the debt still owes: what a candidate has to fit. */
  remaining: number;
};

/** `POST /api/debts/:id/repayments`: the repayment the user records. */
export type PayDebtBody = {
  /** The amount paid, in EGP. */
  amount: string;
  date: string;
  categoryId: number;
  spendingChannelId?: number | null;
  /** The key that makes a retried repayment safe. */
  batchId: string;
};

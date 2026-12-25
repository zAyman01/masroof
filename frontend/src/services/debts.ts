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

/**
 * One dated due of a scheduled debt, as `/api/debts` returns it.
 *
 * A waived due keeps its row: the lender agreed to drop it, so it stops reserving.
 */
export type DebtScheduleRowDto = {
  id: number;
  sequence: number;
  dueDate: string;
  plannedAmount: number;
  /** What the repayments paid of this due. */
  paidAmount: number;
  /** What this due still owes. */
  unpaidAmount: number;
  status: "unpaid" | "partially_paid" | "settled" | "waived";
  waived: boolean;
  /** The day the lender waived this date. */
  waivedOn: string | null;
  /** The due was missed and nothing waived it. */
  overdue: boolean;
};

/**
 * The agreed schedule of one debt.
 *
 * A schedule whose every remaining date was waived is still here with `flexible` set: the
 * agreement keeps its history and the debt reserves nothing.
 */
export type DebtScheduleDto = {
  /** The day the schedule was agreed. */
  activatedOn: string;
  /** What the dues that still stand add up to. */
  total: number;
  /** What the schedule still owes. */
  unpaidAmount: number;
  /** The last due's date: the finish line. */
  finishDate: string | null;
  /** The next due that still owes money. */
  nextDue: { dueDate: string; amount: number } | null;
  /** The next due is late: it was missed and nothing waived it. */
  overdue: boolean;
  /** Every remaining date was waived: the debt is flexible again. */
  flexible: boolean;
  rows: DebtScheduleRowDto[];
};

/** One Borrowed-Money Receipt of a debt: money actually received, never income. */
export type DebtReceiptDto = {
  transactionId: number | null;
  id: number;
  debtId: number;
  amount: number;
  date: string;
  channelId: number | null;
  /** The channel's name; null when the receipt is Unassigned (the user has no channels). */
  channelName: string | null;
  note: string | null;
  /** The receipt was soft-deleted: it stops counting until it is restored. */
  deleted: boolean;
  createdAt: number;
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
  /** An optional reminder date; it never reserves money. */
  repayByDate: string | null;
  createdAt: number;
  /** What the repayments paid in all. */
  paidAmount: number;
  /** What the debt still owes. */
  remainingAmount: number;
  /** The debt is paid off: nothing is left to repay. */
  settled: boolean;
  /** The repayments that count, newest first. */
  repayments: DebtRepaymentDto[];
  /** The agreed schedule of the debt, or null while it is flexible. */
  schedule: DebtScheduleDto | null;
  /** The borrowed-money receipts, newest first; a deleted one stops counting and can be restored. */
  receipts: DebtReceiptDto[];
};

/** `GET /api/debts`: the debts and this Pay Cycle's numbers. */
export type DebtsDto = {
  today: string;
  cycle: Cycle;
  /** The repayments dated in this Pay Cycle. */
  paidThisCycle: number;
  /** What the debts reserve in this Pay Cycle: only the scheduled dues do. */
  reservedThisCycle: number;
  /** What the debts still owe in all. */
  totalOwed: number;
  /** The next due of a scheduled debt: the oldest one that still owes money. */
  nextDue: { debtId: number; debtName: string; dueDate: string; amount: number } | null;
  /** The channel a new receipt lands in by default: last used, else the income source. */
  defaultChannelId: number | null;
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
  repayByDate?: string | null;
};

/** `PATCH /api/debts/:id`: update the debt's own details and reminder date. */
export type UpdateDebtBody = Partial<Pick<CreateDebtBody, "name" | "originalAmount" | "notes">> & {
  repayByDate?: string | null;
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

/** `POST /api/debts/:id/receipts`: the borrowed money the user confirmed. */
export type RecordDebtReceiptBody = {
  /** The actual cash received, in EGP. */
  amount: string;
  date: string;
  spendingChannelId?: number | null;
  note?: string | null;
  /** The key that makes a retried Confirm safe. */
  requestId: string;
};

/** `PATCH /api/debts/receipts/:receiptId`: a correction of the receipt. */
export type EditDebtReceiptBody = {
  amount?: string;
  date?: string;
  spendingChannelId?: number | null;
  note?: string | null;
};

/** `POST /api/debts/:id/schedule`: the dated dues the user reviewed. */
export type ScheduleDebtBody = {
  /** The dated dues, with their amounts in EGP. */
  schedule: { dueDate: string; plannedAmount: string }[];
  /** The total the user reviewed, in EGP. */
  total: string;
  /** The last due's date: the finish line the user reviewed. */
  finishDate: string;
};

/** `POST /api/debts/:id/schedule/waive`: the dates the lender waived. */
export type WaiveDebtDatesBody = {
  rowIds: number[];
};

export type DebtDepositDto = Pick<DebtReceiptDto, "id" | "amount" | "date" | "channelId" | "channelName" | "note"> & {
  category: string;
  categoryNameEn: string;
  categoryNameAr: string;
};

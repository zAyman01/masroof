import type { Cycle } from "@masroof/domain/types";
import type { SafeToSpend } from "@masroof/domain/formulas";

/** A row of a plan's schedule, as `/api/installments` returns it. */
export type InstallmentRowDto = {
  id: number;
  sequence: number;
  dueDate: string;
  plannedAmount: number;
  paidAmount: number;
  status: "unpaid" | "partially_paid" | "settled";
  voided: boolean;
};

/** One linked payment of a plan, as `/api/installments` returns it. */
export type PlanPaymentDto = {
  /** The link's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  rowId: number;
  sequence: number;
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

/** One plan with its derived progress. Money is in piasters. */
export type InstallmentPlanDto = {
  id: number;
  name: string;
  categoryId: number;
  monthlyAmount: number;
  frequency: "monthly";
  anchorDay: number;
  nextDueDate: string;
  provider: string | null;
  purchaseDate: string | null;
  cashPrice: number | null;
  financedAmount: number | null;
  downPaymentAmount: number | null;
  downPaymentDate: string | null;
  priorCount: number | null;
  priorAmount: number | null;
  priorLastPaidDate: string | null;
  notes: string | null;
  createdAt: number;
  remainingAmount: number;
  remainingCount: number;
  totalCount: number;
  paidCount: number;
  /** What the linked payments paid in all. */
  paidAmount: number;
  nextDue: { rowId: number; dueDate: string; amount: number } | null;
  lastDueDate: string | null;
  overdue: boolean;
  completed: boolean;
  rows: InstallmentRowDto[];
  /**
   * The payments linked to the plan's rows. An older API leaves them out, so the page reads them
   * as an empty list when they are missing.
   */
  payments?: PlanPaymentDto[];
};

/** `GET /api/installments`: the Daftar and the Home summary. */
export type DaftarDto = {
  today: string;
  cycle: Cycle;
  reservedThisCycle: number;
  paidThisCycle: number;
  nextDue: { planId: number; planName: string; rowId: number; dueDate: string; amount: number } | null;
  plans: InstallmentPlanDto[];
};

/** `POST /api/installments/:id/preview`: what the payment would do, before writing anything. */
export type PaymentPreviewDto = {
  planId: number;
  planName: string;
  rowId: number;
  dueDate: string;
  date: string;
  cycle: Cycle;
  inCurrentCycle: boolean;
  amount: number;
  unpaidBefore: number;
  /** What the row still owes after this payment. */
  unpaidAfter: number;
  rowStatusAfter: InstallmentRowDto["status"];
  remainingAmountBefore: number;
  remainingAmountAfter: number;
  reserveBefore: number;
  reserveAfter: number;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

/** `POST /api/installments/:id/payments`. */
export type PaymentResultDto = {
  paymentId: number;
  transactionId: number;
  planId: number;
  rowId: number;
  amount: number;
  date: string;
  replayed: boolean;
};

/** A Ledger expense the user can link to a row, with what the picker shows. */
export type LinkableExpenseDto = {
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
  /** The expense fits the row's unpaid remainder. */
  fits: boolean;
};

/** The page cursor: the rows older than this one. */
export type LinkableCursor = { date: string; id: number };

/** `GET /api/installments/:id/linkable`: the expenses to pick from, and the row they must fit. */
export type LinkableExpensesDto = {
  expenses: LinkableExpenseDto[];
  /** The next page: the rows older than the last one on this page. */
  nextCursor: LinkableCursor | null;
  /** What the selected row still owes: what a candidate has to fit. */
  unpaid: number;
  /** The row the candidates are measured against. */
  rowId: number | null;
};

/** The optional facts of a plan. Blank means unknown, never zero. */
export type InstallmentPlanFacts = {
  provider?: string | null;
  purchaseDate?: string | null;
  cashPrice?: string | null;
  financedAmount?: string | null;
  downPaymentAmount?: string | null;
  downPaymentDate?: string | null;
  priorCount?: number | null;
  priorAmount?: string | null;
  priorLastPaidDate?: string | null;
  notes?: string | null;
};

/** `POST /api/installments`: a new plan and the schedule the user reviewed. */
export type CreateInstallmentPlanBody = InstallmentPlanFacts & {
  name: string;
  categoryId?: number;
  /** The regular amount in EGP. */
  monthlyAmount: string;
  nextDueDate: string;
  paymentsRemaining?: number;
  /** The dated rows to save, in EGP. */
  schedule?: { dueDate: string; plannedAmount: string }[];
};

/** `PATCH /api/installments/:id`: a forward edit of a plan. */
export type UpdateInstallmentPlanBody = InstallmentPlanFacts & {
  name?: string;
  categoryId?: number;
  /** The regular amount in EGP. */
  monthlyAmount?: string;
  /** The day of the month the schedule follows. */
  anchorDay?: number;
  /** The new terms of the unpaid payments. */
  schedule?: { id?: number; dueDate: string; plannedAmount: string }[];
  /** The rows the editor saw as paid: the edit is rejected when the plan changed under it. */
  paidRowIds?: number[];
};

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

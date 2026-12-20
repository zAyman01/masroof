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

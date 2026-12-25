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

/** One row of a plan, as the previews show it: what it plans, what it paid and what is left. */
export type PlanRowPreviewDto = {
  rowId: number;
  sequence: number;
  dueDate: string;
  plannedAmount: number;
  paidAmount: number;
  /** What the row still owes. */
  unpaid: number;
};

/** One payoff of a plan: the single expense that settles every row it covers. */
export type PlanSettlementDto = {
  /** The payoff's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  planId: number;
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
  /** The rows the payoff settles, and what it pays in each of them. */
  allocations: { rowId: number; sequence: number; amount: number }[];
};

/** One period during which the plan was cancelled. */
export type PlanCancellationDto = {
  /** The date the cancellation took effect. */
  startedAt: string;
  /** The date the plan was restored; null while the plan stays cancelled. */
  endedAt: string | null;
  /** What was unpaid when the plan was cancelled: the dated snapshot. */
  unpaidAmount: number;
  /** The reason the user gave for cancelling, when they gave one. */
  reason: string | null;
};

/** One plan with its derived progress. Money is in piasters. */
export type GameyaBody = {
  name: string;
  categoryId?: number;
  regularAmount: string;
  nextDueDate: string;
  remainingCount: number;
  frequency: "weekly" | "monthly";
  expectedGross?: string;
  turnDate?: string;
  requestId: string;
};

export type PayoutBody = {
  amount: string;
  date: string;
  spendingChannelId?: number;
  withheldRowId?: number;
  withheldAmount?: string;
  requestId: string;
};

export type GameyaDto = {
  planId: number;
  frequency: GameyaBody["frequency"];
  expectedGross: number | null;
  turnDate: string | null;
  completedGross: number | null;
  grossReceived: number;
  received: boolean;
  payouts: {
    id: number;
    date: string;
    amount: number;
    spendingChannelId: number | null;
    withheldRowId: number | null;
    withheldAmount: number;
  }[];
};

export type InstallmentPlanDto = {
  gameya?: GameyaDto | null;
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
  /**
   * The plan is cancelled: it waits in the history until it is restored. An older API leaves these
   * out, so the page reads them as "not cancelled".
   */
  cancelled?: boolean;
  /** The date the plan was cancelled. */
  cancelledAt?: string | null;
  /** The reason the user gave for cancelling, when they gave one. */
  cancellationReason?: string | null;
  /** What was unpaid when the plan was cancelled: the dated snapshot. */
  cancelledUnpaidAmount?: number | null;
  /** Every cancellation the plan went through, oldest first. */
  cancellations?: PlanCancellationDto[];
  /** The payoffs that settled the plan. */
  settlements?: PlanSettlementDto[];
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

/** `POST /api/installments/:id/settle/preview`: what paying the plan off would do. */
export type SettlePreviewDto = {
  planId: number;
  planName: string;
  today: string;
  /** The date the payoff would be dated: it decides the Pay Cycle it counts in. */
  date: string;
  cycle: Cycle;
  /** The exact sum of the remainders the payoff covers. It is locked. */
  amount: number;
  /** The rows the payoff settles, and what it pays in each of them. */
  allocations: PlanRowPreviewDto[];
  reserveBefore: number;
  reserveAfter: number;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

/** `POST /api/installments/:id/settle`: the one expense the payoff makes. */
export type SettleBody = {
  /** The locked amount, in EGP. */
  amount: string;
  date: string;
  categoryId?: number;
  spendingChannelId?: number | null;
  batchId: string;
};

export type SettleResultDto = {
  settlementId: number;
  transactionId: number;
  planId: number;
  amount: number;
  date: string;
  /** The rows the payoff settles, and what it pays in each of them. */
  allocations: { rowId: number; amount: number }[];
  replayed: boolean;
};

/** `POST /api/installments/:id/cancel/preview`: what cancelling the plan would do. */
export type CancellationPreviewDto = {
  planId: number;
  planName: string;
  today: string;
  cycle: Cycle;
  /** What the plan still owes: the remainders the cancellation voids. */
  unpaidAmount: number;
  /** What the linked payments already paid: it stays. */
  paidAmount: number;
  /** The payments that stay, and their ledger and channel effects. */
  linkedPaymentCount: number;
  reserveBefore: number;
  reserveAfter: number;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  /** A linked expense dated in the future: the cancellation waits until it is corrected. */
  blocked: { transactionId: number; date: string; amount: number; merchantNorm: string } | null;
  /** The rows the cancellation voids, and what each one still owes. */
  rows: PlanRowPreviewDto[];
};

/** `POST /api/installments/:id/restore/preview`: what restoring the plan would do. */
export type RestorePreviewDto = {
  planId: number;
  planName: string;
  today: string;
  cycle: Cycle;
  /** What the plan owes again: the rows that come back with their unpaid portions. */
  unpaidAmount: number;
  /** What of it is overdue. */
  overdueAmount: number;
  reserveBefore: number;
  reserveAfter: number;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  /** Every restored row is settled: the plan comes back completed. */
  becomesCompleted: boolean;
  /** The rows that come back, and what each one still owes. */
  rows: PlanRowPreviewDto[];
};

/** One expense the user can link to the current-cycle due of a moved Fixed Cost. */
export type MoveLinkableExpenseDto = {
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
  /** The expense fits what the due still owes. */
  fits: boolean;
};

/** `POST /api/installments/fixed-items/:id/move/preview`: what the move would do. */
export type MovePreviewDto = {
  fixedItemId: number;
  name: string;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  /** The cost's own expected amount: what it reserves every month. */
  expectedAmount: number;
  today: string;
  cycle: Cycle;
  /** The plan the move would create. */
  plan: {
    name: string;
    categoryId: number;
    monthlyAmount: number;
    nextDueDate: string;
    paymentsRemaining: number;
    rows: { dueDate: string; plannedAmount: number }[];
  };
  /** The whole fixed reserve of this Pay Cycle, before and after the move. */
  fixedTotalBefore: number;
  fixedTotalAfter: number;
  /** The whole installment reserve of this Pay Cycle, before and after the move. */
  installmentTotalBefore: number;
  installmentTotalAfter: number;
  /** The new plan's own reserve in this Pay Cycle. */
  planReserve: number;
  /** What the cost's own category spent in this cycle: the shared-category difference. */
  categorySpent: number;
  /** The due that falls in this cycle, and what it still owes. */
  currentDue: { dueDate: string; amount: number; unpaid: number } | null;
  /** The expenses the user can link to the current-cycle due. */
  linkable: MoveLinkableExpenseDto[];
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment" | "fixed" | "variable">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment" | "fixed" | "variable">;
  defaultChannelId: number | null;
};

/** How the current-cycle due of a moved Fixed Cost is settled. */
export type MovePaymentBody =
  | { mode: "link"; transactionId: number }
  | { mode: "record"; amount: string; date: string; spendingChannelId?: number | null };

/** `POST /api/installments/fixed-items/:id/move`: the terms of the move. */
export type MoveFixedItemBody = {
  name?: string;
  categoryId?: number;
  /** The regular amount in EGP. */
  monthlyAmount?: string;
  nextDueDate: string;
  paymentsRemaining: number;
  /** The payments made before tracking began: a baseline, never a row and never an expense. */
  priorCount?: number | null;
  priorAmount?: string | null;
  priorLastPaidDate?: string | null;
  notes?: string | null;
  /** How the current-cycle due is settled; absent leaves it unpaid on its scheduled date. */
  payment?: MovePaymentBody | null;
  /** The key that makes a retried move safe: one move per request. */
  requestId?: string;
  /** The cost's facts as the user saw them: a cost that changed is a stale request. */
  expected?: { name?: string; categoryId?: number; expectedAmount?: string } | null;
};

/** The preview does not need the request key: only the move does. */
export type MovePreviewBody = Omit<MoveFixedItemBody, "requestId">;

/** `POST /api/installments/fixed-items/:id/move`: what the move did. */
export type MoveResultDto = {
  planId: number;
  fixedItemId: number;
  requestId: string;
  /** The move ran before with this request: nothing was written this time. */
  replayed: boolean;
  paymentId: number | null;
  transactionId: number | null;
};

/** The earliest next due across live plans. */
export function nextPlanDue(plans: InstallmentPlanDto[]) {
  const first = plans
    .filter((plan) => !plan.cancelled && plan.nextDue)
    .sort((a, b) => a.nextDue!.dueDate.localeCompare(b.nextDue!.dueDate))[0];
  return first?.nextDue ? { ...first.nextDue, planId: first.id, planName: first.name } : null;
}

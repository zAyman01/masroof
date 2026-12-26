import type { InstallmentPlan } from "../db/repo";
import type { Gameya, GameyaPayout } from "../db/types";
import type { ScheduleEntry, InstallmentRowStatus } from "@masroof/domain/installments";
import type { Cycle, Piasters } from "@masroof/domain/types";

export const MAX_INSTALLMENTS = 600;

export type InstallmentRowView = {
  id: number;
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  paidAmount: Piasters;
  status: InstallmentRowStatus;
  voided: boolean;
};

/**
 * One linked payment, as the plan's list shows it: the expense and the row it pays.
 *
 * The origin is not here: the ordinary read of the links leaves it out, so the Daftar keeps
 * working before the column that carries it is added.
 */
export type InstallmentPaymentView = {
  /** The link's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  rowId: number;
  sequence: number;
  amount: Piasters;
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
 * One payoff of a plan: the single expense that settles every row it is allocated to.
 *
 * The amount and the allocations are locked while the expense is linked, so the expense and the
 * rows it pays always agree.
 */
export type InstallmentSettlementView = {
  /** The payoff's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  planId: number;
  amount: Piasters;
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
  allocations: { rowId: number; sequence: number; amount: Piasters }[];
};

/** One period during which the plan was cancelled. */
export type InstallmentCancellationView = {
  /** The date the cancellation took effect. */
  startedAt: string;
  /** The date the plan was restored; null while the plan stays cancelled. */
  endedAt: string | null;
  /** What was unpaid when the plan was cancelled: the dated snapshot. */
  unpaidAmount: Piasters;
  /** The reason the user gave for cancelling, when they gave one. */
  reason: string | null;
};

export type InstallmentPlanView = InstallmentPlan & {
  gameya?: Gameya & { grossReceived: number; received: boolean; payouts: GameyaPayout[] };
  remainingAmount: Piasters;
  remainingCount: number;
  /** Non-voided rows. */
  totalCount: number;
  paidCount: number;
  /** What the linked payments paid in all. */
  paidAmount: Piasters;
  nextDue: { rowId: number; dueDate: string; amount: Piasters } | null;
  lastDueDate: string | null;
  overdue: boolean;
  completed: boolean;
  /** The plan is cancelled: it waits in the history until it is restored. */
  cancelled: boolean;
  /** The date the plan was cancelled. */
  cancelledAt: string | null;
  /** The reason the user gave for cancelling, when they gave one. */
  cancellationReason: string | null;
  /** What was unpaid when the plan was cancelled: the dated snapshot. */
  cancelledUnpaidAmount: Piasters | null;
  /** Every cancellation the plan went through, oldest first. */
  cancellations: InstallmentCancellationView[];
  /** The payoffs that settled the plan. */
  settlements: InstallmentSettlementView[];
  rows: InstallmentRowView[];
  /** The payments linked to the plan's rows, newest first. */
  payments: InstallmentPaymentView[];
};

export type DaftarView = {
  today: string;
  cycle: Cycle;
  /** Unpaid current and overdue dues reserved in this Pay Cycle. */
  reservedThisCycle: Piasters;
  /** Linked installment payments dated in this Pay Cycle. */
  paidThisCycle: Piasters;
  nextDue: { planId: number; planName: string; rowId: number; dueDate: string; amount: Piasters } | null;
  plans: InstallmentPlanView[];
};

export type NewInstallmentPlanInput = {
  name: string;
  /** Defaults to the first active expense category. */
  categoryId?: number;
  monthlyAmount: Piasters;
  nextDueDate: string;
  paymentsRemaining?: number;
  /** The dated rows the user reviewed. The equal rows are generated when it is absent. */
  schedule?: ScheduleEntry[];
  provider?: string | null;
  purchaseDate?: string | null;
  cashPrice?: Piasters | null;
  financedAmount?: Piasters | null;
  downPaymentAmount?: Piasters | null;
  downPaymentDate?: string | null;
  priorCount?: number | null;
  priorAmount?: Piasters | null;
  priorLastPaidDate?: string | null;
  notes?: string | null;
};

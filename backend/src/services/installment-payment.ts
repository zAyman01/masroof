import type { Db } from "../db/client";
import { listInstallmentPayments, listScheduledInstallments, type InstallmentPlan } from "../db/repo";
import { nextUnpaidRow, paidByRow, unpaidPortion, type InstallmentsState } from "@masroof/domain/installments";
import type { Piasters } from "@masroof/domain/types";
import { InstallmentValidationError } from "./installment-errors";
import { listContributionAllocations, linkedRowRoom, toInstallmentsState } from "./installment-state";

type PlanState = {
  state: InstallmentsState;
  target: { id: number; dueDate: string; plannedAmount: Piasters };
  paidAmount: Piasters;
  unpaid: Piasters;
};

/** The picker can show a settled row with no room. Writing a payment requires an unpaid row. */
export async function loadPaymentTarget(db: Db, userId: number, planId: number, rowId?: number) {
  const [rows, payments, allocations] = await Promise.all([
    listScheduledInstallments(db, userId, planId),
    listInstallmentPayments(db, userId, planId),
    listContributionAllocations(db, userId),
  ]);
  const rowIds = new Set(rows.map((row) => row.id));
  // The payoffs count as payments: a row a payoff settled takes no second payment.
  const state = toInstallmentsState(rows, payments, {
    allocations: allocations.filter((allocation) => rowIds.has(allocation.scheduleId)),
  });
  const target = rowId === undefined
    ? nextUnpaidRow(state.rows, state.payments)
    : rows.find((row) => row.id === rowId && row.voidedAt === null) ?? null;
  const paidAmount = target ? paidByRow(state.payments).get(target.id) ?? 0 : 0;
  const unpaid = target ? unpaidPortion(target.plannedAmount, paidAmount) : 0;
  return { state, target, paidAmount, unpaid };
}

/** The plan with its rows and live payment state, and the row a payment would target. */
export async function loadPlanState(db: Db, userId: number, plan: InstallmentPlan, rowId?: number): Promise<PlanState> {
  const { state, target, paidAmount, unpaid } = await loadPaymentTarget(db, userId, plan.id, rowId);
  if (!target) throw new InstallmentValidationError("no unpaid installment");
  if (unpaid <= 0) throw new InstallmentValidationError("installment is already settled");
  return { state, target, paidAmount, unpaid };
}

/**
 * The amount a payment takes: the row's unpaid remainder by default, or a positive part of it.
 *
 * A payment above the remainder is refused: it never spills into a later row and never becomes
 * credit. A row that is already settled takes no new payment.
 */
export function validatePayment(input: PreviewPaymentInput, unpaid: Piasters, today: string): Piasters {
  if (input.date > today) throw new InstallmentValidationError("payment date cannot be in the future");
  if (input.amount === undefined) return unpaid;
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new InstallmentValidationError("the payment amount must be positive");
  }
  if (input.amount > unpaid) {
    throw new InstallmentValidationError("this payment is more than the installment's unpaid amount");
  }
  return input.amount;
}

export type PreviewPaymentInput = { rowId?: number; amount?: Piasters; date: string; categoryId?: number };

/**
 * Keeps a linked payment's allocation in step with its expense after an edit, and refuses an edit
 * that would push the row's total above what it plans to collect.
 *
 * The row's paid amount, the plan's remaining amount, its completion and the reserves all follow
 * the allocation, so a correction lands everywhere at once.
 */
export async function syncInstallmentPaymentAmount(
  tx: Db,
  userId: number,
  transactionId: number,
  amount: Piasters,
): Promise<void> {
  const room = await linkedRowRoom(tx, userId, transactionId);
  if (!room || room.amount === amount) return;
  if (room.paid + amount > room.plannedAmount) {
    throw new InstallmentValidationError("this payment is more than the installment it pays");
  }
  await tx.updateInstallmentPaymentAmount(userId, room.id, amount);
}

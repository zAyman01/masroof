import type { InstallmentsState } from "@masroof/domain/installments";
import type { Piasters } from "@masroof/domain/types";
import type { Db } from "../db/client";
import {
  listInstallmentCancellations,
  listInstallmentPayments,
  listInstallmentSettlementAllocations,
  listScheduledInstallments,
  type InstallmentCancellation,
  type InstallmentPaymentRow,
  type InstallmentSettlementAllocation,
  type ScheduledInstallment,
} from "../db/repo";

export { InstallmentValidationError } from "./installment-errors";

/** Withheld contributions settle rows without creating a Ledger expense. Negative IDs
 * keep this budget-only projection disjoint from real transaction and payoff IDs. */
export async function listContributionAllocations(db: Db, userId: number): Promise<InstallmentSettlementAllocation[]> {
  const [allocations, payouts] = await Promise.all([
    listInstallmentSettlementAllocations(db, userId),
    db.listGameyaPayouts(userId),
  ]);
  for (const payout of payouts) {
    if (payout.withheldRowId === null) continue;
    allocations.push({
      id: -payout.id,
      settlementId: -payout.id,
      transactionId: -payout.id,
      scheduleId: payout.withheldRowId,
      amount: payout.withheldAmount,
      date: payout.date,
      txnDeletedAt: null,
    });
  }
  return allocations;
}

/** A user's allocations can cover several plans. Only these rows count toward this plan. */
export function allocationsForRows(rows: ScheduledInstallment[], allocations: InstallmentSettlementAllocation[]) {
  const rowIds = new Set(rows.map((row) => row.id));
  return allocations.filter((allocation) => rowIds.has(allocation.scheduleId));
}

/** The payoff allocations of one plan: what each payoff pays in each of the plan's rows. */
export async function planAllocations(
  db: Db,
  userId: number,
  planId: number,
  rows?: ScheduledInstallment[],
): Promise<InstallmentSettlementAllocation[]> {
  const list = rows ?? (await listScheduledInstallments(db, userId, planId));
  return allocationsForRows(list, await listContributionAllocations(db, userId));
}

/**
 * The domain view of a user's schedule: every row (voided rows keep their flag) and the links whose
 * expense still exists. A soft-deleted expense keeps its link in storage but stops counting toward
 * progress or reserve.
 */
export function toInstallmentsState(
  rows: ScheduledInstallment[],
  payments: InstallmentPaymentRow[],
  extra?: { allocations?: InstallmentSettlementAllocation[]; cancellations?: InstallmentCancellation[] },
): InstallmentsState {
  const allocations = extra?.allocations ?? [];
  return {
    rows: rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      voided: row.voidedAt !== null,
    })),
    payments: [
      ...payments
        .filter((payment) => payment.txnDeletedAt === null)
        .map((payment) => ({
          scheduleId: payment.scheduleId,
          transactionId: payment.transactionId,
          amount: payment.amount,
          date: payment.date,
        })),
      // A payoff is one expense spread over the rows it settles: each allocation is what the
      // expense pays in that row.
      ...allocations
        .filter((allocation) => allocation.txnDeletedAt === null)
        .map((allocation) => ({
          scheduleId: allocation.scheduleId,
          transactionId: allocation.transactionId,
          amount: allocation.amount,
          date: allocation.date,
        })),
    ],
    ...(extra?.cancellations
      ? {
          cancellations: extra.cancellations.map((period) => ({
            planId: period.planId,
            startedAt: period.startedAt,
            endedAt: period.endedAt,
          })),
        }
      : {}),
  };
}

/**
 * The user's whole schedule as the budget reads it: the rows, the links, the payoff allocations
 * and the cancellation periods.
 */
export async function loadInstallmentsState(db: Db, userId: number, planId?: number): Promise<InstallmentsState> {
  const [rows, payments, allocations, cancellations] = await Promise.all([
    listScheduledInstallments(db, userId, planId),
    listInstallmentPayments(db, userId, planId),
    listContributionAllocations(db, userId),
    listInstallmentCancellations(db, userId, planId),
  ]);
  // The allocations of one plan only cover that plan's rows.
  return toInstallmentsState(rows, payments, {
    allocations: allocationsForRows(rows, allocations),
    cancellations,
  });
}

/** What a linked row still allows: what it plans to collect, what its other links pay, and this link's own share. */
export type LinkedRowRoom = {
  /** The link's own id, so a caller can move it. */
  id: number;
  /** What the row plans to collect. */
  plannedAmount: Piasters;
  /** What the row's other live links already paid. */
  paid: Piasters;
  /** This link's own share. */
  amount: Piasters;
};

/** Which installment a linked expense pays: the plan it settles and the row inside it. */
export type InstallmentAttribution = {
  planId: number;
  planName: string;
  /** The scheduled row the expense pays. */
  rowId: number;
  /** The row's place in the plan's schedule. */
  sequence: number;
  /**
   * The rows a payoff covers, when the expense paid a whole plan off. One expense, many rows:
   * the first one is the row above.
   */
  allocations?: { rowId: number; sequence: number; amount: Piasters }[];
};

/**
 * The room a linked payment has in the row it pays: the row's planned amount, what the row's other
 * live links already paid, and this link's own share. Null when the expense is not an installment
 * payment, so a plain Ledger expense has no room to check.
 *
 * A link whose expense is soft-deleted still has one: it stops counting, so restoring it has to fit
 * the row again.
 */
export async function linkedRowRoom(db: Db, userId: number, transactionId: number): Promise<LinkedRowRoom | null> {
  const payment = await db.getInstallmentPaymentByTransaction(userId, transactionId);
  if (!payment) return null;
  const rows = await listScheduledInstallments(db, userId);
  const row = rows.find((candidate) => candidate.id === payment.scheduleId);
  if (!row) return null;
  const links = await listInstallmentPayments(db, userId);
  const paid = links
    .filter((link) => link.scheduleId === payment.scheduleId && link.id !== payment.id && link.txnDeletedAt === null)
    .reduce((sum, link) => sum + link.amount, 0);
  // The payoffs that cover the row count too: the room is what the row has left, whoever paid it.
  const allocations = await listContributionAllocations(db, userId);
  const paidByPayoffs = allocations
    .filter((allocation) => allocation.scheduleId === payment.scheduleId && allocation.txnDeletedAt === null)
    .reduce((sum, allocation) => sum + allocation.amount, 0);
  return { id: payment.id, plannedAmount: row.plannedAmount, paid: paid + paidByPayoffs, amount: payment.amount };
}

/**
 * Whether a restored payoff still fits the rows it covers.
 *
 * Every row is checked before the expense comes back, so the restore is all-or-none: a payoff
 * never comes back with only some of its allocations. An expense that is not a payoff fits.
 *
 * The allocations of a payoff have to add up to the amount it paid, and the row may not collect
 * more than it plans: a payoff that was deleted and replaced by another one does not come back.
 */
export async function settlementFitsRows(db: Db, userId: number, transactionId: number): Promise<boolean> {
  const settlement = await db.getInstallmentSettlementByTransaction(userId, transactionId);
  if (!settlement) return true;
  const [allocations, rows, links, allAllocations] = await Promise.all([
    listInstallmentSettlementAllocations(db, userId, settlement.id),
    listScheduledInstallments(db, userId),
    listInstallmentPayments(db, userId),
    listContributionAllocations(db, userId),
  ]);
  // A payoff whose allocations do not add up to what it paid is broken: it does not come back.
  const covered = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
  if (covered !== settlement.amount) return false;
  for (const allocation of allocations) {
    const row = rows.find((candidate) => candidate.id === allocation.scheduleId);
    if (!row) return false;
    const paid = links
      .filter((link) => link.scheduleId === row.id && link.txnDeletedAt === null)
      .reduce((sum, link) => sum + link.amount, 0);
    // The other live payoffs on the row: the one that comes back has to fit beside them.
    const paidByOtherPayoffs = allAllocations
      .filter(
        (candidate) =>
          candidate.scheduleId === row.id &&
          candidate.settlementId !== settlement.id &&
          candidate.txnDeletedAt === null,
      )
      .reduce((sum, candidate) => sum + candidate.amount, 0);
    if (paid + paidByOtherPayoffs + allocation.amount > row.plannedAmount) return false;
  }
  return true;
}

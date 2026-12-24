import type { DebtRepaymentState, DebtsState } from "@masroof/domain/debts";
import type { Piasters } from "@masroof/domain/types";
import type { Db } from "../db/client";
import {
  getPersonalDebt,
  listInstallmentPayments,
  listInstallmentSettlementAllocations,
  listInstallmentSettlements,
  listPersonalDebtRepayments,
  updatePersonalDebtRepaymentAmount,
  type PersonalDebt,
  type PersonalDebtRepaymentRow,
  type PersonalDebtSchedule,
  type PersonalDebtScheduleRow,
} from "../db/repo";

/** A debt problem the user can fix by changing the form: the route answers 400. */
export class DebtValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DebtValidationError";
  }
}

/** A debt that does not exist or is not this user's: the route answers 404. */
export class DebtNotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "DebtNotFoundError";
  }
}

/** The expense already pays something else, or the debt changed under the request: 409. */
export class DebtConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DebtConflictError";
  }
}

/**
 * The domain view of a user's debts: the debts themselves, the repayments whose expense still
 * exists, and the schedules that were agreed for them.
 *
 * A soft-deleted expense keeps its repayment in storage but stops counting, so the unpaid balance
 * follows the Ledger.
 */
export function toDebtsState(
  debts: PersonalDebt[],
  repayments: PersonalDebtRepaymentRow[],
  schedules: PersonalDebtSchedule[] = [],
  scheduleRows: PersonalDebtScheduleRow[] = [],
): DebtsState {
  return {
    debts: debts.map((debt) => ({ id: debt.id, originalAmount: debt.originalAmount })),
    repayments: toDebtRepaymentState(repayments),
    schedules: schedules.map((schedule) => ({
      debtId: schedule.debtId,
      activatedOn: schedule.activatedOn,
      baselineLinkId: schedule.baselineLinkId,
      rows: scheduleRows
        .filter((row) => row.scheduleId === schedule.id)
        .map((row) => ({
          id: row.id,
          debtId: schedule.debtId,
          sequence: row.sequence,
          dueDate: row.dueDate,
          plannedAmount: row.plannedAmount,
          waivedOn: row.waivedOn,
          waivedAtLinkId: row.waivedAtLinkId,
        })),
    })),
  };
}

/**
 * The domain view of a user's repayments: the links whose expense still exists.
 *
 * A soft-deleted expense keeps its repayment in storage but stops counting, so the unpaid balance
 * follows the Ledger.
 */
export function toDebtRepaymentState(rows: PersonalDebtRepaymentRow[]): DebtRepaymentState[] {
  return rows
    .filter((row) => row.txnDeletedAt === null)
    .map((row) => ({
      debtId: row.debtId,
      // The repayment link's own id is the order it was recorded in.
      linkId: row.id,
      transactionId: row.transactionId,
      amount: row.amount,
      date: row.date,
    }));
}

/**
 * What a debt still allows: what it was owed, what the repayments paid and what is left.
 *
 * `excludeRepaymentId` leaves one repayment out: a correction or a restore asks what the debt
 * allows without the repayment that is being changed.
 */
export async function debtRoom(
  db: Db,
  userId: number,
  debtId: number,
  excludeRepaymentId?: number,
): Promise<{ originalAmount: Piasters; paid: Piasters; remaining: Piasters } | null> {
  const debt = await getPersonalDebt(db, userId, debtId);
  if (!debt) return null;
  const rows = await listPersonalDebtRepayments(db, userId, debtId);
  const paid = rows
    .filter((row) => row.txnDeletedAt === null && row.id !== excludeRepaymentId)
    .reduce((sum, row) => sum + row.amount, 0);
  return { originalAmount: debt.originalAmount, paid, remaining: Math.max(0, debt.originalAmount - paid) };
}

/**
 * The room a linked repayment has in the debt it pays: what the debt was owed, what the other
 * live repayments paid, and this repayment's own share.
 *
 * Null when the expense does not pay a debt, so a plain Ledger expense has no room to check.
 */
export async function linkedDebtRoom(
  db: Db,
  userId: number,
  transactionId: number,
): Promise<{ id: number; originalAmount: Piasters; paid: Piasters; amount: Piasters } | null> {
  const repayment = await db.getPersonalDebtRepaymentByTransaction(userId, transactionId);
  if (!repayment) return null;
  const room = await debtRoom(db, userId, repayment.debtId, repayment.id);
  if (!room) return null;
  return { id: repayment.id, originalAmount: room.originalAmount, paid: room.paid, amount: repayment.amount };
}

/**
 * The expenses that already pay something: an installment, a payoff or a debt.
 *
 * An expense pays one thing at a time, so every picker leaves these out.
 */
export async function linkedExpenseIds(db: Db, userId: number): Promise<Set<number>> {
  const [payments, settlements, allocations, repayments] = await Promise.all([
    listInstallmentPayments(db, userId),
    listInstallmentSettlements(db, userId),
    listInstallmentSettlementAllocations(db, userId),
    listPersonalDebtRepayments(db, userId),
  ]);
  const linked = new Set<number>();
  for (const bill of await db.listStatements(userId)) {
    if (bill.payment?.transactionId != null) linked.add(bill.payment.transactionId);
  }
  for (const payment of payments) linked.add(payment.transactionId);
  for (const settlement of settlements) linked.add(settlement.transactionId);
  for (const allocation of allocations) linked.add(allocation.transactionId);
  for (const repayment of repayments) linked.add(repayment.transactionId);
  return linked;
}

/**
 * Keeps a repayment in step with its expense after an edit, and refuses an edit that would pay
 * more than the debt was owed.
 *
 * The unpaid balance follows the repayment, so a correction lands everywhere at once.
 */
export async function syncDebtRepaymentAmount(
  tx: Db,
  userId: number,
  transactionId: number,
  amount: Piasters,
): Promise<void> {
  const room = await linkedDebtRoom(tx, userId, transactionId);
  if (!room || room.amount === amount) return;
  if (room.paid + amount > room.originalAmount) {
    throw new DebtValidationError("this repayment is more than the debt still owes");
  }
  await updatePersonalDebtRepaymentAmount(tx, userId, room.id, amount);
}

/**
 * A restored repayment counts again: it must fit the debt, or the debt would collect more than it
 * was owed. The check runs inside the transaction, so a refused restore leaves the expense deleted
 * and the channel untouched.
 */
export async function assertRestoredDebtRepaymentFits(
  tx: Db,
  userId: number,
  transactionId: number,
): Promise<void> {
  const room = await linkedDebtRoom(tx, userId, transactionId);
  if (!room) return;
  if (room.paid + room.amount > room.originalAmount) {
    throw new DebtValidationError("this repayment is more than the debt still owes");
  }
}

/** Which debt a linked expense pays: the expense id -> the debt it reduces. */
export type DebtAttribution = {
  debtId: number;
  debtName: string;
};

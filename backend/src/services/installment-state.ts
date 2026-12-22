import type { InstallmentsState } from "@masroof/domain/installments";
import type { Piasters } from "@masroof/domain/types";
import type { Db } from "../db/client";
import { listInstallmentPayments, listScheduledInstallments, type InstallmentPaymentRow, type ScheduledInstallment } from "../db/repo";

/** A plan problem the user can fix by changing the form: the route answers 400. */
export class InstallmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallmentValidationError";
  }
}

/**
 * The domain view of a user's schedule: every row (voided rows keep their flag) and the links whose
 * expense still exists. A soft-deleted expense keeps its link in storage but stops counting toward
 * progress or reserve.
 */
export function toInstallmentsState(rows: ScheduledInstallment[], payments: InstallmentPaymentRow[]): InstallmentsState {
  return {
    rows: rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      voided: row.voidedAt !== null,
    })),
    payments: payments
      .filter((payment) => payment.txnDeletedAt === null)
      .map((payment) => ({
        scheduleId: payment.scheduleId,
        transactionId: payment.transactionId,
        amount: payment.amount,
        date: payment.date,
      })),
  };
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
  return { id: payment.id, plannedAmount: row.plannedAmount, paid, amount: payment.amount };
}

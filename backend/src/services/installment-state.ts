import type { InstallmentsState } from "@masroof/domain/installments";
import type { InstallmentPaymentRow, ScheduledInstallment } from "../db/repo";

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

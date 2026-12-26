import { isRealDate } from "../lib/today";
import { equalSchedule, type ScheduleEntry } from "@masroof/domain/installments";
import { InstallmentValidationError } from "./installment-errors";
import { MAX_INSTALLMENTS, type NewInstallmentPlanInput } from "./installment-types";

/** The rows in the order the Daftar reads them: by due date. */
export function byDate<T extends { dueDate: string }>(rows: T[]): T[] {
  return rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.dueDate.localeCompare(b.row.dueDate) || a.index - b.index).map((entry) => entry.row);
}

/** The dated rows to save: the ones the user reviewed, or the equal rows from the next due date. */
export function planSchedule(input: NewInstallmentPlanInput): ScheduleEntry[] {
  if (input.schedule === undefined) {
    const count = input.paymentsRemaining;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
      throw new InstallmentValidationError("payments remaining must be between 1 and 600");
    }
    return equalSchedule(input.nextDueDate, count, input.monthlyAmount);
  }
  const schedule = byDate(input.schedule);
  validateSchedule(schedule);
  const first = schedule[0];
  if (!first || first.dueDate !== input.nextDueDate) {
    throw new InstallmentValidationError("the first payment must fall on the next due date");
  }
  if (input.paymentsRemaining !== undefined && input.paymentsRemaining !== schedule.length) {
    throw new InstallmentValidationError("payments remaining does not match the schedule");
  }
  return schedule;
}

/** The dated rows to save: real dates and positive amounts. */
export function validateSchedule(schedule: ScheduleEntry[]): void {
  if (schedule.length === 0) throw new InstallmentValidationError("a plan needs at least one payment");
  if (schedule.length > MAX_INSTALLMENTS) {
    throw new InstallmentValidationError("a plan cannot have more than 600 payments");
  }
  for (const row of schedule) {
    if (!isRealDate(row.dueDate)) throw new InstallmentValidationError("payment date must be a real YYYY-MM-DD date");
    if (!Number.isSafeInteger(row.plannedAmount) || row.plannedAmount <= 0) {
      throw new InstallmentValidationError("payment amount must be positive");
    }
  }
}

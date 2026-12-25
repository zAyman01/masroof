import { egpTextToPiasters } from "./drafts";
import type { DictKey } from "./i18n";
import type { Piasters } from "@masroof/domain/types";

/**
 * What is wrong with the repayment the user typed, as a dictionary key, or null when it is fine.
 *
 * The amount has to be a positive number of pounds, and it may never be more than what the debt
 * still owes: a debt is never overpaid, and the excess never becomes credit. Whether the amount
 * fits the debt is the server's answer too, so the sheet refuses it before it asks.
 */
export function repaymentProblem(text: string, remaining: Piasters): DictKey | null {
  const piasters = egpTextToPiasters(text);
  if (piasters === null || piasters <= 0) return "debtErrAmount";
  if (piasters > remaining) return "debtPayOver";
  return null;
}

/** What the debt still owes after an expense is applied to it. */
export function remainingAfterDebtLink(remaining: Piasters, amount: Piasters): Piasters {
  return Math.max(0, remaining - amount);
}

/**
 * The debt's balance as its card shows it: what it was owed, what was paid and what is left.
 *
 * A debt with nothing left is settled: there is nothing to repay and nothing is reserved.
 */
export function debtBalance(debt: {
  originalAmount: number;
  paidAmount: number;
  remainingAmount: number;
}): { owed: Piasters; paid: Piasters; left: Piasters; settled: boolean } {
  return {
    owed: debt.originalAmount,
    paid: debt.paidAmount,
    left: debt.remainingAmount,
    settled: debt.remainingAmount <= 0,
  };
}

/** Deadline reminders are informational only; settled debts never show a warning. */
export function debtReminderState(date: string | null, today: string, settled: boolean): "overdue" | "soon" | null {
  if (!date || settled) return null;
  const due = Date.parse(`${date}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(due) || !Number.isFinite(now)) return null;
  const days = Math.round((due - now) / 86_400_000);
  return days < 0 ? "overdue" : days <= 7 ? "soon" : null;
}

/**
 * Whether a repayment may be confirmed: the amount is readable and fits what the debt still owes,
 * and the category and the channel are known.
 */
export function repaymentReady(input: {
  amountText: string;
  remaining: number;
  categoryId: number | undefined;
  channelId: number | null;
  channelKnown: boolean;
}): boolean {
  if (repaymentProblem(input.amountText, input.remaining) !== null) return false;
  if (input.categoryId === undefined) return false;
  return input.channelKnown;
}

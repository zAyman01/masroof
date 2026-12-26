import type { AgentAction } from "./actions";
import { isScheduleDate } from "./installments";

export type InstallmentPaymentAction = Extract<AgentAction, { kind: "pay_installment" | "link_installment_expense" }>;

/** A restored proposal must contain the complete reviewed consequences before it can be confirmed. */
export function canConfirmInstallmentPayment(action: InstallmentPaymentAction): boolean {
  const positive = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  const nonnegative = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const p = action.preview;
  if (!p || !action.input || !positive(action.planId) || p.planId !== action.planId || typeof p.planName !== "string" || !p.planName.trim() ||
    !positive(p.rowId) || p.rowId !== action.input.rowId || !isScheduleDate(p.date) || !isScheduleDate(p.dueDate) ||
    !p.cycle || !isScheduleDate(p.cycle.start) || !isScheduleDate(p.cycle.end) || p.cycle.start > p.cycle.end ||
    !positive(p.amount) || !positive(p.unpaidBefore) || !nonnegative(p.unpaidAfter) ||
    p.unpaidBefore - p.amount !== p.unpaidAfter || !nonnegative(p.remainingAmountBefore) ||
    !nonnegative(p.remainingAmountAfter) || p.remainingAmountBefore - p.amount !== p.remainingAmountAfter ||
    !nonnegative(p.reserveBefore) || !nonnegative(p.reserveAfter) ||
    ![p.safeToSpendBefore, p.safeToSpendAfter].every((s) => s && [s.available, s.safePerDay, s.installment].every(Number.isSafeInteger)) ||
    !["unpaid", "partially_paid", "settled"].includes(p.rowStatusAfter) ||
    (p.unpaidAfter === 0 ? p.rowStatusAfter !== "settled" : p.rowStatusAfter !== "partially_paid") ||
    !positive(p.defaultCategoryId) || (p.defaultChannelId !== null && !positive(p.defaultChannelId)) ||
    typeof action.previewToken !== "string" || !action.previewToken) return false;
  if (action.kind === "pay_installment") {
    return action.input.amount === p.amount && action.input.date === p.date && positive(action.input.categoryId) &&
      (action.input.spendingChannelId === null || positive(action.input.spendingChannelId));
  }
  const link = action.preview;
  return positive(action.input.transactionId) && link.transactionId === action.input.transactionId && !!link.expense &&
    positive(link.expense.categoryId) && (link.expense.spendingChannelId === null || positive(link.expense.spendingChannelId)) &&
    typeof link.expense.merchantNorm === "string" && typeof link.expense.note === "string";
}

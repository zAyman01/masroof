import type { AgentAction } from "./actions";

export type FinancialAction = Extract<AgentAction, { kind: "create_debt" | "pay_debt" }>;

/** Reject incomplete or inconsistent saved proposals before offering confirmation. */
export function canConfirmFinancialAction(action: FinancialAction): boolean {
  const positiveMoney = (value: number) => Number.isSafeInteger(value) && value > 0;
  const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (action.kind === "create_debt") {
    return !!action.name.trim() && positiveMoney(action.originalAmount) &&
      (action.repayByDate === null || date(action.repayByDate));
  }
  return Number.isSafeInteger(action.debtId) && action.debtId > 0 && !!action.debtName.trim() &&
    positiveMoney(action.amount) && positiveMoney(action.remainingBefore) && action.amount <= action.remainingBefore &&
    date(action.date) && Number.isSafeInteger(action.categoryId) && action.categoryId > 0 &&
    (action.spendingChannelId === null || (Number.isSafeInteger(action.spendingChannelId) && action.spendingChannelId > 0 && !!action.channelName)) &&
    !!action.previewToken && !!action.categoryNameAr && !!action.categoryNameEn &&
    [action.safeToSpendBefore, action.safeToSpendAfter].every((value) =>
      !!value && Number.isSafeInteger(value.available) && Number.isSafeInteger(value.safePerDay));
}

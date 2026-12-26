import { describe, expect, it } from "vitest";
import { canConfirmFinancialAction } from "./financial-action";

describe("financial proposal confirmation", () => {
  const payment = { kind: "pay_debt", debtId: 1, debtName: "Amal", amount: 500, date: "2026-12-26", categoryId: 2, spendingChannelId: null, remainingBefore: 1000,
    previewToken: "token", categoryNameAr: "دين", categoryNameEn: "Debt", channelName: null,
    safeToSpendBefore: { available: 1000, safePerDay: 100 }, safeToSpendAfter: { available: 500, safePerDay: 50 } } as const;

  it("allows a valid debt and a payment up to the remaining balance", () => {
    expect(canConfirmFinancialAction({ kind: "create_debt", name: "Amal", originalAmount: 1000, notes: null, repayByDate: null })).toBe(true);
    expect(canConfirmFinancialAction(payment)).toBe(true);
    expect(canConfirmFinancialAction({ ...payment, amount: 1000 })).toBe(true);
  });

  it("rejects invalid amounts, dates, and references", () => {
    for (const change of [{ amount: 1001 }, { amount: 0 }, { amount: 1.5 }, { date: "tomorrow" }, { categoryId: 0 }, { spendingChannelId: -1 }, { previewToken: "" }]) {
      expect(canConfirmFinancialAction({ ...payment, ...change })).toBe(false);
    }
    expect(canConfirmFinancialAction({ kind: "create_debt", name: " ", originalAmount: 1000, notes: null, repayByDate: null })).toBe(false);
  });
});

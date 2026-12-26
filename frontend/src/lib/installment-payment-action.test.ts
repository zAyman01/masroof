import { describe, expect, it } from "vitest";
import type { PaymentPreviewDto } from "@/services/installments";
import { canConfirmInstallmentPayment } from "./installment-payment-action";

const preview: PaymentPreviewDto = {
  planId: 2, planName: "Laptop", rowId: 3, dueDate: "2026-12-26", date: "2026-12-26",
  cycle: { start: "2026-12-01", end: "2026-12-31", lengthDays: 31 }, inCurrentCycle: true,
  amount: 500, unpaidBefore: 1000, unpaidAfter: 500, rowStatusAfter: "partially_paid",
  remainingAmountBefore: 2000, remainingAmountAfter: 1500, reserveBefore: 1000, reserveAfter: 500,
  safeToSpendBefore: { available: 2000, safePerDay: 100, installment: 1000 },
  safeToSpendAfter: { available: 2000, safePerDay: 100, installment: 500 },
  defaultCategoryId: 4, defaultChannelId: null,
};
const pay = { kind: "pay_installment" as const, planId: 2, input: { rowId: 3, amount: 500,
  date: "2026-12-26", categoryId: 4, spendingChannelId: null }, preview, previewToken: "token" };
const link = { kind: "link_installment_expense" as const, planId: 2, input: { rowId: 3, transactionId: 9 },
  preview: { ...preview, transactionId: 9, expense: { categoryId: 4, spendingChannelId: null, merchantNorm: "Shop", note: "" } }, previewToken: "token" };

describe("installment payment confirmation", () => {
  it("accepts reviewed partial payments and existing expenses", () => {
    expect(canConfirmInstallmentPayment(pay)).toBe(true);
    expect(canConfirmInstallmentPayment(link)).toBe(true);
  });
  it("rejects mismatched inputs, missing tokens and inconsistent consequences", () => {
    expect(canConfirmInstallmentPayment({ ...pay, previewToken: "" })).toBe(false);
    expect(canConfirmInstallmentPayment({ ...pay, input: { ...pay.input, amount: 501 } })).toBe(false);
    expect(canConfirmInstallmentPayment({ ...pay, preview: { ...preview, unpaidAfter: 0 } })).toBe(false);
    expect(canConfirmInstallmentPayment({ ...pay, preview: { ...preview, remainingAmountAfter: 0 } })).toBe(false);
    expect(canConfirmInstallmentPayment({ ...pay, preview: { ...preview, date: "2026-02-31" } })).toBe(false);
    expect(canConfirmInstallmentPayment({ ...link, input: { ...link.input, transactionId: 10 } })).toBe(false);
  });
});

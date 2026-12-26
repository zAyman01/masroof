import { describe, expect, it } from "vitest";
import { canConfirmInstallmentAction, type InstallmentPlanSnapshot } from "./installment-action";

const snapshot: InstallmentPlanSnapshot = {
  name: "Laptop", categoryId: 1, categoryNameAr: "مشتريات", categoryNameEn: "Shopping",
  monthlyAmount: 1000, anchorDay: 31, nextDueDate: "2027-01-31", paymentCount: 2, totalAmount: 2000,
  rows: [
    { dueDate: "2027-01-31", plannedAmount: 1000, paidAmount: 0 },
    { dueDate: "2027-02-28", plannedAmount: 1000, paidAmount: 0 },
  ],
  provider: null, purchaseDate: null, cashPrice: null, financedAmount: null, downPaymentAmount: null,
  downPaymentDate: null, priorCount: null, priorAmount: null, priorLastPaidDate: null, notes: null,
};
const input = { name: "Laptop", monthlyAmount: 1000, nextDueDate: "2027-01-31", paymentsRemaining: 2 };

describe("installment proposal confirmation", () => {
  it("accepts creation and an edit with a reviewed original schedule", () => {
    expect(canConfirmInstallmentAction({ kind: "create_installment_plan", input, preview: { before: null, after: snapshot } })).toBe(true);
    expect(canConfirmInstallmentAction({ kind: "update_installment_plan", planId: 1, input: {}, previewToken: "token",
      preview: { before: snapshot, after: snapshot } })).toBe(true);
  });
  it("allows multiple payments on the same date, including a partially paid row", () => {
    const after = { ...snapshot, rows: [
      { id: 4, dueDate: "2027-01-31", plannedAmount: 1000, paidAmount: 500 },
      { dueDate: "2027-01-31", plannedAmount: 1000, paidAmount: 0 },
    ] };
    expect(canConfirmInstallmentAction({ kind: "update_installment_plan", planId: 1, input: {}, previewToken: "token",
      preview: { before: snapshot, after } })).toBe(true);
  });
  it("rejects inconsistent schedules and missing edit review tokens", () => {
    for (const after of [
      { ...snapshot, totalAmount: 100 }, { ...snapshot, paymentCount: 1 },
      { ...snapshot, nextDueDate: "2027-02-31" }, { ...snapshot, anchorDay: 32 },
      { ...snapshot, rows: [{ ...snapshot.rows[0], paidAmount: 1001 }, snapshot.rows[1]] },
    ]) {
      expect(canConfirmInstallmentAction({ kind: "create_installment_plan", input, preview: { before: null, after } })).toBe(false);
    }
    expect(canConfirmInstallmentAction({ kind: "update_installment_plan", planId: 1, input: {}, previewToken: "",
      preview: { before: snapshot, after: snapshot } })).toBe(false);
  });
});

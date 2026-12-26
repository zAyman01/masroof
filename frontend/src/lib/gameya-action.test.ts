import { describe, expect, it } from "vitest";
import { canConfirmGameyaAction, type GameyaAction } from "./gameya-action";

const creation: Extract<GameyaAction, { kind: "create_gameya" }> = {
  kind: "create_gameya", previewToken: "reviewed",
  input: { name: "Friends", frequency: "weekly", regularAmount: 1000, nextDueDate: "2027-01-01",
    remainingCount: 2, expectedGross: 5000, turnDate: null, requestId: "request" },
  preview: { before: null, after: {
    name: "Friends", categoryId: 1, categoryNameAr: "جمعية", categoryNameEn: "Other",
    monthlyAmount: 1000, anchorDay: 1, nextDueDate: "2027-01-01", paymentCount: 2, totalAmount: 2000,
    rows: [{ dueDate: "2027-01-01", plannedAmount: 1000, paidAmount: 0 },
      { dueDate: "2027-01-08", plannedAmount: 1000, paidAmount: 0 }],
    provider: null, purchaseDate: null, cashPrice: null, financedAmount: null, downPaymentAmount: null,
    downPaymentDate: null, priorCount: null, priorAmount: null, priorLastPaidDate: null, notes: null,
    frequency: "weekly", expectedGross: 5000, turnDate: null,
  } },
};

const payout: Extract<GameyaAction, { kind: "record_gameya_payout" }> = {
  kind: "record_gameya_payout", planId: 1, previewToken: "reviewed",
  input: { date: "2027-01-01", amount: 3000, requestId: "request", spendingChannelId: null,
    withheldRowId: 2, withheldAmount: 1000 },
  preview: { planId: 1, planName: "Friends", date: "2027-01-01", amount: 3000, spendingChannelId: null,
    withheldRowId: 2, withheldAmount: 1000, expectedGross: 5000, grossBefore: 1000, grossAfter: 5000,
    receivedAfter: true, channelName: null, withheldDueDate: "2027-01-08" },
};

describe("Gameya proposal confirmation", () => {
  it("accepts reviewed schedules and payout effects", () => {
    expect(canConfirmGameyaAction(creation)).toBe(true);
    expect(canConfirmGameyaAction(payout)).toBe(true);
  });
  it("rejects incomplete schedules and missing review tokens", () => {
    expect(canConfirmGameyaAction({ ...creation, previewToken: "" })).toBe(false);
    expect(canConfirmGameyaAction({ ...creation, preview: { ...creation.preview,
      after: { ...creation.preview.after, totalAmount: 1 } } })).toBe(false);
  });
  it("rejects mismatched payout amounts, withheld rows and receipt status", () => {
    for (const preview of [
      { ...payout.preview, amount: 4000 }, { ...payout.preview, withheldDueDate: null },
      { ...payout.preview, grossAfter: 4000 }, { ...payout.preview, receivedAfter: false },
    ]) expect(canConfirmGameyaAction({ ...payout, preview })).toBe(false);
  });
  it("checks payout completion and corrected expectations", () => {
    const completion: Extract<GameyaAction, { kind: "complete_gameya_payout" }> = {
      kind: "complete_gameya_payout", planId: 1, previewToken: "reviewed",
      input: { action: "correct", expectedGross: 5000 },
      preview: { planId: 1, planName: "Friends", action: "correct", expectedGross: 6000,
        expectedGrossAfter: 5000, grossReceived: 5000, received: false, receivedAfter: true },
    };
    expect(canConfirmGameyaAction(completion)).toBe(true);
    expect(canConfirmGameyaAction({ ...completion, input: { action: "correct", expectedGross: 4000 } })).toBe(false);
    expect(canConfirmGameyaAction({ ...completion, preview: { ...completion.preview, receivedAfter: false } })).toBe(false);
    expect(canConfirmGameyaAction({ ...completion, input: { action: "complete" },
      preview: { ...completion.preview, action: "complete", expectedGross: null, expectedGrossAfter: null } })).toBe(true);
  });
});

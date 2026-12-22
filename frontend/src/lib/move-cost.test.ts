import { describe, expect, it } from "vitest";
import { moveCostCanConfirm, moveCostGates, moveCostPlan, type MoveCostForm } from "@/lib/move-cost";
import type { MovePreviewDto } from "@/services/installments";

const TODAY = "2027-01-10";
const CYCLE = { start: "2026-12-25", end: "2027-01-24", lengthDays: 31 };

/** The preview of the plan's own terms: the due of this cycle and the expenses to link. */
const base: MovePreviewDto = {
  fixedItemId: 3,
  name: "Phone",
  categoryId: 6,
  categoryNameAr: "التسوق",
  categoryNameEn: "Shopping",
  expectedAmount: 150_000,
  today: TODAY,
  cycle: CYCLE,
  plan: {
    name: "Phone",
    categoryId: 6,
    monthlyAmount: 150_000,
    nextDueDate: "2027-01-24",
    paymentsRemaining: 3,
    rows: [],
  },
  fixedTotalBefore: 150_000,
  fixedTotalAfter: 0,
  installmentTotalBefore: 0,
  installmentTotalAfter: 150_000,
  planReserve: 150_000,
  categorySpent: 0,
  currentDue: { dueDate: "2027-01-24", amount: 150_000, unpaid: 150_000 },
  linkable: [
    {
      id: 41,
      date: TODAY,
      amount: 150_000,
      categoryId: 6,
      categoryNameAr: "التسوق",
      categoryNameEn: "Shopping",
      spendingChannelId: 1,
      channelName: "Cash",
      merchantNorm: "phone shop",
      note: "",
      fits: true,
    },
    {
      id: 42,
      date: TODAY,
      amount: 900_000,
      categoryId: 6,
      categoryNameAr: "التسوق",
      categoryNameEn: "Shopping",
      spendingChannelId: 1,
      channelName: "Cash",
      merchantNorm: "fridge",
      note: "",
      fits: false,
    },
  ],
  safeToSpendBefore: { available: 850_000, safePerDay: 20_000, installment: 0, fixed: 150_000, variable: 0 },
  safeToSpendAfter: { available: 850_000, safePerDay: 20_000, installment: 150_000, fixed: 0, variable: 0 },
  defaultChannelId: 1,
};

function form(over: Partial<MoveCostForm> = {}): MoveCostForm {
  return {
    name: "Phone",
    categoryId: 6,
    amountText: "1500",
    nextDueDate: "2027-01-24",
    countText: "3",
    choice: "none",
    linkId: null,
    recordAmountText: "",
    recordDate: "",
    channelId: 1,
    ...over,
  };
}

/** The gates of a form, with the preview of the plan's own terms. */
function gates(over: Partial<MoveCostForm> = {}, preview: MovePreviewDto | null = base) {
  return moveCostGates(form(over), { today: TODAY, base: preview });
}

describe("the terms of the plan", () => {
  it("need the dates and the count of the payments left", () => {
    expect(moveCostPlan(form())).toEqual({
      name: "Phone",
      categoryId: 6,
      monthlyAmount: "1500",
      nextDueDate: "2027-01-24",
      paymentsRemaining: 3,
    });
    // The dates and the count start empty: there is no plan until they are given.
    expect(moveCostPlan(form({ nextDueDate: "" }))).toBeNull();
    expect(moveCostPlan(form({ countText: "" }))).toBeNull();
    expect(moveCostPlan(form({ countText: "0" }))).toBeNull();
    expect(moveCostPlan(form({ countText: "601" }))).toBeNull();
    expect(moveCostPlan(form({ amountText: "0" }))).toBeNull();
    expect(moveCostPlan(form({ name: "  " }))).toBeNull();
  });
});

describe("settling the payment due this cycle", () => {
  it("a link without an expense is not a payment: the move waits", () => {
    const result = gates({ choice: "link" });
    expect(result.errors.link).toBe("moveErrLinkPick");
    expect(result.payment).toBeNull();
    expect(result.hasErrors).toBe(true);
  });

  it("a link to an expense that does not fit is refused", () => {
    const result = gates({ choice: "link", linkId: 42 });
    expect(result.errors.link).toBe("moveErrLinkPick");
    expect(result.payment).toBeNull();
  });

  it("a link to an expense that fits is the payment", () => {
    const result = gates({ choice: "link", linkId: 41 });
    expect(result.errors.link).toBeUndefined();
    expect(result.payment).toEqual({ mode: "link", transactionId: 41 });
    expect(result.hasErrors).toBe(false);
  });

  it("a recorded payment may not be more than what the due owes", () => {
    expect(gates({ choice: "record", recordAmountText: "1500" }).errors.record).toBeUndefined();
    const tooMuch = gates({ choice: "record", recordAmountText: "1500.01" });
    expect(tooMuch.errors.record).toBe("moveErrRecordTooBig");
    expect(tooMuch.payment).toBeNull();
    // An amount that cannot be read is told, not lost.
    expect(gates({ choice: "record", recordAmountText: "abc" }).errors.record).toBe("moveErrAmount");
  });

  it("a recorded payment has to fall inside the cycle, up to today", () => {
    expect(gates({ choice: "record", recordDate: "2027-01-05" }).errors.recordDate).toBeUndefined();
    expect(gates({ choice: "record", recordDate: "2027-01-20" }).errors.recordDate).toBe("daftarFuturePayment");
    expect(gates({ choice: "record", recordDate: "2026-12-01" }).errors.recordDate).toBe("moveErrRecordDate");
  });

  it("the payment of a due that is behind follows the due's own date", () => {
    // The due is behind: the payment is dated on the schedule date.
    const behind = gates({ choice: "record", nextDueDate: "2026-12-28" });
    expect(behind.recordDate).toBe("2026-12-28");
    expect(behind.payment).toEqual({ mode: "record", amount: "1500", date: "2026-12-28", spendingChannelId: 1 });
    // The due is still ahead: the payment is dated today.
    expect(gates({ choice: "record", nextDueDate: "2027-01-24" }).recordDate).toBe(TODAY);
  });

  it("an unpaid due keeps its scheduled date", () => {
    const result = gates({ choice: "none" });
    expect(result.payment).toBeNull();
    expect(result.hasErrors).toBe(false);
  });
});

describe("confirming the move", () => {
  const ready = { base, final: base, failed: false, busy: false, saving: false };

  it("needs a preview that is on screen and in step with the form", () => {
    expect(moveCostCanConfirm(gates(), ready)).toBe(true);
    // No preview yet.
    expect(moveCostCanConfirm(gates(), { ...ready, base: null })).toBe(false);
    // The preview was refused.
    expect(moveCostCanConfirm(gates(), { ...ready, failed: true })).toBe(false);
    // The preview is still on its way.
    expect(moveCostCanConfirm(gates(), { ...ready, busy: true })).toBe(false);
    // The move is on its way.
    expect(moveCostCanConfirm(gates(), { ...ready, saving: true })).toBe(false);
  });

  it("needs the preview of the whole move when there is a payment", () => {
    const link = gates({ choice: "link", linkId: 41 });
    expect(link.payment).not.toBeNull();
    expect(moveCostCanConfirm(link, ready)).toBe(true);
    // The preview of the whole move has not arrived yet.
    expect(moveCostCanConfirm(link, { ...ready, final: null })).toBe(false);
  });

  it("is refused while the form still has something wrong", () => {
    expect(moveCostCanConfirm(gates({ choice: "link" }), ready)).toBe(false);
    expect(moveCostCanConfirm(gates({ countText: "0" }), ready)).toBe(false);
    expect(moveCostCanConfirm(gates({ nextDueDate: "" }), ready)).toBe(false);
  });

  it("keeps the payment controls while the payment is being typed", () => {
    // The due comes from the preview of the plan's own terms: typing the payment does not move it.
    const before = gates({ choice: "record", recordAmountText: "500" });
    const after = gates({ choice: "record", recordAmountText: "1000" });
    expect(before.recordDate).toBe(after.recordDate);
    expect(before.plan).toEqual(after.plan);
    expect(after.payment).toEqual({ mode: "record", amount: "1000", date: TODAY, spendingChannelId: 1 });
  });
});

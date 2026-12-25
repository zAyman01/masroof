import { describe, expect, it } from "vitest";
import { debtBalance, debtReminderState, remainingAfterDebtLink, repaymentProblem, repaymentReady } from "./debts";

describe("the repayment the user typed", () => {
  it("reads an amount above zero", () => {
    expect(repaymentProblem("1,200", 680_000)).toBeNull();
    expect(repaymentProblem("1200", 680_000)).toBeNull();
  });

  it("refuses an amount that cannot be read", () => {
    expect(repaymentProblem("", 680_000)).toBe("debtErrAmount");
    expect(repaymentProblem("abc", 680_000)).toBe("debtErrAmount");
    expect(repaymentProblem("0", 680_000)).toBe("debtErrAmount");
  });

  it("refuses an amount above what the debt still owes", () => {
    expect(repaymentProblem("6,800", 680_000)).toBeNull();
    expect(repaymentProblem("6,800.01", 680_000)).toBe("debtPayOver");
  });

  it("may be confirmed only with an amount that fits, a category and a channel", () => {
    expect(repaymentReady({ amountText: "1,200", remaining: 680_000, categoryId: 2, channelId: 1, channelKnown: true })).toBe(true);
    expect(repaymentReady({ amountText: "9,000", remaining: 680_000, categoryId: 2, channelId: 1, channelKnown: true })).toBe(false);
    expect(repaymentReady({ amountText: "1,200", remaining: 680_000, categoryId: undefined, channelId: 1, channelKnown: true })).toBe(false);
    expect(repaymentReady({ amountText: "1,200", remaining: 680_000, categoryId: 2, channelId: 1, channelKnown: false })).toBe(false);
  });
});

describe("the debt's balance", () => {
  it("keeps EGP 8,000 minus EGP 1,200 at EGP 6,800", () => {
    expect(debtBalance({ originalAmount: 800_000, paidAmount: 120_000, remainingAmount: 680_000 })).toEqual({
      owed: 800_000,
      paid: 120_000,
      left: 680_000,
      settled: false,
    });
  });

  it("is settled when nothing is left", () => {
    expect(debtBalance({ originalAmount: 800_000, paidAmount: 800_000, remainingAmount: 0 }).settled).toBe(true);
  });

  it("never goes below zero after a link", () => {
    expect(remainingAfterDebtLink(680_000, 120_000)).toBe(560_000);
    expect(remainingAfterDebtLink(100_000, 120_000)).toBe(0);
  });
});

describe("the informational repay-by reminder", () => {
  it("warns for overdue dates and dates within seven days, but not after repayment", () => {
    expect(debtReminderState("2027-01-09", "2027-01-10", false)).toBe("overdue");
    expect(debtReminderState("2027-01-17", "2027-01-10", false)).toBe("soon");
    expect(debtReminderState("2027-01-18", "2027-01-10", false)).toBeNull();
    expect(debtReminderState("2027-01-09", "2027-01-10", true)).toBeNull();
  });
});

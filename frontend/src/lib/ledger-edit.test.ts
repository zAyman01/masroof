import { describe, expect, it } from "vitest";
import { installmentEditErrorKey, installmentEditProblem } from "./ledger-edit";

const values = (over: Partial<{ amount: string; date: string; categoryKey: string }> = {}) => ({
  amount: "600",
  date: "2027-01-26",
  categoryKey: "shopping",
  ...over,
});

describe("installmentEditProblem", () => {
  it("accepts a positive amount and a real date", () => {
    expect(installmentEditProblem(values())).toBeNull();
    expect(installmentEditProblem(values({ amount: "1,250.50" }))).toBeNull();
  });

  it("refuses an amount that is not a positive number", () => {
    expect(installmentEditProblem(values({ amount: "" }))).toBe("ledgerEditErrAmount");
    expect(installmentEditProblem(values({ amount: "abc" }))).toBe("ledgerEditErrAmount");
    expect(installmentEditProblem(values({ amount: "0" }))).toBe("ledgerEditErrAmount");
  });

  it("refuses a date that is not a real day", () => {
    expect(installmentEditProblem(values({ date: "2027-02-30" }))).toBe("ledgerEditErrDate");
    expect(installmentEditProblem(values({ date: "" }))).toBe("ledgerEditErrDate");
  });
});

describe("installmentEditErrorKey", () => {
  it("names the reason the API refused the change", () => {
    expect(installmentEditErrorKey({ status: 400 })).toBe("ledgerEditRefused");
    expect(installmentEditErrorKey({ status: 409, data: { code: "insufficient_channel_funds" } })).toBe(
      "ledgerEditChannelRejected",
    );
    expect(installmentEditErrorKey({ status: 409, data: { code: "retroactive_channel_conflict" } })).toBe(
      "ledgerEditConflict",
    );
    expect(installmentEditErrorKey({ status: 500 })).toBe("ledgerEditFailed");
    expect(installmentEditErrorKey(undefined)).toBe("ledgerEditFailed");
  });
});

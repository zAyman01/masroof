import { describe, expect, it } from "vitest";
import type { CycleIncome } from "@/store/income";
import { incomeChange, incomeDraft, previewPayday } from "./income-edit";

const income: CycleIncome = {
  salary: 1_800_000,
  postedSalary: 1_650_000,
  channelId: 2,
  payDay: 25,
  nextPayday: "2027-01-25",
  delayed: false,
  allocationConflict: false,
  pending: null,
};

describe("regular payment corrections", () => {
  it("keeps this cycle's correction separate from the next estimate", () => {
    expect(incomeDraft(income, "current").amount).toBe("16500");
    expect(incomeDraft(income, "next").amount).toBe("18000");
    const current = { ...incomeDraft(income, "current"), amount: "١٦٬٥٠٠٫٥٠" };
    expect(incomeChange(income, current)).toEqual({ effective: "current", salary: 1_650_050 });
  });

  it("moves a single payment without resetting its corrected amount", () => {
    const current = { ...incomeDraft(income, "current"), channelId: 3 };
    expect(incomeChange(income, current)).toEqual({ effective: "current", channelId: 3 });
  });

  it("confirms the delayed amount, including a previous correction", () => {
    const delayed = { ...income, postedSalary: 0, delayed: true, delayedAmount: 1_650_000 };
    const receipt = incomeDraft(delayed, "current");
    expect(receipt.amount).toBe("16500");
    expect(incomeChange(delayed, receipt)).toEqual({ effective: "current", delayed: false, salary: 1_650_000 });
  });

  it("previews the first future payday, clamping short months and rejecting invalid days", () => {
    const draft = { ...incomeDraft(income, "next"), payDay: "31" };
    expect(previewPayday("2026-12-31", draft, income)).toBe("2027-01-31");
    expect(previewPayday("2027-01-31", draft, income)).toBe("2027-02-28");
    expect(previewPayday("2028-02-01", draft, income)).toBe("2028-02-29");
    for (const payDay of ["", "0", "1.5", "32", "2e1"]) {
      expect(previewPayday("2027-01-31", { ...draft, payDay }, income)).toBeNull();
    }
  });

  it("retains previously scheduled changes when editing the next amount", () => {
    const planned = { ...income, pending: { payDay: 3, salary: 2_000_000, channelId: 7 }, nextPayday: "2027-01-03" };
    const draft = incomeDraft(planned, "next");
    expect(draft).toMatchObject({ amount: "20000", channelId: 7, payDay: "3" });
    expect(previewPayday("2026-12-27", draft, planned)).toBe("2027-01-03");
    expect(incomeChange(planned, { ...draft, amount: "19000" })).toEqual({ effective: "next", salary: 1_900_000 });
  });
});

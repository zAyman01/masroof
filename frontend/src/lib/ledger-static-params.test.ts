import { describe, expect, it } from "vitest";
import { staticLedgerMonthParams, staticLedgerYearParams } from "./ledger-static-params";

describe("ledger static params", () => {
  it("zero-pads the month, the shape the app links to", () => {
    // `groupByMonth` slices `MM` out of the date, so the links are /ledger/2026/01.
    const params = staticLedgerMonthParams();
    expect(params.some((p) => p.month === "01")).toBe(true);
    expect(params.some((p) => p.month === "1")).toBe(false);
  });

  it("covers every month of every year in the window", () => {
    expect(staticLedgerMonthParams().length).toBe(72);
    expect(staticLedgerYearParams().length).toBe(6);
    expect(staticLedgerMonthParams().every((p) => /^\d{4}$/.test(p.year) && /^\d{2}$/.test(p.month))).toBe(true);
  });
});

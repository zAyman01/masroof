import { describe, expect, it } from "vitest";
import type { LedgerRow } from "./dashboard";
import {
  findRowPeriod,
  groupByMonth,
  groupByYear,
  monthName,
  parseMonthParam,
  parseTxnHash,
  parseYearParam,
  spendRatio,
  summarizeRows,
} from "./ledger-groups";

const row = (id: number, date: string, amount: number, type: "expense" | "income" = "expense"): LedgerRow => ({
  id,
  date,
  amount,
  type,
  nature: type === "income" ? "fixed" : "variable",
  categoryKey: "groceries",
  nameAr: "سوبرماركت",
  nameEn: "Groceries",
  note: "",
  merchantNorm: "",
});

describe("ledger-groups", () => {
  it("validates year and month params", () => {
    expect(parseYearParam("2026")).toBe("2026");
    expect(parseYearParam("26")).toBeNull();
    expect(parseYearParam("abc")).toBeNull();

    expect(parseMonthParam("3")).toBe("03");
    expect(parseMonthParam("03")).toBe("03");
    expect(parseMonthParam("12")).toBe("12");
    expect(parseMonthParam("0")).toBeNull();
    expect(parseMonthParam("13")).toBeNull();
  });

  it("groups by year newest first with count, spent, and income", () => {
    const rows = [
      row(1, "2024-05-01", 10_000),
      row(2, "2026-12-01", 500_000, "income"),
      row(3, "2026-11-10", 25_000),
      row(4, "2026-12-02", 15_000),
    ];
    expect(groupByYear(rows)).toEqual([
      { key: "2026", count: 3, spent: 40_000, income: 500_000 },
      { key: "2024", count: 1, spent: 10_000, income: 0 },
    ]);
  });

  it("groups by month newest first within a year", () => {
    const rows = [
      row(1, "2026-03-01", 10_000),
      row(2, "2026-12-01", 500_000, "income"),
      row(3, "2026-12-02", 20_000),
    ];
    expect(groupByMonth(rows)).toEqual([
      { key: "12", count: 2, spent: 20_000, income: 500_000 },
      { key: "03", count: 1, spent: 10_000, income: 0 },
    ]);
  });

  it("formats localized month names and resolves #txn-<id> hashes", () => {
    expect(monthName("2026", "12", "en")).toBe("December");
    expect(monthName("2026", "12", "ar")).toBe("ديسمبر");
    expect(parseTxnHash("#txn-42")).toBe(42);
    expect(parseTxnHash("#nope")).toBeNull();
    expect(findRowPeriod([row(42, "2025-07-19", 5_000)], 42)).toEqual({ year: "2025", month: "07" });
    expect(findRowPeriod([], 42)).toBeNull();
  });

  it("summarizes rows and computes spend ratio", () => {
    const rows = [
      row(1, "2026-12-01", 100_000, "income"),
      row(2, "2026-12-02", 40_000, "expense"),
    ];
    expect(summarizeRows(rows)).toEqual({ count: 2, spent: 40_000, income: 100_000, net: 60_000 });
    expect(spendRatio(40_000, 100_000)).toBe(40);
    expect(spendRatio(150_000, 100_000)).toBe(100);
    expect(spendRatio(10_000, 0)).toBe(100);
    expect(spendRatio(0, 0)).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import type { Category, Txn } from "@/domain/types";
import { categoryTotals, ledgerRows, sharePercent } from "./dashboard";

const cats: Record<number, Category> = {
  1: { id: 1, key: "rent", nameAr: "الإيجار", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  2: { id: 2, key: "groceries", nameAr: "البقالة", nameEn: "Groceries", kind: "expense", nature: "variable", essential: true },
  3: { id: 3, key: "salary", nameAr: "المرتب", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
};
const txn = (id: number, date: string, categoryId: number, amount: number, type: Txn["type"] = "expense"): Txn => ({
  id, date, amount, type, categoryId, merchantNorm: "", note: "", nature: cats[categoryId].nature, essential: false, source: "form",
});

describe("categoryTotals", () => {
  it("sums expenses per category, largest first, excluding income", () => {
    const txns = [txn(1, "2026-11-01", 2, 100), txn(2, "2026-11-02", 1, 500), txn(3, "2026-11-03", 2, 450), txn(4, "2026-11-01", 3, 9000, "income")];
    expect(categoryTotals(txns, cats).map((c) => [c.key, c.total])).toEqual([["groceries", 550], ["rent", 500]]);
  });
});

describe("ledgerRows", () => {
  it("orders newest first by date then id", () => {
    const txns = [txn(1, "2026-11-01", 2, 1), txn(3, "2026-11-02", 2, 1), txn(2, "2026-11-02", 2, 1)];
    expect(ledgerRows(txns, cats).map((r) => r.id)).toEqual([3, 2, 1]);
    expect(ledgerRows(txns, cats)[0]).toMatchObject({ categoryKey: "groceries", nature: "variable" });
  });
});

describe("sharePercent", () => {
  it("handles zero totals", () => {
    expect(sharePercent(0, 0)).toBe(0);
    expect(sharePercent(1, 3)).toBe(25);
  });
});

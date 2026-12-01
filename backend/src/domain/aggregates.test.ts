import { describe, expect, it } from "vitest";
import { categoryTotals, sharePercent } from "./aggregates";
import type { Category, Nature, Txn } from "./types";

const cats: Record<number, Category> = {
  1: { id: 1, key: "rent", nameAr: "الإيجار", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  2: { id: 2, key: "groceries", nameAr: "البقالة", nameEn: "Groceries", kind: "expense", nature: "variable", essential: true },
  3: { id: 3, key: "salary", nameAr: "المرتب", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
};
const txn = (id: number, categoryId: number, amount: number, type: Txn["type"] = "expense", nature?: Nature): Txn => ({
  id, date: "2026-11-01", amount, type, categoryId, merchantNorm: "", note: "",
  nature: nature ?? cats[categoryId].nature, essential: false, source: "form",
});

describe("categoryTotals", () => {
  it("sums expenses per category, largest first, excluding income", async () => {
    const txns = [txn(1, 2, 100), txn(2, 1, 500), txn(3, 2, 450), txn(4, 3, 9000, "income")];
    expect(categoryTotals(txns, cats).map((c) => [c.key, c.nature, c.total])).toEqual([
      ["groceries", "variable", 550],
      ["rent", "fixed", 500],
    ]);
  });
  it("splits a category by the txn's effective nature (override)", async () => {
    const txns = [txn(1, 2, 100), txn(2, 2, 300, "expense", "fixed")];
    expect(categoryTotals(txns, cats).map((c) => [c.key, c.nature, c.total])).toEqual([
      ["groceries", "fixed", 300],
      ["groceries", "variable", 100],
    ]);
  });
  it("is empty for no expenses", async () => {
    expect(categoryTotals([], cats)).toEqual([]);
  });
});

describe("sharePercent", () => {
  it("handles zero totals", async () => {
    expect(sharePercent(0, 0)).toBe(0);
    expect(sharePercent(1, 3)).toBe(25);
  });
});

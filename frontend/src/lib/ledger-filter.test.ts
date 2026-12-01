import { describe, expect, it } from "vitest";
import type { LedgerRow } from "./dashboard";
import { filterRows, type LedgerFilter } from "./ledger-filter";

const row = (o: Partial<LedgerRow>): LedgerRow => ({
  id: 1, date: "2026-12-01", amount: 100, type: "expense", nature: "variable",
  categoryKey: "fuel", nameAr: "بنزين", nameEn: "Fuel", note: "", merchantNorm: "", ...o,
});
const rows = [
  row({ id: 3, note: "petrol", nameEn: "Fuel" }),
  row({ id: 2, type: "income", nature: "fixed", nameEn: "Salary", nameAr: "مرتب", categoryKey: "salary", note: "250" }),
  row({ id: 1, nature: "fixed", nameEn: "Rent", nameAr: "إيجار", merchantNorm: "landlord" }),
];
const all: LedgerFilter = { query: "", type: "all", nature: "all" };

describe("filterRows", () => {
  it("empty filter returns every row in order", () => expect(filterRows(rows, all).map((r) => r.id)).toEqual([3, 2, 1]));
  it("matches the English category name, case-insensitively", () => expect(filterRows(rows, { ...all, query: "fuel" }).map((r) => r.id)).toEqual([3]));
  it("matches the note", () => expect(filterRows(rows, { ...all, query: "PETROL" }).map((r) => r.id)).toEqual([3]));
  it("matches the merchant", () => expect(filterRows(rows, { ...all, query: "landlord" }).map((r) => r.id)).toEqual([1]));
  it("matches the Arabic name", () => expect(filterRows(rows, { ...all, query: "إيجار" }).map((r) => r.id)).toEqual([1]));
  it("Arabic-Indic digits match Latin digits in a note", () => expect(filterRows(rows, { ...all, query: "٢٥٠" }).map((r) => r.id)).toEqual([2]));
  it("type income keeps only income", () => expect(filterRows(rows, { ...all, type: "income" }).map((r) => r.id)).toEqual([2]));
  it("nature fixed keeps only fixed", () => expect(filterRows(rows, { ...all, nature: "fixed" }).map((r) => r.id)).toEqual([2, 1]));
  it("filters combine", () => expect(filterRows(rows, { query: "rent", type: "expense", nature: "fixed" }).map((r) => r.id)).toEqual([1]));
});

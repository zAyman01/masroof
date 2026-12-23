import type { SafeToSpend } from "@masroof/domain/formulas";
import { describe, expect, it } from "vitest";
import type { DashboardDto } from "./dashboard";
import { greetingKey, hasHistory, ledgerPageHeader, pageTotal, safeState } from "./ledger-page";

describe("ledgerPageHeader", () => {
  const nov = { start: "2026-11-25", end: "2026-12-24" };
  it("numbers the page by day in cycle and names the cycle-start month", () => {
    expect(ledgerPageHeader(nov, "2026-12-13", "ar")).toMatchObject({ page: 19, of: 30 });
    expect(ledgerPageHeader(nov, "2026-12-13", "ar").title).toContain("نوفمبر");
    expect(ledgerPageHeader(nov, "2026-12-13", "en").title).toContain("November");
  });
  it("uses the real cycle length (28 and 31 days)", () => {
    expect(ledgerPageHeader({ start: "2027-02-01", end: "2027-02-28" }, "2027-02-10", "en").of).toBe(28);
    expect(ledgerPageHeader({ start: "2026-12-01", end: "2026-12-31" }, "2026-12-31", "en")).toMatchObject({ page: 31, of: 31 });
  });
  it("clamps today outside the cycle to the first or last page", () => {
    expect(ledgerPageHeader(nov, "2026-11-01", "en").page).toBe(1);
    expect(ledgerPageHeader(nov, "2027-01-30", "en").page).toBe(30);
  });
  it("is not shifted by time zones at month edges", () => {
    expect(ledgerPageHeader({ start: "2026-03-01", end: "2026-03-31" }, "2026-03-01", "en")).toMatchObject({ page: 1, of: 31 });
    expect(ledgerPageHeader({ start: "2026-03-01", end: "2026-03-31" }, "2026-03-01", "en").title).toContain("March");
  });
});

const sts = (over: Partial<SafeToSpend>): SafeToSpend => ({
  income: 1_800_000,
  fixed: 720_000,
  goal: 0,
  variable: 730_000,
  installment: 0,
  debt: 0,
  debtReserved: 0,
  available: 350_000,
  daysRemaining: 11,
  safePerDay: 31_800,
  reason: "ok",
  evidenceIds: [],
  ...over,
});

describe("safeState", () => {
  it("is ok with money left per day", () => expect(safeState(sts({}))).toBe("ok"));
  it("is zero when nothing is left per day", () => expect(safeState(sts({ safePerDay: 0, available: 0 }))).toBe("zero"));
  it("is over when overspent, whatever safePerDay says", () => {
    expect(safeState(sts({ reason: "overspent", safePerDay: 0, available: -50_000 }))).toBe("over");
  });
});

const dto = (over: Partial<DashboardDto>): DashboardDto => ({
  today: "2026-12-13",
  cycle: { start: "2026-11-25", end: "2026-12-24", lengthDays: 30 },
  safeToSpend: sts({}),
  categoryTotals: [],
  ledgerRows: [],
  daily: { lengthDays: 30, points: [], projectedRunOutDay: null },
  history: [{ start: "2026-11-25", end: "2026-12-24", income: 0, fixed: 0, variable: 0, installment: 0, debt: 0, net: 0, current: true }],
  ...over,
});

describe("hasHistory", () => {
  it("is false for a new account: no entries and no past cycles", () => expect(hasHistory(dto({}))).toBe(false));
  it("is true once the cycle has an entry", () => {
    const row = { id: 1, date: "2026-12-01", amount: 1000, type: "expense" as const, nature: "variable" as const, categoryKey: "food", nameAr: "أكل", nameEn: "Food", note: "", merchantNorm: "" };
    expect(hasHistory(dto({ ledgerRows: [row] }))).toBe(true);
  });
  it("is true when a past cycle exists", () => {
    const past = { start: "2026-10-25", end: "2026-11-24", income: 1, fixed: 0, variable: 0, installment: 0, debt: 0, net: 1, current: false };
    expect(hasHistory(dto({ history: [past, dto({}).history[0]] }))).toBe(true);
  });
});

describe("greetingKey", () => {
  it("says good morning before noon and good evening after", () => {
    expect(greetingKey(0)).toBe("greetMorning");
    expect(greetingKey(11)).toBe("greetMorning");
    expect(greetingKey(12)).toBe("greetEvening");
    expect(greetingKey(23)).toBe("greetEvening");
  });
});

describe("pageTotal", () => {
  it("sums the expenses on the page and leaves income out", () => {
    const r = (id: number, amount: number, type: "income" | "expense") => ({ id, date: "2026-12-01", amount, type, nature: "variable" as const, categoryKey: "x", nameAr: "", nameEn: "", note: "", merchantNorm: "" });
    expect(pageTotal([r(1, 25_000, "expense"), r(2, 1_800_000, "income"), r(3, 4_500, "expense")])).toBe(29_500);
    expect(pageTotal([])).toBe(0);
  });
});

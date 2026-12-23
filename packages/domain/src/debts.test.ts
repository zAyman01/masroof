import { describe, expect, it } from "vitest";
import { cycleFor } from "./cycle";
import {
  debtImpact,
  debtPaid,
  debtRemaining,
  debtRepaymentFits,
  linkedDebtTxnIds,
  type DebtRepaymentState,
  type DebtsState,
} from "./debts";
import { fixedTotal, safeToSpend } from "./formulas";
import type { LedgerSnapshot } from "./snapshot";
import type { Category, Txn } from "./types";

const CATS: Category[] = [
  { id: 1, key: "salary", nameAr: "", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
  { id: 2, key: "rent", nameAr: "", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  { id: 3, key: "groceries", nameAr: "", nameEn: "Groceries", kind: "expense", nature: "variable", essential: true },
];
const CAT: Record<number, Category> = Object.fromEntries(CATS.map((c) => [c.id, c]));
const SALARY = 1;
const RENT = 2;
const GROC = 3;

const TODAY = "2026-11-21"; // payDay 1 -> cycle 2026-11-01..2026-11-30

let nextTxnId = 1;
function txn(categoryId: number, amount: number, date: string): Txn {
  const c = CAT[categoryId]!;
  return {
    id: nextTxnId++,
    date,
    amount,
    type: c.kind,
    categoryId,
    merchantNorm: c.key,
    note: "",
    nature: c.nature,
    essential: c.essential,
    source: "seed",
  };
}

/** An expense with the id the debt's repayment points at. */
function repaymentExpense(categoryId: number, amount: number, date: string, id: number): Txn {
  return { ...txn(categoryId, amount, date), id };
}

const repayment = (amount: number, transactionId: number): DebtRepaymentState => ({
  debtId: 1,
  transactionId,
  amount,
  date: "2026-11-10",
});

function snap(over: {
  current?: Txn[];
  fixedItems?: LedgerSnapshot["fixedItems"];
  debts?: DebtsState;
}): LedgerSnapshot {
  return {
    today: TODAY,
    salary: 2_000_000,
    current: { cycle: cycleFor(TODAY, 1), txns: over.current ?? [] },
    past: [],
    categories: CAT,
    fixedItems: over.fixedItems ?? [],
    debts: over.debts,
    goals: [],
  };
}

describe("personal debts", () => {
  it("keeps the unpaid balance of EGP 8,000 down to EGP 6,800 after EGP 1,200", () => {
    const repayments = [repayment(120_000, 1)];
    expect(debtPaid(repayments)).toBe(120_000);
    expect(debtRemaining(800_000, repayments)).toBe(680_000);
  });

  it("reserves nothing: an undated debt has no due to hold money back", () => {
    const debts: DebtsState = { debts: [{ id: 1, originalAmount: 800_000 }], repayments: [] };
    expect(debtImpact(debts, cycleFor(TODAY, 1))).toEqual({ actual: 0, reserve: 0, total: 0 });
  });

  it("counts the repayments that happened once, in the cycle they were made in", () => {
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 800_000 }],
      repayments: [repayment(120_000, 1)],
    };
    expect(debtImpact(debts, cycleFor(TODAY, 1))).toEqual({ actual: 120_000, reserve: 0, total: 120_000 });
    // A repayment from another cycle does not reach this one.
    const later = { ...debts, repayments: [{ ...repayment(120_000, 1), date: "2026-12-02" }] };
    expect(debtImpact(later, cycleFor(TODAY, 1)).actual).toBe(0);
  });

  it("never lets the repayments add up to more than the original amount", () => {
    const repayments = [repayment(800_000, 1)];
    expect(debtRepaymentFits(800_000, repayments, 0)).toBe(false);
    expect(debtRepaymentFits(800_000, repayments, 1)).toBe(false);
    expect(debtRepaymentFits(800_000, [], 800_000)).toBe(true);
  });

  it("refuses a repayment that is not a positive amount", () => {
    expect(debtRepaymentFits(800_000, [], 0)).toBe(false);
    expect(debtRepaymentFits(800_000, [], -1)).toBe(false);
    expect(debtRepaymentFits(800_000, [], 1.5)).toBe(false);
  });

  it("never reports a negative balance", () => {
    expect(debtRemaining(800_000, [repayment(900_000, 1)])).toBe(0);
  });

  it("collects the expenses that already pay a debt, for the linkable pickers", () => {
    expect([...linkedDebtTxnIds({ debts: [], repayments: [repayment(1, 7), repayment(2, 9)] })]).toEqual([7, 9]);
  });
});

describe("a debt in the budget", () => {
  const debts: DebtsState = {
    debts: [{ id: 1, originalAmount: 800_000 }],
    repayments: [repayment(120_000, 101)],
  };

  it("counts a repayment once in a fixed category, and leaves the reserve alone", () => {
    const before = snap({
      current: [txn(SALARY, 2_000_000, "2026-11-01"), txn(RENT, 300_000, "2026-11-05")],
      fixedItems: [{ categoryId: RENT, expected: 500_000 }],
    });
    const after = snap({
      current: [
        txn(SALARY, 2_000_000, "2026-11-01"),
        txn(RENT, 300_000, "2026-11-05"),
        repaymentExpense(RENT, 120_000, "2026-11-10", 101),
      ],
      fixedItems: [{ categoryId: RENT, expected: 500_000 }],
      debts,
    });
    // The repayment is not an ordinary deduction: the reserve is unchanged and the money is gone.
    expect(fixedTotal(before)).toBe(500_000);
    expect(fixedTotal(after)).toBe(500_000);
    expect(safeToSpend(after).debt).toBe(120_000);
    expect(safeToSpend(after).available).toBe(safeToSpend(before).available - 120_000);
  });

  it("counts a repayment once in a variable category", () => {
    const before = snap({ current: [txn(SALARY, 2_000_000, "2026-11-01")] });
    const after = snap({
      current: [txn(SALARY, 2_000_000, "2026-11-01"), repaymentExpense(GROC, 120_000, "2026-11-10", 101)],
      debts,
    });
    expect(safeToSpend(after).variable).toBe(0);
    expect(safeToSpend(after).debt).toBe(120_000);
    expect(safeToSpend(after).available).toBe(safeToSpend(before).available - 120_000);
  });

  it("reserves nothing for the unpaid remainder", () => {
    const withDebt = snap({
      current: [txn(SALARY, 2_000_000, "2026-11-01")],
      debts,
    });
    const withoutDebt = snap({ current: [txn(SALARY, 2_000_000, "2026-11-01")] });
    // The debt of EGP 8,000 holds nothing back: only the EGP 1,200 paid counts.
    expect(safeToSpend(withDebt).available).toBe(safeToSpend(withoutDebt).available - 120_000);
    expect(safeToSpend(withDebt).installment).toBe(0);
  });
});

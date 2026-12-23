import { describe, expect, it } from "vitest";
import { cycleFor } from "./cycle";
import {
  debtDueProgress,
  debtImpact,
  debtNextDue,
  debtPaid,
  debtProgressById,
  debtRemaining,
  debtRemainingAt,
  debtRepaymentFits,
  debtScheduleAsOf,
  debtScheduleReserve,
  debtScheduledUnpaid,
  debtStandingRows,
  linkedDebtTxnIds,
  type DebtRepaymentState,
  type DebtScheduleRowState,
  type DebtScheduleState,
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

let nextLinkId = 1;
/** One repayment link: the link id is the order it was recorded in, the expense id is not. */
const repayment = (
  amount: number,
  transactionId: number,
  over: Partial<DebtRepaymentState> = {},
): DebtRepaymentState => ({
  debtId: 1,
  linkId: nextLinkId++,
  transactionId,
  amount,
  date: "2026-11-10",
  ...over,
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
    expect(debtImpact(debts, cycleFor(TODAY, 1), TODAY)).toEqual({ actual: 0, reserve: 0, total: 0 });
  });

  it("counts the repayments that happened once, in the cycle they were made in", () => {
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 800_000 }],
      repayments: [repayment(120_000, 1)],
    };
    expect(debtImpact(debts, cycleFor(TODAY, 1), TODAY)).toEqual({
      actual: 120_000,
      reserve: 0,
      total: 120_000,
    });
    // A repayment from another cycle does not reach this one.
    const later = { ...debts, repayments: [{ ...repayment(120_000, 1), date: "2026-12-02" }] };
    expect(debtImpact(later, cycleFor(TODAY, 1), TODAY).actual).toBe(0);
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
    expect(safeToSpend(after).debtReserved).toBe(0);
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

/** The agreed schedule of the example: four EGP 1,500 dues and the final EGP 800. */
const SCHEDULED_ROWS: DebtScheduleRowState[] = [
  { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-25", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
  { id: 2, debtId: 1, sequence: 2, dueDate: "2026-12-05", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
  { id: 3, debtId: 1, sequence: 3, dueDate: "2027-01-05", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
  { id: 4, debtId: 1, sequence: 4, dueDate: "2027-02-05", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
  { id: 5, debtId: 1, sequence: 5, dueDate: "2027-03-05", plannedAmount: 80_000, waivedOn: null, waivedAtLinkId: null },
];

/** The EGP 1,200 repayment of the example: it was made before the agreement. */
const BASELINE = repayment(120_000, 101);

const schedule = (
  rows: DebtScheduleRowState[] = SCHEDULED_ROWS,
  activatedOn = TODAY,
  baselineLinkId = BASELINE.linkId,
): DebtScheduleState => ({
  debtId: 1,
  activatedOn,
  baselineLinkId,
  rows,
});

/** The debt of the example: EGP 8,000 with EGP 1,200 already repaid. */
const scheduledDebts = (over: Partial<DebtsState> = {}): DebtsState => ({
  debts: [{ id: 1, originalAmount: 800_000 }],
  repayments: [BASELINE],
  schedules: [schedule()],
  ...over,
});

describe("a scheduled debt", () => {
  const cycle = cycleFor(TODAY, 1);

  it("schedules exactly the outstanding amount: four EGP 1,500 dues and the final EGP 800", () => {
    const total = SCHEDULED_ROWS.reduce((sum, row) => sum + row.plannedAmount, 0);
    expect(total).toBe(680_000);
    expect(debtRemaining(800_000, [repayment(120_000, 1)])).toBe(total);
  });

  it("reserves only the dues that are due by the cycle's end", () => {
    const impact = debtImpact(scheduledDebts(), cycle, TODAY);
    // The EGP 1,200 paid is an actual; the EGP 1,500 due on 25 Nov is the only reserve.
    expect(impact).toEqual({ actual: 120_000, reserve: 150_000, total: 270_000 });
  });

  it("never counts the repayment made before the agreement twice, even on the same day", () => {
    // The EGP 1,200 was recorded before the agreement, and the agreement covers the EGP 6,800
    // that was left: it does not pay the first due as well.
    const progress = debtProgressById(scheduledDebts().schedules, 1, [BASELINE], TODAY);
    expect(progress.get(1)).toEqual({ id: 1, paid: 0, unpaid: 150_000 });
  });

  it("does not reserve a due that belongs to a later cycle", () => {
    const rows = SCHEDULED_ROWS.map((row) =>
      row.id === 1 ? { ...row, dueDate: "2026-12-05" } : row.id === 2 ? { ...row, dueDate: "2027-01-05" } : row,
    );
    const debts = scheduledDebts({ schedules: [schedule(rows)] });
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(0);
  });

  it("replaces the reserve with the payment once, and the total stays flat", () => {
    const before = debtImpact(scheduledDebts(), cycle, TODAY);
    const debts = scheduledDebts({
      // The repayment was recorded after the agreement, so it settles the oldest due.
      repayments: [BASELINE, repayment(150_000, 102)],
    });
    const after = debtImpact(debts, cycle, TODAY);
    // The payment settles the oldest due, so the reserve it replaces is gone and the actual took
    // its place.
    expect(after.actual).toBe(270_000);
    expect(after.reserve).toBe(0);
    expect(after.total).toBe(before.total);
  });

  it("keeps the part of a due that is still unpaid reserved", () => {
    const before = debtImpact(scheduledDebts(), cycle, TODAY);
    const debts = scheduledDebts({
      repayments: [BASELINE, repayment(50_000, 102)],
    });
    // EGP 500 of the EGP 1,500 due is paid after the agreement: EGP 1,000 stays reserved.
    const impact = debtImpact(debts, cycle, TODAY);
    expect(impact.reserve).toBe(100_000);
    expect(impact.actual).toBe(before.actual + 50_000);
    expect(debtProgressById(debts.schedules, 1, debts.repayments, TODAY).get(1)).toEqual({
      id: 1,
      paid: 50_000,
      unpaid: 100_000,
    });
  });

  it("reserves an overdue due in the open cycle", () => {
    const rows = SCHEDULED_ROWS.map((row) => (row.id === 1 ? { ...row, dueDate: "2026-10-05" } : row));
    const debts = scheduledDebts({ schedules: [schedule(rows)] });
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(150_000);
  });

  it("leaves a cycle that closed before the agreement exactly as it was", () => {
    const debts = scheduledDebts();
    const october = cycleFor("2026-10-15", 1);
    // The agreement came on 21 Nov: October reserved nothing for this debt.
    expect(debtImpact(debts, october, TODAY).reserve).toBe(0);
  });

  it("keeps a cycle that closed before a waiver exactly as it was", () => {
    const rows = SCHEDULED_ROWS.map((row) => (row.id === 1 ? { ...row, dueDate: "2026-10-05" } : row));
    const waived = rows.map((row) => (row.id === 1 ? { ...row, waivedOn: TODAY } : row));
    const debts = scheduledDebts({ schedules: [schedule(waived, "2026-10-01")] });
    const october = cycleFor("2026-10-15", 1);
    // October closed before the waiver, so it keeps the reserve it had.
    expect(debtImpact(debts, october, TODAY).reserve).toBe(150_000);
    // The open cycle releases it.
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(0);
  });

  it("keeps a missed due overdue", () => {
    const rows = SCHEDULED_ROWS.map((row) => (row.id === 1 ? { ...row, dueDate: "2026-10-05" } : row));
    const debts = scheduledDebts({ schedules: [schedule(rows)] });
    const next = debtNextDue([schedule(rows)], 1, debts.repayments, TODAY);
    expect(next).toEqual({ dueDate: "2026-10-05", amount: 150_000 });
  });

  it("measures the debt as of a day, so a later payment never rewrites an earlier cycle", () => {
    const debt = { id: 1, originalAmount: 800_000 };
    const repayments = [repayment(120_000, 1)];
    expect(debtRemainingAt(debt, repayments, "2026-11-09")).toBe(800_000);
    expect(debtRemainingAt(debt, repayments, "2026-11-10")).toBe(680_000);
  });

  it("puts a due that falls on the payday in the new cycle", () => {
    // The payday is the 25th: the cycle before it ends on the 24th.
    const rows: DebtScheduleRowState[] = [
      { id: 1, debtId: 1, sequence: 1, dueDate: "2027-01-25", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
    ];
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 800_000 }],
      repayments: [BASELINE],
      schedules: [schedule(rows, "2027-01-10")],
    };
    expect(debtImpact(debts, cycleFor("2027-01-20", 25), "2027-01-20").reserve).toBe(0);
    expect(debtImpact(debts, cycleFor("2027-01-25", 25), "2027-01-20").reserve).toBe(150_000);
  });
});

describe("what a waiver does to the dues", () => {
  const cycle = cycleFor(TODAY, 1);
  /** Two dues of EGP 1,500 each. */
  const twoDues: DebtScheduleRowState[] = [
    { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-25", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
    { id: 2, debtId: 1, sequence: 2, dueDate: "2026-12-05", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
  ];

  it("does not reopen a due that was paid when a later date is waived", () => {
    // The first due is paid on 10 Nov, the lender drops the second one on 20 Nov.
    const rows = twoDues.map((row) =>
      row.id === 2 ? { ...row, waivedOn: "2026-11-20", waivedAtLinkId: 0 } : row,
    );
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [repayment(150_000, 1)],
      schedules: [schedule(rows, "2026-11-01")],
    };
    // The first due stays paid: it is not opened again by the waiver.
    const progress = debtDueProgress(rows, debts.repayments, { afterLinkId: 0, beforeLinkId: null, until: TODAY });
    expect(progress[0]).toEqual({ id: 1, paid: 150_000, unpaid: 0 });
    expect(progress[1]).toEqual({ id: 2, paid: 0, unpaid: 150_000 });
    // The waived date no longer reserves, and the money it covered is flexible again.
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(0);
    expect(debtRemaining(300_000, debts.repayments)).toBe(150_000);
  });

  it("sends a payment made after a waiver to the next date that stands", () => {
    // The lender drops the first due on 10 Nov, and EGP 500 is paid on 20 Nov.
    const rows = twoDues.map((row) =>
      row.id === 1 ? { ...row, waivedOn: "2026-11-10", waivedAtLinkId: 0 } : row,
    );
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [repayment(50_000, 1, { date: "2026-11-20" })],
      schedules: [schedule(rows, "2026-11-01")],
    };
    // The payment lands on the second due: EGP 1,000 of it is left, not the whole EGP 1,500.
    const progress = debtDueProgress(rows, debts.repayments, { afterLinkId: 0, beforeLinkId: null, until: TODAY });
    expect(progress[0]).toEqual({ id: 1, paid: 0, unpaid: 150_000 });
    expect(progress[1]).toEqual({ id: 2, paid: 50_000, unpaid: 100_000 });
    // The waived date holds nothing in this cycle: the standing date falls in the next one.
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(0);
    expect(debtImpact(debts, cycleFor("2026-12-15", 1), TODAY).reserve).toBe(100_000);
  });

  it("keeps a partial payment on the date it paid before the waiver", () => {
    // EGP 500 was paid on 10 Nov against the first due, and the lender dropped it on 20 Nov.
    const paid = repayment(50_000, 1);
    const rows = twoDues.map((row) =>
      row.id === 1 ? { ...row, waivedOn: "2026-11-20", waivedAtLinkId: paid.linkId } : row,
    );
    const progress = debtDueProgress(rows, [paid], { afterLinkId: 0, beforeLinkId: null, until: TODAY });
    // The payment happened first, so it keeps what it paid: the waiver does not move it.
    expect(progress[0]).toEqual({ id: 1, paid: 50_000, unpaid: 100_000 });
    expect(progress[1]).toEqual({ id: 2, paid: 0, unpaid: 150_000 });
  });

  it("keeps a partial payment made before a same-day waiver on its due", () => {
    // The EGP 500 was recorded first, then the lender dropped the first due on the same day.
    const paid = repayment(50_000, 1);
    const rows = twoDues.map((row) =>
      row.id === 1 ? { ...row, waivedOn: TODAY, waivedAtLinkId: paid.linkId } : row,
    );
    const progress = debtDueProgress(rows, [paid], { afterLinkId: 0, beforeLinkId: null, until: TODAY });
    expect(progress[0]).toEqual({ id: 1, paid: 50_000, unpaid: 100_000 });
    expect(progress[1]).toEqual({ id: 2, paid: 0, unpaid: 150_000 });
  });

  it("sends a payment made after a same-day waiver to the next due", () => {
    // The first due was dropped first, then the EGP 500 was recorded on the same day.
    const paid = repayment(50_000, 1);
    const rows = twoDues.map((row) =>
      row.id === 1 ? { ...row, waivedOn: TODAY, waivedAtLinkId: paid.linkId - 1 } : row,
    );
    const progress = debtDueProgress(rows, [paid], { afterLinkId: 0, beforeLinkId: null, until: TODAY });
    expect(progress[0]).toEqual({ id: 1, paid: 0, unpaid: 150_000 });
    expect(progress[1]).toEqual({ id: 2, paid: 50_000, unpaid: 100_000 });
  });

  it("keeps a missed due overdue after another date is waived", () => {
    const rows: DebtScheduleRowState[] = [
      { id: 1, debtId: 1, sequence: 1, dueDate: "2026-10-05", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
      { id: 2, debtId: 1, sequence: 2, dueDate: "2026-11-25", plannedAmount: 150_000, waivedOn: TODAY, waivedAtLinkId: 0 },
    ];
    // The second date was dropped; the first one was missed and stays the next due.
    expect(debtNextDue([schedule(rows)], 1, [], TODAY)).toEqual({ dueDate: "2026-10-05", amount: 150_000 });
  });

  it("gives a date waived on the same day no money: the payment goes to the next date that stands", () => {
    // The lender drops the first due and EGP 500 is paid on the same day. The day's order is
    // unknown, so the waiver counts: the payment never lands on a date that is no longer a due.
    const rows = twoDues.map((row) =>
      row.id === 1 ? { ...row, waivedOn: "2026-11-20", waivedAtLinkId: 0 } : row,
    );
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [repayment(50_000, 1, { date: "2026-11-20" })],
      schedules: [schedule(rows, "2026-11-01")],
    };
    const progress = debtDueProgress(rows, debts.repayments, { afterLinkId: 0, beforeLinkId: null, until: TODAY });
    expect(progress[0]).toEqual({ id: 1, paid: 0, unpaid: 150_000 });
    expect(progress[1]).toEqual({ id: 2, paid: 50_000, unpaid: 100_000 });
  });

  it("releases the reserve of a waived date and keeps the debt and its payments", () => {
    const rows = SCHEDULED_ROWS.map((row) =>
      row.id === 1 ? { ...row, waivedOn: TODAY, waivedAtLinkId: 0 } : row,
    );
    const debts = scheduledDebts({ schedules: [schedule(rows)] });
    expect(debtImpact(debts, cycle, TODAY)).toEqual({ actual: 120_000, reserve: 0, total: 120_000 });
    // The debt itself did not move: EGP 6,800 is still owed and the EGP 1,200 is still paid.
    expect(debtRemaining(800_000, debts.repayments)).toBe(680_000);
    expect(debtPaid(debts.repayments)).toBe(120_000);
  });

  it("returns to flexible repayment when every remaining date is waived", () => {
    const rows = SCHEDULED_ROWS.map((row) => ({ ...row, waivedOn: TODAY, waivedAtLinkId: 0 }));
    const debts = scheduledDebts({ schedules: [schedule(rows)] });
    expect(debtStandingRows([schedule(rows)], 1, TODAY)).toHaveLength(0);
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(0);
  });

  it("never lets the dues add up to more than what the debt still owes", () => {
    // A payment bigger than the dues pays every due and leaves the rest flexible.
    const progress = debtDueProgress(SCHEDULED_ROWS, [repayment(900_000, 1)], {
      afterLinkId: 0,
      beforeLinkId: null,
      until: TODAY,
    });
    expect(progress.reduce((sum, row) => sum + row.paid, 0)).toBe(680_000);
    expect(progress.reduce((sum, row) => sum + row.unpaid, 0)).toBe(0);
  });

  it("never touches another debt's dues", () => {
    const otherRows: DebtScheduleRowState[] = [
      { id: 9, debtId: 2, sequence: 1, dueDate: "2026-11-25", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
    ];
    const progress = debtDueProgress(otherRows, [repayment(120_000, 1)], {
      afterLinkId: 0,
      beforeLinkId: null,
      until: TODAY,
    });
    expect(progress[0]).toEqual({ id: 9, paid: 0, unpaid: 150_000 });
  });
});

describe("a debt that is agreed again", () => {
  const cycle = cycleFor(TODAY, 1);

  it("keeps the earlier agreement as the dated history of the debt", () => {
    const first: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-01",
      baselineLinkId: 0,
      rows: [
        { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-25", plannedAmount: 150_000, waivedOn: "2026-11-20", waivedAtLinkId: 0 },
        { id: 2, debtId: 1, sequence: 2, dueDate: "2026-12-05", plannedAmount: 150_000, waivedOn: "2026-11-20", waivedAtLinkId: 0 },
      ],
    };
    const second: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-20",
      baselineLinkId: 0,
      rows: [
        { id: 3, debtId: 1, sequence: 1, dueDate: "2026-12-15", plannedAmount: 300_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [],
      schedules: [first, second],
    };
    // The standing agreement is the latest one; the earlier one is the history.
    expect(debtScheduleAsOf(debts.schedules, 1, TODAY)!.activatedOn).toBe("2026-11-20");
    expect(debts.schedules!.map((schedule) => schedule.activatedOn)).toEqual(["2026-11-01", "2026-11-20"]);
    // The waived dates hold nothing and the new date holds what it owes.
    expect(debtImpact(debts, cycle, TODAY).reserve).toBe(0);
    expect(debtScheduledUnpaid(debts.schedules, { id: 1, originalAmount: 300_000 }, [], TODAY)).toBe(300_000);
  });

  it("measures the reserve of the standing agreement only", () => {
    const first: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-10-01",
      baselineLinkId: 0,
      rows: [
        { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-05", plannedAmount: 300_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [],
      schedules: [first],
    };
    // The cycle that closed before the due fell reserved nothing, and the open cycle holds it.
    expect(debtImpact(debts, cycleFor("2026-10-15", 1), TODAY).reserve).toBe(0);
    expect(debtScheduleReserve(debts.schedules, { id: 1, originalAmount: 300_000 }, [], cycle, TODAY)).toBe(300_000);
  });

  it("never lets an earlier agreement's payments pay a later one's dues", () => {
    const payment = repayment(100_000, 1, { date: "2026-11-15" });
    const first: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-01",
      baselineLinkId: 0,
      rows: [
        { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-10", plannedAmount: 300_000, waivedOn: "2026-11-20", waivedAtLinkId: payment.linkId },
      ],
    };
    const second: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-12-01",
      // The agreement was made after the payment, so the payment never pays it.
      baselineLinkId: payment.linkId,
      rows: [
        { id: 2, debtId: 1, sequence: 1, dueDate: "2026-12-20", plannedAmount: 300_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [payment],
      schedules: [first, second],
    };
    // The payment was made while the first agreement stood: it stays there, and the second
    // agreement's due is not paid by it.
    const december = "2026-12-15";
    const progress = debtProgressById(debts.schedules, 1, debts.repayments, december);
    expect(progress.get(1)).toEqual({ id: 1, paid: 100_000, unpaid: 200_000 });
    expect(progress.get(2)).toEqual({ id: 2, paid: 0, unpaid: 300_000 });
    // The reserve never holds more than the debt still owes, so it is EGP 2,000, not EGP 3,000.
    expect(debtImpact(debts, cycleFor(december, 1), december).reserve).toBe(200_000);
  });

  it("keeps a closed cycle's reserve when the debt is agreed again", () => {
    const first: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-10-01",
      baselineLinkId: 0,
      rows: [
        { id: 1, debtId: 1, sequence: 1, dueDate: "2026-10-20", plannedAmount: 300_000, waivedOn: "2026-11-01", waivedAtLinkId: 0 },
      ],
    };
    const second: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-01",
      baselineLinkId: 0,
      rows: [
        { id: 2, debtId: 1, sequence: 1, dueDate: "2026-12-20", plannedAmount: 300_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [],
      schedules: [first, second],
    };
    // October closed before the waiver and before the new agreement: it keeps its EGP 3,000.
    expect(debtImpact(debts, cycleFor("2026-10-15", 1), TODAY).reserve).toBe(300_000);
    // The waived date holds nothing in November, and the new due is not due yet.
    expect(debtImpact(debts, cycleFor(TODAY, 1), TODAY).reserve).toBe(0);
    expect(debtImpact(debts, cycleFor("2026-12-15", 1), TODAY).reserve).toBe(300_000);
  });

  it("counts a repayment made while the debt was flexible once", () => {
    const payment = repayment(50_000, 1, { date: "2026-11-10" });
    const first: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-01",
      baselineLinkId: 0,
      rows: [
        { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-05", plannedAmount: 150_000, waivedOn: "2026-11-05", waivedAtLinkId: 0 },
        { id: 2, debtId: 1, sequence: 2, dueDate: "2026-11-06", plannedAmount: 150_000, waivedOn: "2026-11-05", waivedAtLinkId: 0 },
      ],
    };
    const second: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-15",
      baselineLinkId: payment.linkId,
      rows: [
        { id: 3, debtId: 1, sequence: 1, dueDate: "2026-11-25", plannedAmount: 250_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      // EGP 500 paid while every date was waived: flexible repayment.
      repayments: [payment],
      schedules: [first, second],
    };
    const impact = debtImpact(debts, cycleFor(TODAY, 1), TODAY);
    expect(impact.actual).toBe(50_000);
    expect(impact.reserve).toBe(250_000);
    // The flexible payment is not counted a second time against the new dues.
    expect(impact.total).toBe(300_000);
  });

  it("measures only the agreement that stands, even when a correction reopens an old due", () => {
    // The EGP 1,500 repayment that had settled the first due is corrected down to EGP 500.
    const payment = repayment(50_000, 1);
    const first: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-01",
      baselineLinkId: 0,
      rows: [
        { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-10", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const second: DebtScheduleState = {
      debtId: 1,
      activatedOn: "2026-11-20",
      baselineLinkId: payment.linkId,
      rows: [
        { id: 2, debtId: 1, sequence: 1, dueDate: "2026-12-05", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
      ],
    };
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 300_000 }],
      repayments: [payment],
      schedules: [first, second],
    };
    // The first due owes EGP 1,000 again, but its period is over: only the standing agreement counts.
    expect(debtProgressById(debts.schedules, 1, debts.repayments, TODAY).get(1)).toEqual({
      id: 1,
      paid: 50_000,
      unpaid: 100_000,
    });
    expect(debtScheduledUnpaid(debts.schedules, { id: 1, originalAmount: 300_000 }, debts.repayments, TODAY)).toBe(150_000);
    expect(debtNextDue(debts.schedules, 1, debts.repayments, TODAY)).toEqual({ dueDate: "2026-12-05", amount: 150_000 });
    expect(debtImpact(debts, cycleFor("2026-12-15", 1), "2026-12-15").reserve).toBe(150_000);
  });

  it("follows a corrected repayment", () => {
    const rows: DebtScheduleRowState[] = [
      { id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-25", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
    ];
    const debts: DebtsState = {
      debts: [{ id: 1, originalAmount: 150_000 }],
      repayments: [repayment(150_000, 1)],
      schedules: [schedule(rows)],
    };
    expect(debtImpact(debts, cycleFor(TODAY, 1), TODAY).reserve).toBe(0);
    // The repayment was corrected down to EGP 500: the due reserves the rest again.
    const corrected: DebtsState = { ...debts, repayments: [{ ...debts.repayments[0]!, amount: 50_000 }] };
    expect(debtImpact(corrected, cycleFor(TODAY, 1), TODAY)).toEqual({
      actual: 50_000,
      reserve: 100_000,
      total: 150_000,
    });
  });

  it("adds up the reserve of several scheduled debts", () => {
    const debts: DebtsState = {
      debts: [
        { id: 1, originalAmount: 300_000 },
        { id: 2, originalAmount: 200_000 },
      ],
      repayments: [],
      schedules: [
        {
          debtId: 1,
          activatedOn: TODAY,
          baselineLinkId: 0,
          rows: [{ id: 1, debtId: 1, sequence: 1, dueDate: "2026-11-25", plannedAmount: 300_000, waivedOn: null, waivedAtLinkId: null }],
        },
        {
          debtId: 2,
          activatedOn: TODAY,
          baselineLinkId: 0,
          rows: [{ id: 2, debtId: 2, sequence: 1, dueDate: "2026-11-26", plannedAmount: 200_000, waivedOn: null, waivedAtLinkId: null }],
        },
      ],
    };
    expect(debtImpact(debts, cycleFor(TODAY, 1), TODAY).reserve).toBe(500_000);
  });
});

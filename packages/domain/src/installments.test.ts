import { describe, expect, it } from "vitest";
import { cycleFor } from "./cycle";
import { fixedTotal, safeToSpend } from "./formulas";
import {
  addMonthsClamped,
  applyScheduleChange,
  equalSchedule,
  finishLine,
  generateInstallmentSchedule,
  installmentImpact,
  installmentRemaining,
  installmentRowStatus,
  nextUnpaidRow,
  scheduleTotal,
  settlementAllocations,
  type InstallmentsState,
} from "./installments";
import type { LedgerSnapshot } from "./snapshot";
import type { Category, Txn } from "./types";

const CATS: Category[] = [
  { id: 1, key: "salary", nameAr: "", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
  { id: 2, key: "rent", nameAr: "", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  { id: 3, key: "electronics", nameAr: "", nameEn: "Electronics", kind: "expense", nature: "variable", essential: false },
];
const CAT: Record<number, Category> = Object.fromEntries(CATS.map((c) => [c.id, c]));
const SALARY = 1;
const RENT = 2;
const ELECTRONICS = 3;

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

describe("monthly schedule", () => {
  it("clamps short months and recovers the anchor day", () => {
    expect(generateInstallmentSchedule("2027-01-31", 5)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
    ]);
  });

  it("keeps the anchor through a leap February", () => {
    expect(generateInstallmentSchedule("2028-01-31", 3)).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
  });

  it("uses a stored anchor day when the next due date is already clamped", () => {
    expect(addMonthsClamped("2027-02-28", 1, 31)).toBe("2027-03-31");
    expect(generateInstallmentSchedule("2027-02-28", 2, 31)).toEqual(["2027-02-28", "2027-03-31"]);
  });

  it("rejects an invalid date or count", () => {
    expect(() => generateInstallmentSchedule("2027-02-30", 3)).toThrow();
    expect(() => generateInstallmentSchedule("2027-01-31", 0)).toThrow();
  });
});

describe("schedule changes", () => {
  it("starts from equal rows on the monthly dates", () => {
    expect(equalSchedule("2027-01-31", 6, 100_000)).toEqual([
      { dueDate: "2027-01-31", plannedAmount: 100_000 },
      { dueDate: "2027-02-28", plannedAmount: 100_000 },
      { dueDate: "2027-03-31", plannedAmount: 100_000 },
      { dueDate: "2027-04-30", plannedAmount: 100_000 },
      { dueDate: "2027-05-31", plannedAmount: 100_000 },
      { dueDate: "2027-06-30", plannedAmount: 100_000 },
    ]);
  });

  it("changes one payment, or every payment from it to the end", () => {
    const rows = equalSchedule("2027-01-31", 6, 100_000);
    expect(applyScheduleChange(rows, { index: 3, scope: "one", plannedAmount: 120_000 }).map((row) => row.plannedAmount)).toEqual([
      100_000, 100_000, 100_000, 120_000, 100_000, 100_000,
    ]);
    expect(applyScheduleChange(rows, { index: 3, scope: "from", plannedAmount: 120_000 }).map((row) => row.plannedAmount)).toEqual([
      100_000, 100_000, 100_000, 120_000, 120_000, 120_000,
    ]);
  });

  it("keeps the dates and the other payments as they were", () => {
    const rows = equalSchedule("2027-01-31", 3, 100_000);
    const changed = applyScheduleChange(rows, { index: 1, scope: "from", plannedAmount: 150_000 });
    expect(changed.map((row) => row.dueDate)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(scheduleTotal(changed)).toBe(400_000);
  });

  it("leaves the schedule alone when the payment is not there", () => {
    const rows = equalSchedule("2027-01-31", 3, 100_000);
    expect(applyScheduleChange(rows, { index: 9, scope: "from", plannedAmount: 120_000 })).toEqual(rows);
  });
});

const rows = [
  { id: 11, planId: 1, dueDate: "2027-01-31", plannedAmount: 150_000, voided: false },
  { id: 12, planId: 1, dueDate: "2027-02-28", plannedAmount: 150_000, voided: false },
  { id: 13, planId: 1, dueDate: "2027-03-31", plannedAmount: 150_000, voided: true },
];

describe("plan progress", () => {
  it("derives status from linked payments", () => {
    expect(installmentRowStatus(150_000, 0)).toBe("unpaid");
    expect(installmentRowStatus(150_000, 60_000)).toBe("partially_paid");
    expect(installmentRowStatus(150_000, 150_000)).toBe("settled");
  });

  it("sums unpaid portions and counts open rows, skipping voided ones", () => {
    const payments = [{ scheduleId: 11, transactionId: 1, amount: 100_000, date: "2027-01-10" }];
    expect(installmentRemaining(rows, payments)).toEqual({ amount: 200_000, count: 2 });
  });

  it("finds the next unpaid row and the finish line", () => {
    const payments = [{ scheduleId: 11, transactionId: 1, amount: 150_000, date: "2027-01-10" }];
    expect(nextUnpaidRow(rows, payments)?.id).toBe(12);
    expect(finishLine(rows)).toBe("2027-02-28");
    expect(
      nextUnpaidRow(rows, [
        ...payments,
        { scheduleId: 12, transactionId: 2, amount: 150_000, date: "2027-02-01" },
      ]),
    ).toBeNull();
  });
});

describe("cycle impact", () => {
  const cycle = cycleFor("2027-01-10", 25); // 2026-12-25 .. 2027-01-24

  const state = (payments: InstallmentsState["payments"]): InstallmentsState => ({
    rows: [
      { id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false },
      { id: 22, planId: 1, dueDate: "2027-01-25", plannedAmount: 100_000, voided: false },
    ],
    payments,
  });

  it("reserves unpaid dues due by the cycle end, not the payday due", () => {
    expect(installmentImpact(state([]), cycle, "2027-01-10")).toEqual({ actual: 0, reserve: 150_000, total: 150_000 });
  });

  it("replaces reserve with the actual payment, leaving the total flat", () => {
    const payments = [{ scheduleId: 21, transactionId: 1, amount: 60_000, date: "2027-01-10" }];
    expect(installmentImpact(state(payments), cycle, "2027-01-10")).toEqual({
      actual: 60_000,
      reserve: 90_000,
      total: 150_000,
    });
  });

  it("reserves nothing for a row settled before its due cycle", () => {
    const prepaid: InstallmentsState = {
      rows: [{ id: 22, planId: 1, dueDate: "2027-01-25", plannedAmount: 100_000, voided: false }],
      payments: [{ scheduleId: 22, transactionId: 1, amount: 100_000, date: "2027-01-05" }],
    };
    const next = cycleFor("2027-01-25", 25);
    expect(installmentImpact(prepaid, next, "2027-01-25")).toEqual({ actual: 0, reserve: 0, total: 0 });
  });

  it("keeps a closed cycle's reserve when the payment comes after it", () => {
    const lateState: InstallmentsState = {
      rows: [{ id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false }],
      payments: [{ scheduleId: 21, transactionId: 1, amount: 150_000, date: "2027-01-26" }],
    };
    expect(installmentImpact(lateState, cycle, "2027-01-26").reserve).toBe(150_000);
    const next = cycleFor("2027-01-26", 25);
    expect(installmentImpact(lateState, next, "2027-01-26")).toEqual({ actual: 150_000, reserve: 0, total: 150_000 });
  });

  it("carries an overdue balance into the new cycle", () => {
    const next = cycleFor("2027-01-25", 25);
    expect(installmentImpact(state([]), next, "2027-01-25").reserve).toBe(250_000);
  });
});

describe("a cancelled plan", () => {
  const cycle = cycleFor("2027-01-10", 25); // 2026-12-25 .. 2027-01-24
  const closed = cycleFor("2026-12-10", 25); // 2026-11-25 .. 2026-12-24

  /** A plan with one row due in the closed cycle and one due in the current one. */
  const state = (cancellations?: InstallmentsState["cancellations"]): InstallmentsState => ({
    rows: [
      { id: 21, planId: 1, dueDate: "2026-12-24", plannedAmount: 150_000, voided: false },
      { id: 22, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false },
    ],
    payments: [],
    ...(cancellations ? { cancellations } : {}),
  });

  it("reserves as usual while the plan is tracked", () => {
    expect(installmentImpact(state(), cycle, "2027-01-10").reserve).toBe(300_000);
  });

  it("releases the current reserve from the day the plan is cancelled", () => {
    const cancelled = state([{ planId: 1, startedAt: "2027-01-10", endedAt: null }]);
    expect(installmentImpact(cancelled, cycle, "2027-01-10").reserve).toBe(0);
  });

  it("keeps what a cycle that closed before the cancellation reserved", () => {
    const cancelled = state([{ planId: 1, startedAt: "2027-01-10", endedAt: null }]);
    expect(installmentImpact(cancelled, closed, "2027-01-10").reserve).toBe(150_000);
  });

  it("does not bring back a reserve for a cycle that closed while the plan was cancelled", () => {
    const restored = state([{ planId: 1, startedAt: "2027-01-10", endedAt: "2027-02-02" }]);
    expect(installmentImpact(restored, cycle, "2027-02-02").reserve).toBe(0);
  });

  it("resumes the current reserve when the plan is restored", () => {
    const restored = state([{ planId: 1, startedAt: "2027-01-10", endedAt: "2027-02-02" }]);
    const next = cycleFor("2027-02-02", 25); // 2027-01-25 .. 2027-02-24
    expect(installmentImpact(restored, next, "2027-02-02").reserve).toBe(300_000);
  });

  it("keeps the cycles of two plans apart when one of them is cancelled", () => {
    const mixed: InstallmentsState = {
      rows: [
        { id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false },
        { id: 31, planId: 2, dueDate: "2027-01-24", plannedAmount: 100_000, voided: false },
      ],
      payments: [],
      cancellations: [{ planId: 1, startedAt: "2027-01-10", endedAt: null }],
    };
    expect(installmentImpact(mixed, cycle, "2027-01-10").reserve).toBe(100_000);
  });
});

describe("a payoff", () => {
  it("covers the exact remainder of every row that is not settled", () => {
    const rows = [
      { id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false },
      { id: 22, planId: 1, dueDate: "2027-02-24", plannedAmount: 150_000, voided: false },
    ];
    const payments = [{ scheduleId: 21, transactionId: 1, amount: 60_000, date: "2027-01-10" }];
    expect(settlementAllocations(rows, payments)).toEqual([
      { scheduleId: 21, amount: 90_000 },
      { scheduleId: 22, amount: 150_000 },
    ]);
  });

  it("counts the spending of a payoff once, not once per row it covers", () => {
    const cycle = cycleFor("2027-01-10", 25);
    const payoff: InstallmentsState = {
      rows: [
        { id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false },
        { id: 22, planId: 1, dueDate: "2027-02-24", plannedAmount: 150_000, voided: false },
      ],
      payments: [
        { scheduleId: 21, transactionId: 7, amount: 150_000, date: "2027-01-10" },
        { scheduleId: 22, transactionId: 7, amount: 150_000, date: "2027-01-10" },
      ],
    };
    const impact = installmentImpact(payoff, cycle, "2027-01-10");
    expect(impact.actual).toBe(300_000);
    expect(impact.reserve).toBe(0);
    expect(impact.total).toBe(300_000);
  });
});

function snap(over: { current: Txn[]; fixedItems?: LedgerSnapshot["fixedItems"]; installments?: InstallmentsState }): LedgerSnapshot {
  const today = "2027-01-10";
  return {
    today,
    salary: 1_000_000,
    current: { cycle: cycleFor(today, 25), txns: over.current },
    past: [],
    categories: CAT,
    fixedItems: over.fixedItems ?? [],
    installments: over.installments,
    goals: [],
  };
}

describe("safe-to-spend with installments", () => {
  const payment = (id: number, amount: number): Txn => ({ ...txn(ELECTRONICS, amount, "2027-01-10"), id });

  it("counts a linked payment once: as the schedule's actual, not as category spending", () => {
    const s = snap({
      current: [txn(SALARY, 1_000_000, "2026-12-25"), payment(1, 60_000)],
      installments: {
        rows: [{ id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false }],
        payments: [{ scheduleId: 21, transactionId: 1, amount: 60_000, date: "2027-01-10" }],
      },
    });
    const r = safeToSpend(s);
    expect(r.variable).toBe(0);
    expect(r.installment).toBe(150_000); // 60,000 actual + 90,000 reserve
    expect(r.available).toBe(850_000);
  });

  it("keeps two same-category plans and an existing Fixed Cost separate", () => {
    const s = snap({
      current: [txn(SALARY, 1_000_000, "2026-12-25"), payment(1, 60_000), payment(2, 40_000)],
      fixedItems: [{ categoryId: RENT, expected: 200_000 }],
      installments: {
        rows: [
          { id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false },
          { id: 22, planId: 2, dueDate: "2027-01-24", plannedAmount: 100_000, voided: false },
        ],
        payments: [
          { scheduleId: 21, transactionId: 1, amount: 60_000, date: "2027-01-10" },
          { scheduleId: 22, transactionId: 2, amount: 40_000, date: "2027-01-10" },
        ],
      },
    });
    const r = safeToSpend(s);
    expect(r.fixed).toBe(200_000);
    expect(r.installment).toBe(250_000); // (60k + 90k) + (40k + 60k)
    expect(r.available).toBe(550_000);
  });

  it("still counts unlinked expenses in the same category", () => {
    const s = snap({
      current: [txn(SALARY, 1_000_000, "2026-12-25"), payment(1, 60_000), txn(ELECTRONICS, 30_000, "2027-01-12")],
      installments: {
        rows: [{ id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false }],
        payments: [{ scheduleId: 21, transactionId: 1, amount: 60_000, date: "2027-01-10" }],
      },
    });
    const r = safeToSpend(s);
    expect(r.variable).toBe(30_000);
    expect(r.installment).toBe(150_000);
    expect(r.available).toBe(820_000);
  });

  it("a fixed item in the linked category still reserves its expected amount", () => {
    const s = snap({
      current: [txn(SALARY, 1_000_000, "2026-12-25"), payment(1, 60_000)],
      fixedItems: [{ categoryId: ELECTRONICS, expected: 50_000 }],
      installments: {
        rows: [{ id: 21, planId: 1, dueDate: "2027-01-24", plannedAmount: 150_000, voided: false }],
        payments: [{ scheduleId: 21, transactionId: 1, amount: 60_000, date: "2027-01-10" }],
      },
    });
    expect(fixedTotal(s)).toBe(50_000);
    expect(safeToSpend(s).installment).toBe(150_000);
  });
});

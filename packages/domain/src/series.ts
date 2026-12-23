import { addDays, daysElapsed } from "./cycle";
import { debtImpact, linkedDebtTxnIds } from "./debts";
import { fixedTotal, safeToSpend } from "./formulas";
import { installmentImpact, linkedInstallmentTxnIds } from "./installments";
import type { CycleData, LedgerSnapshot } from "./snapshot";
import type { Piasters, Txn } from "./types";

/** Cumulative totals through `day` (1-based) of the current cycle. */
export type DayPoint = { date: string; day: number; income: Piasters; spendTotal: Piasters; spendVariable: Piasters };
/** `points` run from day 1 to today only. */
export type DailySeries = { lengthDays: number; points: DayPoint[]; projectedRunOutDay: number | null };
export type CyclePoint = {
  start: string;
  end: string;
  income: Piasters;
  fixed: Piasters;
  variable: Piasters;
  installment: Piasters;
  /** The debt repayments made in this cycle plus the dues reserved in it. */
  debt: Piasters;
  net: Piasters;
  current: boolean;
};

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/**
 * Day of the current cycle on which the variable money runs out at the current pace
 * (days elapsed + floor(left / (variable spent / days elapsed))), or null when nothing was spent
 * yet, the cycle has not started, or the run-out day is on or after the cycle's last day.
 * Shared with the BurnRate detector so the dashboard and the finding always agree.
 */
export function runOutDay(s: LedgerSnapshot): number | null {
  const spent = safeToSpend(s);
  const elapsed = daysElapsed(s.today, s.current.cycle);
  if (spent.variable <= 0 || elapsed <= 0) return null;
  // What is left is what Safe-to-Spend says: the debt repayments are part of it, so they shorten
  // the runway the same way they shorten the cycle's money.
  const remaining = spent.available;
  const moreDays = remaining > 0 ? Math.floor((remaining * elapsed) / spent.variable) : 0;
  const day = elapsed + moreDays;
  return day >= s.current.cycle.lengthDays ? null : day;
}

export function dailySeries(s: LedgerSnapshot): DailySeries {
  const { cycle, txns } = s.current;
  const elapsed = daysElapsed(s.today, cycle);
  const points: DayPoint[] = [];
  for (let day = 1; day <= elapsed; day++) {
    const date = addDays(cycle.start, day - 1);
    const upTo = txns.filter((t) => t.date <= date);
    points.push({
      date,
      day,
      income: sum(upTo.filter((t) => t.type === "income").map((t) => t.amount)),
      spendTotal: sum(upTo.filter((t) => t.type === "expense").map((t) => t.amount)),
      spendVariable: sum(upTo.filter(isVariableExpense).map((t) => t.amount)),
    });
  }
  return { lengthDays: cycle.lengthDays, points, projectedRunOutDay: runOutDay(s) };
}

const isVariableExpense = (t: Txn): boolean => t.type === "expense" && t.nature === "variable";

function pointOf(s: LedgerSnapshot, d: CycleData, current: boolean): CyclePoint {
  const income = sum(d.txns.filter((t) => t.type === "income").map((t) => t.amount));
  const fixed = fixedTotal(s, d.txns, d.cycle);
  const linked = linkedInstallmentTxnIds(s.installments);
  // A debt repayment is budgeted by the debt, not by its category: it is left out of the fixed
  // envelope and out of the variable sum, and it is counted once, through the debt.
  const debtLinked = linkedDebtTxnIds(s.debts);
  const variable = sum(
    d.txns.filter((t) => isVariableExpense(t) && !linked.has(t.id) && !debtLinked.has(t.id)).map((t) => t.amount),
  );
  const installment = installmentImpact(s.installments, d.cycle, s.today).total;
  const debt = debtImpact(s.debts, d.cycle, s.today).total;
  return {
    start: d.cycle.start,
    end: d.cycle.end,
    income,
    fixed,
    variable,
    installment,
    debt,
    net: income - fixed - variable - installment - debt,
    current,
  };
}

/** Completed cycles (at most 6, oldest first), then the current one. */
export function cycleHistory(s: LedgerSnapshot): CyclePoint[] {
  return [...s.past].reverse().map((d) => pointOf(s, d, false)).concat(pointOf(s, s.current, true));
}

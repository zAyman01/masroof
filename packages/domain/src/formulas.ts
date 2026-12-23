import { daysRemaining, monthsBetween } from "./cycle";
import { debtImpact, linkedDebtTxnIds } from "./debts";
import { installmentImpact, linkedInstallmentTxnIds } from "./installments";
import { divRoundHalfUp } from "./money";
import type { CycleData, LedgerSnapshot } from "./snapshot";
import type { Cycle, Piasters, Txn } from "./types";

/** Completed cycles used for the goal-plan surplus and spend means. */
const SURPLUS_CYCLES = 3;
/** Categories a goal plan suggests cutting from. */
const CUT_CATEGORIES = 2;

export type SafeToSpend = {
  income: Piasters;
  fixed: Piasters;
  goal: Piasters;
  variable: Piasters;
  /** Installment actual payments plus unpaid dues in this cycle. */
  installment: Piasters;
  /** The debt repayments made in this cycle. A flexible debt reserves nothing. */
  debt: Piasters;
  /** The money held back for the debt's dues that are due by this cycle's end. */
  debtReserved: Piasters;
  available: Piasters;
  daysRemaining: number;
  safePerDay: Piasters;
  reason: "ok" | "overspent";
  evidenceIds: number[];
};

export type AffordCheck = {
  availableAfter: Piasters;
  newSafePerDay: Piasters;
  shortfall: Piasters;
  goalDelayCycles: number | null;
  options: ["pay_now", "wait_next_cycle"];
};

export type GoalPlan = {
  required: Piasters;
  meanSurplus: Piasters | null;
  feasible: boolean | "unknown";
  extendToMonths: number | null;
  freeNeeded: Piasters | null;
  cutFrom: { categoryId: number; amount: Piasters }[];
};

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** ceil(a / b) for a >= 0, b > 0. */
function ceilDiv(a: number, b: number): number {
  return a <= 0 ? 0 : Math.floor((a - 1) / b) + 1;
}

/** Integer mean of `total / n`, rounded half up (true half up for negatives: -2.5 -> -2). */
function meanHalfUp(total: Piasters, n: number): Piasters {
  if (total >= 0) return divRoundHalfUp(total, n);
  const abs = -total;
  const q = Math.floor(abs / n);
  const r = abs - q * n;
  return -(r * 2 > n ? q + 1 : q);
}

/** available / days, rounded half up; 0 when nothing is available or no days remain. */
function perDay(available: Piasters, days: number): Piasters {
  return days > 0 ? divRoundHalfUp(Math.max(0, available), days) : 0;
}

/**
 * fixed = Σ over every category c that has a fixed item or a fixed-nature expense this
 * cycle of max(expected_c, paid_c).
 *  - expected_c = Σ fixed_items.expected for c, whatever c's nature is: a commitment is
 *    fixed because it is a fixed item, not because its category was seeded fixed.
 *  - paid_c     = Σ expense txns of c, of any effective nature, when c has a fixed item:
 *    the reserve already covers them. Without a fixed item it is only the fixed-nature
 *    expenses. A txn's `nature` already applies nature_override.
 * Income txns never count (the salary category has nature 'fixed' but is income).
 * `safeToSpend` leaves the payments in reserved categories out of its variable sum, so
 * money is never counted twice.
 * `txns` defaults to the current cycle; pass a completed cycle's txns to get that cycle's fixed total.
 * `cycle` defaults to the current cycle too: it says which costs still reserve there.
 */
export function fixedTotal(s: LedgerSnapshot, txns: Txn[] = s.current.txns, cycle: Cycle = s.current.cycle): Piasters {
  const expected = new Map<number, Piasters>();
  for (const f of s.fixedItems) {
    if (!costReservesInCycle(f, cycle)) continue;
    expected.set(f.categoryId, (expected.get(f.categoryId) ?? 0) + f.expected);
  }
  // A linked installment payment is budgeted by the schedule, not by its category: counting it
  // here as well would reserve the same money twice (ADR 0023).
  const linked = linkedInstallmentTxnIds(s.installments);
  // A debt repayment is budgeted by the debt, not by its category: the money it takes is the
  // money that was owed, whatever category it was paid from.
  const debtLinked = linkedDebtTxnIds(s.debts);
  const actual = new Map<number, Piasters>();
  const paid = new Map<number, Piasters>();
  for (const t of txns) {
    if (t.type !== "expense" || linked.has(t.id) || debtLinked.has(t.id)) continue;
    if (t.nature === "fixed") actual.set(t.categoryId, (actual.get(t.categoryId) ?? 0) + t.amount);
    if (expected.has(t.categoryId)) paid.set(t.categoryId, (paid.get(t.categoryId) ?? 0) + t.amount);
  }
  let total = 0;
  for (const id of new Set([...expected.keys(), ...actual.keys()])) {
    const exp = expected.get(id) ?? 0;
    total += expected.has(id) ? Math.max(exp, paid.get(id) ?? 0) : (actual.get(id) ?? 0);
  }
  return total;
}

/**
 * Whether a fixed cost still reserves money in a Pay Cycle.
 *
 * A cost that was moved into an installment plan stops reserving from the cycle the move
 * happened in: the cycles that closed before it keep the reserve they had, and the current cycle
 * and the ones after it do not reserve it any more.
 */
export function costReservesInCycle(cost: LedgerSnapshot["fixedItems"][number], cycle: Cycle): boolean {
  return cost.retiredFrom == null || cycle.start < cost.retiredFrom;
}

/** SPEC §8 safe to spend for the current cycle. */
export function safeToSpend(s: LedgerSnapshot): SafeToSpend {
  const txns = s.current.txns;
  const income = sum(txns.filter((t) => t.type === "income").map((t) => t.amount));
  const fixed = fixedTotal(s);
  const goal = sum(s.goals.map((g) => g.monthlyContribution));
  // A fixed item's reserve already covers its category's payments (fixedTotal takes the
  // larger of expected and paid), so those expenses must not be subtracted again here.
  const reserved = new Set(
    s.fixedItems.filter((f) => costReservesInCycle(f, s.current.cycle)).map((f) => f.categoryId),
  );
  const linked = linkedInstallmentTxnIds(s.installments);
  const debtLinked = linkedDebtTxnIds(s.debts);
  const variable = sum(
    txns
      .filter(
        (t) =>
          t.type === "expense" &&
          t.nature === "variable" &&
          !reserved.has(t.categoryId) &&
          !linked.has(t.id) &&
          !debtLinked.has(t.id),
      )
      .map((t) => t.amount),
  );
  const installment = installmentImpact(s.installments, s.current.cycle, s.today).total;
  // A flexible debt reserves nothing; a scheduled debt reserves the dues that are due by the
  // cycle's end, and the repayments that actually happened count once.
  const debtImpactForCycle = debtImpact(s.debts, s.current.cycle, s.today);
  const debt = debtImpactForCycle.actual;
  const debtReserved = debtImpactForCycle.reserve;
  const available = income - fixed - goal - variable - installment - debt - debtReserved;
  const days = daysRemaining(s.today, s.current.cycle);
  return {
    income,
    fixed,
    goal,
    variable,
    installment,
    debt,
    debtReserved,
    available,
    daysRemaining: days,
    safePerDay: perDay(available, days),
    reason: available < 0 ? "overspent" : "ok",
    // Every current-cycle txn feeds income, fixed actuals or variable.
    evidenceIds: txns.map((t) => t.id),
  };
}

/** SPEC §8 afford check. Presents options, never a verdict. */
export function affordCheck(s: LedgerSnapshot, price: Piasters): AffordCheck {
  const base = safeToSpend(s);
  const availableAfter = base.available - price;
  const shortfall = Math.max(0, -availableAfter);
  return {
    availableAfter,
    newSafePerDay: perDay(availableAfter, base.daysRemaining),
    shortfall,
    goalDelayCycles: base.goal > 0 ? ceilDiv(shortfall, base.goal) : null,
    options: ["pay_now", "wait_next_cycle"],
  };
}

const surplus = (c: CycleData): Piasters =>
  sum(c.txns.filter((t) => t.type === "income").map((t) => t.amount)) -
  sum(c.txns.filter((t) => t.type === "expense").map((t) => t.amount));

/** Non-essential variable expenses per category: the mean per cycle over the given cycles, rounded half up. */
function discretionarySpend(cycles: CycleData[]): Map<number, Piasters> {
  const out = new Map<number, Piasters>();
  const all: Txn[] = cycles.flatMap((c) => c.txns);
  for (const t of all) {
    if (t.type === "expense" && t.nature === "variable" && !t.essential) {
      out.set(t.categoryId, (out.get(t.categoryId) ?? 0) + t.amount);
    }
  }
  for (const [id, total] of out) out.set(id, divRoundHalfUp(total, cycles.length));
  return out;
}

/**
 * Split `total` across the top CUT_CATEGORIES discretionary categories in proportion to their
 * mean monthly spend. Floors each share and gives the remainder to the largest, then caps each part at
 * that category's mean monthly spend (a cut can never exceed what the category costs). The cap is not
 * redistributed, so the parts can sum to less than `total`. Ties on spend go to the lower category id.
 */
function splitCuts(total: Piasters, spend: Map<number, Piasters>): GoalPlan["cutFrom"] {
  const top = [...spend.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, CUT_CATEGORIES);
  const spendSum = sum(top.map(([, v]) => v));
  if (total <= 0 || spendSum <= 0) return [];
  const parts = top.map(([categoryId, v]) => ({ categoryId, amount: Math.floor((total * v) / spendSum) }));
  parts[0].amount += total - sum(parts.map((p) => p.amount));
  const mean = new Map(top);
  return parts
    .map((p) => ({ categoryId: p.categoryId, amount: Math.min(p.amount, mean.get(p.categoryId) ?? 0) }))
    .filter((p) => p.amount > 0);
}

/**
 * SPEC §8 goal plan. months_left = whole months from `s.today` to `deadline` (min 1).
 * Surplus and spend means use up to the SURPLUS_CYCLES most recent completed cycles; with
 * none, feasibility is 'unknown'.
 */
export function goalPlan(s: LedgerSnapshot, target: Piasters, saved: Piasters, deadline: string): GoalPlan {
  const months = monthsBetween(s.today, deadline);
  const gap = Math.max(0, target - saved);
  const required = ceilDiv(gap, months);
  const cycles = s.past.slice(0, SURPLUS_CYCLES);
  const meanOrNull = cycles.length === 0 ? null : meanHalfUp(sum(cycles.map(surplus)), cycles.length);
  if (required === 0) {
    return { required, meanSurplus: meanOrNull, feasible: true, extendToMonths: null, freeNeeded: null, cutFrom: [] };
  }
  if (meanOrNull === null) {
    return { required, meanSurplus: null, feasible: "unknown", extendToMonths: null, freeNeeded: null, cutFrom: [] };
  }
  const meanSurplus = meanOrNull;
  if (required <= meanSurplus) {
    return { required, meanSurplus, feasible: true, extendToMonths: null, freeNeeded: null, cutFrom: [] };
  }
  const freeNeeded = required - meanSurplus;
  return {
    required,
    meanSurplus,
    feasible: false,
    extendToMonths: meanSurplus > 0 ? ceilDiv(gap, meanSurplus) : null,
    freeNeeded,
    cutFrom: splitCuts(freeNeeded, discretionarySpend(cycles)),
  };
}

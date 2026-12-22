import type { Cycle, Piasters } from "./types";

/**
 * Installments: a finite schedule of dated rows, and the Ledger payments linked to them.
 *
 * The row is the plan's own record (a due date and a planned amount); its paid amount and status
 * are derived from linked payments, never stored. The schedule is a forward projection: it starts
 * at the next due date, which may already be overdue.
 */

export type InstallmentFrequency = "monthly";

/** One row of a plan's schedule. Voided rows keep their record but stop counting. */
export type ScheduledInstallmentState = {
  id: number;
  planId: number;
  dueDate: string;
  plannedAmount: Piasters;
  voided: boolean;
};

/** One linked Ledger payment: an expense (by id) applied to one row. */
export type InstallmentPaymentState = {
  scheduleId: number;
  transactionId: number;
  amount: Piasters;
  /** The expense's date: it decides the Pay Cycle the actual payment counts in. */
  date: string;
};

export type InstallmentsState = {
  rows: ScheduledInstallmentState[];
  payments: InstallmentPaymentState[];
};

export const EMPTY_INSTALLMENTS: InstallmentsState = { rows: [], payments: [] };

export type InstallmentRowStatus = "unpaid" | "partially_paid" | "settled";

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

type Ymd = { y: number; m: number; d: number };

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function parseDate(date: string): Ymd {
  const match = DATE_RE.exec(date);
  if (!match) throw new Error(`Invalid date: ${date}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw new Error(`Invalid date: ${date}`);
  return { y, m, d };
}

function formatDate(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * `date` moved by whole months, clamped to the target month's length. `anchorDay` is the day the
 * schedule was written on (defaults to `date`'s own): a plan due on the 31st falls on the 28th in
 * February and returns to the 31st in March.
 */
export function addMonthsClamped(date: string, months: number, anchorDay?: number): string {
  const { y, m, d } = parseDate(date);
  const anchor = anchorDay ?? d;
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  return formatDate(ty, tm, Math.min(anchor, daysInMonth(ty, tm)));
}

/**
 * The dated rows of a monthly plan: `count` dates from `nextDueDate`, one per month, keeping the
 * anchor day across short months. The first date is the next due date exactly.
 */
export function generateInstallmentSchedule(nextDueDate: string, count: number, anchorDay?: number): string[] {
  if (!Number.isInteger(count) || count < 1) throw new Error("count must be a positive integer");
  const anchor = anchorDay ?? parseDate(nextDueDate).d;
  return Array.from({ length: count }, (_, index) => addMonthsClamped(nextDueDate, index, anchor));
}

/** One dated row of a schedule the user is entering or editing. */
export type ScheduleEntry = { dueDate: string; plannedAmount: Piasters };

/**
 * The equal rows a plan starts from: one per remaining payment, from the next due date, each for
 * the regular amount. Short months clamp and later recover the anchor day.
 */
export function equalSchedule(
  nextDueDate: string,
  count: number,
  monthlyAmount: Piasters,
  anchorDay?: number,
): ScheduleEntry[] {
  return generateInstallmentSchedule(nextDueDate, count, anchorDay).map((dueDate) => ({
    dueDate,
    plannedAmount: monthlyAmount,
  }));
}

/**
 * A change to one payment, or to every payment from that one to the end.
 */
export type ScheduleChange = {
  /** Zero-based index of the first payment the change touches. */
  index: number;
  /** "one" touches only that payment; "from" touches it and every payment after it. */
  scope: "one" | "from";
  /** The new amount of the touched payments. */
  plannedAmount: Piasters;
};

/**
 * The rows with one change applied. Later changes win because each is applied to the rows the
 * previous one left, so the last change to a payment is the one that shows.
 */
export function applyScheduleChange(rows: ScheduleEntry[], change: ScheduleChange): ScheduleEntry[] {
  if (!Number.isInteger(change.index) || change.index < 0 || change.index >= rows.length) return rows.map((row) => ({ ...row }));
  const last = change.scope === "from" ? rows.length - 1 : change.index;
  return rows.map((row, index) =>
    index >= change.index && index <= last ? { ...row, plannedAmount: change.plannedAmount } : { ...row },
  );
}

/** The sum of a schedule: what these payments add up to. */
export function scheduleTotal(rows: ScheduleEntry[]): Piasters {
  return rows.reduce((sum, row) => sum + row.plannedAmount, 0);
}

/** Paid amount per row id, from every linked payment. */
export function paidByRow(payments: InstallmentPaymentState[]): Map<number, Piasters> {
  const paid = new Map<number, Piasters>();
  for (const payment of payments) paid.set(payment.scheduleId, (paid.get(payment.scheduleId) ?? 0) + payment.amount);
  return paid;
}

export function installmentRowStatus(plannedAmount: Piasters, paidAmount: Piasters): InstallmentRowStatus {
  if (paidAmount >= plannedAmount) return "settled";
  return paidAmount > 0 ? "partially_paid" : "unpaid";
}

/** The unpaid portion of one row, never negative. */
export function unpaidPortion(plannedAmount: Piasters, paidAmount: Piasters): Piasters {
  return Math.max(0, plannedAmount - paidAmount);
}

/**
 * What a plan still owes: the unpaid portions of its non-voided rows, and how many of those rows
 * are not fully settled.
 */
export function installmentRemaining(
  rows: ScheduledInstallmentState[],
  payments: InstallmentPaymentState[],
): { amount: Piasters; count: number } {
  const paid = paidByRow(payments);
  let amount = 0;
  let count = 0;
  for (const row of rows) {
    if (row.voided) continue;
    const left = unpaidPortion(row.plannedAmount, paid.get(row.id) ?? 0);
    amount += left;
    if (left > 0) count += 1;
  }
  return { amount, count };
}

/** Rows that still count toward the plan (not voided), in schedule order. */
export function liveRows(rows: ScheduledInstallmentState[]): ScheduledInstallmentState[] {
  return rows.filter((row) => !row.voided).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
}

/** The next row to pay: the first non-voided row that is not fully settled, or null. */
export function nextUnpaidRow(
  rows: ScheduledInstallmentState[],
  payments: InstallmentPaymentState[],
): ScheduledInstallmentState | null {
  const paid = paidByRow(payments);
  return liveRows(rows).find((row) => (paid.get(row.id) ?? 0) < row.plannedAmount) ?? null;
}

/** The last non-voided row's due date (the finish line), or null for a plan with no live rows. */
export function finishLine(rows: ScheduledInstallmentState[]): string | null {
  const live = liveRows(rows);
  return live.length === 0 ? null : live[live.length - 1]!.dueDate;
}

/** Transaction ids of every linked payment, for keeping them out of ordinary deductions. */
export function linkedInstallmentTxnIds(installments: InstallmentsState | undefined): Set<number> {
  return new Set((installments?.payments ?? []).map((payment) => payment.transactionId));
}

/**
 * The installments' share of one Pay Cycle, following the budget decisions:
 *
 * - `actual`: linked payments dated inside the cycle.
 * - `reserve`: the unpaid portion of every non-voided row due on or before the cycle's last day
 *   (overdue rows included). Measured as of the cycle's end for a closed cycle, and as of today
 *   for the current one, so a payment dated after a closed cycle never rewrites its reserve.
 *
 * A payment against a reserve replaces that much reserve with actual spending, so the total stays
 * flat. A row settled before its due cycle reserves nothing there; the final payment stays in the
 * cycle it was made.
 */
export function installmentImpact(
  installments: InstallmentsState | undefined,
  cycle: Cycle,
  today: string,
): { actual: Piasters; reserve: Piasters; total: Piasters } {
  const rows = installments?.rows ?? [];
  const payments = installments?.payments ?? [];
  const cutoff = today >= cycle.start && today <= cycle.end ? today : cycle.end;

  // One pass over the payments: in-cycle actuals, and what each row had paid by the cutoff.
  let actual = 0;
  const paidByCutoff = new Map<number, Piasters>();
  for (const payment of payments) {
    if (payment.date >= cycle.start && payment.date <= cycle.end) actual += payment.amount;
    if (payment.date <= cutoff) {
      paidByCutoff.set(payment.scheduleId, (paidByCutoff.get(payment.scheduleId) ?? 0) + payment.amount);
    }
  }

  let reserve = 0;
  for (const row of rows) {
    if (row.voided || row.dueDate > cycle.end) continue;
    reserve += unpaidPortion(row.plannedAmount, paidByCutoff.get(row.id) ?? 0);
  }

  return { actual, reserve, total: actual + reserve };
}

/** Days between two `YYYY-MM-DD` dates (b - a). */
export function daysBetween(a: string, b: string): number {
  const from = parseDate(a);
  const to = parseDate(b);
  return (Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / MS_PER_DAY;
}

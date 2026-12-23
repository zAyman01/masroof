import type { Cycle, Piasters } from "./types";

/**
 * Personal debts: money owed to a person.
 *
 * A debt keeps the original amount, the repayments that actually happened and what is left. It
 * moves between two shapes of the same record:
 *
 * - **Flexible**: no agreed dates. There is no due date, no count and no reserve, and a promise
 *   or a note is never a payment.
 * - **Scheduled**: the same debt with dated dues for exactly what is left. The dues reserve the
 *   money that is due, a payment replaces the reserve it settles, and a date the lender waives
 *   stops reserving without touching the debt or its payment history.
 *
 * The repayment itself is a Ledger expense. It is counted once, through the debt, and leaves the
 * ordinary deductions: the money a repayment takes is the money that was owed.
 */

/** One debt: the amount it was owed for, and nothing else. */
export type DebtState = {
  id: number;
  originalAmount: Piasters;
};

/**
 * One repayment of a debt: a Ledger expense that reduces what the debt owes.
 *
 * The link id is the repayment's own id, and it is the order the operations really happened in.
 * The expense id is not: an expense can be recorded long after the repayment it pays, and its id
 * says nothing about when the debt was reduced.
 */
export type DebtRepaymentState = {
  debtId: number;
  /** The repayment link's id: the real order of the repayments, oldest first. */
  linkId: number;
  transactionId: number;
  amount: Piasters;
  /** The expense's date: it decides the Pay Cycle the repayment counts in. */
  date: string;
};

/**
 * One dated due of a scheduled debt.
 *
 * A waived due keeps its record: it stops reserving from the day it was waived, and the money it
 * covered goes back to flexible repayment.
 */
export type DebtScheduleRowState = {
  id: number;
  debtId: number;
  /** The due's place in its agreement. */
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  /** The day the lender waived this date; null while the due still stands. */
  waivedOn: string | null;
  /**
   * The last repayment link id recorded when the lender waived this date.
   *
   * A repayment at or below it was made before the waiver, so it keeps the due it paid; a later
   * one was made after it, so it goes to the next date that stands. Null while the due stands.
   */
  waivedAtLinkId: number | null;
};

/**
 * One agreement about a debt's repayment: the dated dues and the day it was made.
 *
 * A debt may carry more than one agreement: when every date of an agreement is paid or waived the
 * debt is flexible again, and a new agreement may be made for what is left. The earlier
 * agreements stay as the dated history of the debt, each with its own period: only the payments
 * made while it stood pay its dues.
 */
export type DebtScheduleState = {
  debtId: number;
  /** The day the agreement was made: the cycles that closed before it reserved nothing. */
  activatedOn: string;
  /**
   * The last repayment link id recorded when the agreement was made.
   *
   * The dues cover what was left *after* those repayments, so they never pay them again: the
   * same-day repayment that came first is not counted twice.
   */
  baselineLinkId: number;
  rows: DebtScheduleRowState[];
};

/** The user's debts and the repayments that reduce them. */
export type DebtsState = {
  debts: DebtState[];
  repayments: DebtRepaymentState[];
  /** The agreements of the debts, oldest first; absent means every debt is still flexible. */
  schedules?: DebtScheduleState[];
};

export const EMPTY_DEBTS: DebtsState = { debts: [], repayments: [] };

/** What the repayments of one debt paid in all. */
export function debtPaid(repayments: DebtRepaymentState[]): Piasters {
  return repayments.reduce((sum, repayment) => sum + repayment.amount, 0);
}

/** What a debt still owes: the original amount minus the repayments that count. Never negative. */
export function debtRemaining(originalAmount: Piasters, repayments: DebtRepaymentState[]): Piasters {
  return Math.max(0, originalAmount - debtPaid(repayments));
}

/**
 * What a debt still owed on a given day: the original amount minus the repayments made by then.
 *
 * A cycle measures the debt as of its own end, so a payment dated later never rewrites what an
 * earlier cycle reserved.
 */
export function debtRemainingAt(
  debt: DebtState,
  repayments: DebtRepaymentState[],
  cutoff: string,
): Piasters {
  let paid = 0;
  for (const repayment of repayments) {
    if (repayment.debtId === debt.id && repayment.date <= cutoff) paid += repayment.amount;
  }
  return Math.max(0, debt.originalAmount - paid);
}

/**
 * Whether a repayment of `amount` still fits what the debt owes.
 *
 * A debt is never overpaid: the amount has to be positive and the repayments may never add up to
 * more than the original amount.
 */
export function debtRepaymentFits(
  originalAmount: Piasters,
  repayments: DebtRepaymentState[],
  amount: Piasters,
): boolean {
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  return debtPaid(repayments) + amount <= originalAmount;
}

/** The transaction ids of every repayment, for keeping them out of the ordinary deductions. */
export function linkedDebtTxnIds(debts: DebtsState | undefined): Set<number> {
  return new Set((debts?.repayments ?? []).map((repayment) => repayment.transactionId));
}

/** The agreements of one debt, oldest first; two agreements on one day stay in the order they came. */
export function debtSchedulesOf(
  schedules: DebtScheduleState[] | undefined,
  debtId: number,
): DebtScheduleState[] {
  return (schedules ?? [])
    .filter((schedule) => schedule.debtId === debtId)
    .sort((a, b) => a.activatedOn.localeCompare(b.activatedOn));
}

/**
 * The agreement that stood on a day: the latest one made on or before it.
 *
 * A cycle measures the debt as of its own end, so an agreement made later never rewrites what it
 * reserved, and a re-agreement keeps the old period for the cycles that already closed.
 */
export function debtScheduleAsOf(
  schedules: DebtScheduleState[] | undefined,
  debtId: number,
  cutoff: string,
): DebtScheduleState | null {
  const own = debtSchedulesOf(schedules, debtId).filter(
    (schedule) => schedule.activatedOn <= cutoff,
  );
  return own[own.length - 1] ?? null;
}

/** The dues in the order the money walks them: by due date, then by their place in the agreement. */
function sortDues(rows: DebtScheduleRowState[]): DebtScheduleRowState[] {
  return [...rows].sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence || a.id - b.id,
  );
}

/** What one due was paid and what it still owes. */
export type DebtDueProgress = { id: number; paid: Piasters; unpaid: Piasters };

/**
 * The repayments that may pay one agreement's dues, and the day it is measured as of.
 *
 * The link ids are the real order of the operations: they tell a repayment made before the
 * agreement or a waiver from one made after, even on the same day.
 */
export type DebtProgressWindow = {
  /** Repayments at or below this link id were recorded before the agreement. */
  afterLinkId: number;
  /** Repayments above this link id belong to the next agreement; null for the one that stands. */
  beforeLinkId: number | null;
  /** Measured as of this day: a repayment dated later never reaches it. */
  until: string;
};

/**
 * What the repayments paid of each due of one agreement, as of a day.
 *
 * The payments walk the dues from the oldest, first due first, in the order they were recorded. A
 * payment only reaches a due that was still standing when it was made: a date the lender waived
 * by a repayment already recorded no longer takes the money, so the payment goes to the next
 * date that stands. A payment recorded before the waiver keeps the due it paid, a partial one
 * included.
 *
 * The money that is left over belongs to no due: it is the flexible part of the debt.
 */
export function debtDueProgress(
  rows: DebtScheduleRowState[],
  repayments: DebtRepaymentState[],
  window: DebtProgressWindow,
): DebtDueProgress[] {
  const debtId = rows[0]?.debtId;
  const paid = new Map<number, Piasters>();
  const dues = sortDues(rows);
  const payments = repayments
    .filter(
      (repayment) =>
        repayment.debtId === debtId &&
        repayment.linkId > window.afterLinkId &&
        (window.beforeLinkId === null || repayment.linkId <= window.beforeLinkId) &&
        repayment.date <= window.until,
    )
    // The link id is the order the repayments were recorded in, not their date or their expense.
    .sort((a, b) => a.linkId - b.linkId);
  for (const payment of payments) {
    let left = payment.amount;
    for (const row of dues) {
      if (left <= 0) break;
      if (row.waivedOn !== null && payment.linkId > (row.waivedAtLinkId ?? 0)) continue;
      const room = row.plannedAmount - (paid.get(row.id) ?? 0);
      if (room <= 0) continue;
      const taken = Math.min(room, left);
      paid.set(row.id, (paid.get(row.id) ?? 0) + taken);
      left -= taken;
    }
  }
  return rows.map((row) => {
    const amount = paid.get(row.id) ?? 0;
    return { id: row.id, paid: amount, unpaid: Math.max(0, row.plannedAmount - amount) };
  });
}

/**
 * What each due of a debt was paid, agreement by agreement, as of a day.
 *
 * Every agreement has its own period: it starts on the day it was made and ends when the next one
 * is made. Only the repayments recorded inside it pay its dues, so a repayment made before an
 * agreement never pays it, and a repayment made while the debt was flexible stays with the
 * agreement it followed instead of being counted again.
 */
export function debtProgressById(
  schedules: DebtScheduleState[] | undefined,
  debtId: number,
  repayments: DebtRepaymentState[],
  cutoff: string,
): Map<number, DebtDueProgress> {
  const progress = new Map<number, DebtDueProgress>();
  const own = debtSchedulesOf(schedules, debtId).filter(
    (schedule) => schedule.activatedOn <= cutoff,
  );
  own.forEach((schedule, index) => {
    const next = own[index + 1] ?? null;
    for (const entry of debtDueProgress(schedule.rows, repayments, {
      afterLinkId: schedule.baselineLinkId,
      beforeLinkId: next ? next.baselineLinkId : null,
      until: cutoff,
    })) {
      progress.set(entry.id, entry);
    }
  });
  return progress;
}

/**
 * The dues of the agreement that stood on a day that still stand, in date order.
 *
 * A due the lender waived stops standing from the day it was waived, so a cycle that closed
 * before the waiver keeps the reserve it had. Only the agreement that stood on that day is
 * measured: an earlier one is history, and a later one had not been made yet.
 */
export function debtStandingRows(
  schedules: DebtScheduleState[] | undefined,
  debtId: number,
  cutoff: string,
): DebtScheduleRowState[] {
  const schedule = debtScheduleAsOf(schedules, debtId, cutoff);
  if (!schedule) return [];
  return sortDues(
    schedule.rows.filter((row) => row.waivedOn === null || row.waivedOn > cutoff),
  );
}

/**
 * What the agreed dues of one debt still owe in total: what the schedule covers.
 *
 * It is never more than what the debt still owes: the rest is flexible repayment, with no date
 * and no reserve.
 */
export function debtScheduledUnpaid(
  schedules: DebtScheduleState[] | undefined,
  debt: DebtState,
  repayments: DebtRepaymentState[],
  cutoff: string,
): Piasters {
  const progress = debtProgressById(schedules, debt.id, repayments, cutoff);
  let unpaid = 0;
  for (const row of debtStandingRows(schedules, debt.id, cutoff)) {
    unpaid += progress.get(row.id)?.unpaid ?? 0;
  }
  return Math.min(unpaid, debtRemainingAt(debt, repayments, cutoff));
}

/**
 * The schedule's share of one Pay Cycle: the dues that are due by the cycle's end and still owe
 * money, overdue dues included.
 *
 * A cycle measures the schedule as of its own end, and the open cycle as of today, so a cycle
 * that closed before the agreement keeps the reserve it had - which was nothing - and a waiver
 * never rewrites a cycle that already closed.
 */
export function debtScheduleReserve(
  schedules: DebtScheduleState[] | undefined,
  debt: DebtState,
  repayments: DebtRepaymentState[],
  cycle: Cycle,
  today: string,
): Piasters {
  // The open cycle measures the schedule as of today; a cycle that closed measures it as of its
  // own end, so a later agreement or waiver never rewrites what it reserved.
  const cutoff = today >= cycle.start && today <= cycle.end ? today : cycle.end;
  const progress = debtProgressById(schedules, debt.id, repayments, cutoff);
  let reserve = 0;
  for (const row of debtStandingRows(schedules, debt.id, cutoff)) {
    if (row.dueDate > cycle.end) break;
    reserve += progress.get(row.id)?.unpaid ?? 0;
  }
  // The reserve never holds more than the debt still owes.
  return Math.min(reserve, debtRemainingAt(debt, repayments, cutoff));
}

/**
 * The next due of a scheduled debt: the oldest one that still owes money.
 *
 * A missed due stays overdue: it is still the next one until it is paid or waived.
 */
export function debtNextDue(
  schedules: DebtScheduleState[] | undefined,
  debtId: number,
  repayments: DebtRepaymentState[],
  cutoff: string,
): { dueDate: string; amount: Piasters } | null {
  const progress = debtProgressById(schedules, debtId, repayments, cutoff);
  for (const row of debtStandingRows(schedules, debtId, cutoff)) {
    const unpaid = progress.get(row.id)?.unpaid ?? 0;
    if (unpaid > 0) return { dueDate: row.dueDate, amount: unpaid };
  }
  return null;
}

/**
 * The debts' share of one Pay Cycle.
 *
 * A flexible debt reserves nothing: there is no due date to reserve against, so an informal
 * promise never holds spending room back. A scheduled debt reserves the dues that are due by the
 * cycle's end and still owe money, overdue dues included. The repayments that actually happened
 * count once, in the cycle they were made in, and they replace the reserve they settle.
 */
export function debtImpact(
  debts: DebtsState | undefined,
  cycle: Cycle,
  today: string,
): { actual: Piasters; reserve: Piasters; total: Piasters } {
  const repayments = debts?.repayments ?? [];
  let actual = 0;
  for (const repayment of repayments) {
    if (repayment.date >= cycle.start && repayment.date <= cycle.end) actual += repayment.amount;
  }
  let reserve = 0;
  for (const debt of debts?.debts ?? []) {
    reserve += debtScheduleReserve(debts?.schedules, debt, repayments, cycle, today);
  }
  return { actual, reserve, total: actual + reserve };
}

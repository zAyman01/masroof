import type { Db } from "../db/client";
import {
  getPersonalDebt,
  insertPersonalDebtSchedule,
  insertPersonalDebtScheduleRows,
  listPersonalDebtRepayments,
  listPersonalDebtSchedules,
  listPersonalDebtScheduleRows,
  waivePersonalDebtScheduleRows,
  type PersonalDebtSchedule,
} from "../db/repo";
import {
  debtDueProgress,
  debtNextDue,
  debtProgressById,
  debtRemainingAt,
  debtScheduleAsOf,
  debtScheduledUnpaid,
  type DebtState,
  type DebtsState,
} from "@masroof/domain/debts";
import type { Piasters } from "@masroof/domain/types";
import { isRealDate } from "../lib/today";
import { runChannelLedgerTransaction } from "./channel-ledger";
import {
  DebtConflictError,
  DebtNotFoundError,
  DebtValidationError,
  debtRoom,
  toDebtsState,
} from "./debt-state";

/**
 * The agreed schedule of a personal debt.
 *
 * The same debt moves between flexible and scheduled repayment: agreeing on dates gives the debt
 * a finish line and a reserve, and waiving dates gives it back. Nothing else about the debt
 * changes: the original amount, the repayments and the unpaid balance stay where they are.
 */

/**
 * The tables the scheduled debts added by hand.
 *
 * The paths that write them ask the catalog first: before the migration no debt was ever
 * scheduled, so the debts always read the same way before and after it.
 */
export const DEBT_SCHEDULE_TABLE = "personal_debt_schedules";
export const DEBT_SCHEDULE_COLUMN = "activated_on";
export const DEBT_SCHEDULE_ROW_TABLE = "personal_debt_schedule_rows";
export const DEBT_SCHEDULE_ROW_COLUMN = "due_date";

/** The most dues one debt can carry. */
const MAX_DUES = 600;

/** How one due stands now. */
export type DebtScheduleRowStatus = "unpaid" | "partially_paid" | "settled" | "waived";

/** One dated due, as the Daftar shows it. */
export type DebtScheduleRowView = {
  id: number;
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  /** What the repayments paid of this due. */
  paidAmount: Piasters;
  /** What this due still owes. */
  unpaidAmount: Piasters;
  status: DebtScheduleRowStatus;
  /** The lender waived this date: it no longer reserves. */
  waived: boolean;
  /** The day the lender waived it. */
  waivedOn: string | null;
  /** The due was missed and nothing waived it. */
  overdue: boolean;
};

/** The agreed schedule of one debt, as the Daftar shows it. */
export type DebtScheduleView = {
  /** The day the schedule was agreed. */
  activatedOn: string;
  /** What the dues that still stand add up to. */
  total: Piasters;
  /** What the schedule still owes: what it covers of the debt. */
  unpaidAmount: Piasters;
  /** The last standing due's date: the finish line. */
  finishDate: string | null;
  /** The next due that still owes money. */
  nextDue: { dueDate: string; amount: Piasters } | null;
  /** The next due is late: it was missed and nothing waived it. */
  overdue: boolean;
  /** Every remaining date is paid or waived: the debt is flexible again and can be agreed again. */
  flexible: boolean;
  rows: DebtScheduleRowView[];
};

/** The dues the user reviewed, and what the review said about them. */
export type DebtScheduleInput = {
  /** The dated dues. */
  schedule: { dueDate: string; plannedAmount: Piasters }[];
  /** The total the user reviewed. */
  total: Piasters;
  /** The last due's date, the finish line the user reviewed. */
  finishDate: string;
};

/** The dues in the order the Daftar reads them: by due date. */
function byDate<T extends { dueDate: string }>(rows: T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.dueDate.localeCompare(b.row.dueDate) || a.index - b.index)
    .map((entry) => entry.row);
}

/** The dues to save: real dates, positive amounts and no two on the same day. */
function validateDues(rows: { dueDate: string; plannedAmount: Piasters }[]): void {
  if (rows.length === 0) throw new DebtValidationError("a schedule needs at least one due");
  if (rows.length > MAX_DUES) {
    throw new DebtValidationError(`a schedule cannot have more than ${MAX_DUES} dues`);
  }
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isRealDate(row.dueDate)) {
      throw new DebtValidationError("a due date must be a real YYYY-MM-DD date");
    }
    if (seen.has(row.dueDate)) {
      throw new DebtValidationError("two dues cannot fall on the same day");
    }
    seen.add(row.dueDate);
    if (!Number.isSafeInteger(row.plannedAmount) || row.plannedAmount <= 0) {
      throw new DebtValidationError("a due amount must be positive");
    }
  }
}

/** The sum of the dues the user reviewed. */
function duesTotal(rows: { plannedAmount: Piasters }[]): Piasters {
  return rows.reduce((sum, row) => sum + row.plannedAmount, 0);
}

/** The agreement that stands for a debt: the latest one, or null while it is flexible. */
function latestSchedule(
  schedules: PersonalDebtSchedule[],
  debtId: number,
): PersonalDebtSchedule | null {
  const own = schedules
    .filter((schedule) => schedule.debtId === debtId)
    .sort((a, b) => a.activatedOn.localeCompare(b.activatedOn) || a.id - b.id);
  return own[own.length - 1] ?? null;
}

/** The highest repayment link id recorded for the debt, soft-deleted ones included. */
function lastLinkId(rows: { id: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.id), 0);
}

/**
 * The schedule of one debt, as the Daftar shows it: the agreement that stands.
 *
 * The repayments pay the oldest dues first, so the dues that are left with money are the ones
 * that come last. A waived due keeps its row and stops counting.
 */
export function debtScheduleView(
  debts: DebtsState,
  debt: DebtState,
  today: string,
): DebtScheduleView | null {
  const schedule = debtScheduleAsOf(debts.schedules, debt.id, today);
  if (!schedule) return null;
  // Only the repayments recorded while this agreement stood pay its dues.
  const progress = debtDueProgress(schedule.rows, debts.repayments, {
    afterLinkId: schedule.baselineLinkId,
    beforeLinkId: null,
    until: today,
  });
  const progressById = new Map(progress.map((entry) => [entry.id, entry]));
  const standing = byDate(
    schedule.rows.filter((row) => row.waivedOn === null || row.waivedOn > today),
  );
  const standingIds = new Set(standing.map((row) => row.id));
  const rows: DebtScheduleRowView[] = byDate(schedule.rows).map((row) => {
    const entry = progressById.get(row.id);
    const waived = !standingIds.has(row.id);
    if (waived) {
      return {
        id: row.id,
        sequence: row.sequence,
        dueDate: row.dueDate,
        plannedAmount: row.plannedAmount,
        paidAmount: entry?.paid ?? 0,
        // A date the lender dropped is not owed any more, whatever was left of it.
        unpaidAmount: 0,
        status: "waived",
        waived: true,
        waivedOn: row.waivedOn,
        overdue: false,
      };
    }
    const paid = entry?.paid ?? 0;
    const unpaid = entry?.unpaid ?? row.plannedAmount;
    const status: DebtScheduleRowStatus =
      unpaid <= 0 ? "settled" : paid > 0 ? "partially_paid" : "unpaid";
    return {
      id: row.id,
      sequence: row.sequence,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      paidAmount: paid,
      unpaidAmount: unpaid,
      status,
      waived: false,
      waivedOn: null,
      overdue: unpaid > 0 && row.dueDate < today,
    };
  });
  // A date that still owes money and was not waived keeps the debt scheduled: a settled one is
  // finished, so paying it never blocks the debt from becoming flexible again.
  const open = standing.some((row) => (progressById.get(row.id)?.unpaid ?? row.plannedAmount) > 0);
  // A debt that is fully repaid has no next due, even when a date still has money on it: the
  // repayments that were made before an agreement cover it, and the balance is what counts.
  const settled = debtRemainingAt(debt, debts.repayments, today) <= 0;
  const next = settled || !open ? null : debtNextDue(debts.schedules, debt.id, debts.repayments, today);
  return {
    activatedOn: schedule.activatedOn,
    total: standing.reduce((sum, row) => sum + row.plannedAmount, 0),
    unpaidAmount: debtScheduledUnpaid(debts.schedules, debt, debts.repayments, today),
    finishDate: standing[standing.length - 1]?.dueDate ?? null,
    nextDue: next,
    overdue: next !== null && next.dueDate < today,
    flexible: !open,
    rows,
  };
}

/** True when the tables the schedules live in are there. */
async function scheduleTablesExist(db: Db): Promise<boolean> {
  return (
    (await db.columnExists(DEBT_SCHEDULE_TABLE, DEBT_SCHEDULE_COLUMN)) &&
    (await db.columnExists(DEBT_SCHEDULE_ROW_TABLE, DEBT_SCHEDULE_ROW_COLUMN))
  );
}

/**
 * Agrees a schedule for the debt: the dated dues for exactly what the debt still owes.
 *
 * Nothing else is written: no new debt, no expense and no channel movement. The dues and the
 * agreement commit together or not at all, and the total the user reviewed has to match both the
 * dues and the debt's balance, so a stale review is refused instead of scheduling the wrong
 * amount.
 *
 * A debt that already has an agreement only gets a new one when no date of it still owes money
 * unwaived: every date is paid or dropped, so the new dates never overlap the old ones, and the
 * old agreement stays as history for the Pay Cycles that already closed.
 */
export async function schedulePersonalDebt(
  db: Db,
  userId: number,
  debtId: number,
  input: DebtScheduleInput,
  today: string,
): Promise<void> {
  await runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await scheduleTablesExist(tx))) {
      throw new DebtValidationError("scheduling a debt is not available yet");
    }
    const debt = await getPersonalDebt(tx, userId, debtId);
    if (!debt) throw new DebtNotFoundError();
    const stored = await listPersonalDebtScheduleRows(tx, userId, debtId);
    const schedules = await listPersonalDebtSchedules(tx, userId);
    const repayments = await listPersonalDebtRepayments(tx, userId, debtId);
    const state = toDebtsState([debt], repayments, schedules, stored);
    const standing = debtScheduleView(
      state,
      { id: debt.id, originalAmount: debt.originalAmount },
      today,
    );
    // A new agreement replaces one that is finished, never one that still owes money.
    if (standing && !standing.flexible) {
      throw new DebtConflictError("this debt already has a standing schedule");
    }
    const room = await debtRoom(tx, userId, debtId);
    if (!room) throw new DebtNotFoundError();
    if (room.remaining <= 0) throw new DebtValidationError("this debt is already paid off");
    const rows = byDate(input.schedule);
    validateDues(rows);
    const total = duesTotal(rows);
    if (total !== input.total) {
      throw new DebtValidationError("the schedule total does not match its dates");
    }
    if (total !== room.remaining) {
      throw new DebtConflictError("the debt changed while you were reviewing the schedule");
    }
    const last = rows[rows.length - 1];
    if (!last) throw new DebtValidationError("a schedule needs at least one due");
    const finishDate = last.dueDate;
    if (finishDate !== input.finishDate) {
      throw new DebtValidationError("the finish date does not match the last due");
    }
    const scheduleId = await insertPersonalDebtSchedule(tx, userId, {
      debtId,
      activatedOn: today,
      // What was repaid by now is already counted in the total the dues cover.
      baselineLinkId: lastLinkId(repayments),
    });
    await insertPersonalDebtScheduleRows(
      tx,
      userId,
      scheduleId,
      rows.map((row, index) => ({
        sequence: index + 1,
        dueDate: row.dueDate,
        plannedAmount: row.plannedAmount,
        waivedOn: null,
        waivedAtLinkId: null,
      })),
    );
  });
}

/**
 * The lender waives the dates the user picked.
 *
 * A waived date stops reserving from the day the waiver happened, and the money it covered goes
 * back to flexible repayment. The debt and its payments are never touched, and a date that was
 * missed and not waived stays overdue. Only the dates of the standing agreement that still owe
 * money can be dropped: a settled date has nothing left to release.
 */
export async function waivePersonalDebtDates(
  db: Db,
  userId: number,
  debtId: number,
  rowIds: number[],
  today: string,
): Promise<number> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await scheduleTablesExist(tx))) {
      throw new DebtValidationError("scheduling a debt is not available yet");
    }
    const debt = await getPersonalDebt(tx, userId, debtId);
    if (!debt) throw new DebtNotFoundError();
    const schedules = await listPersonalDebtSchedules(tx, userId);
    const latest = latestSchedule(schedules, debtId);
    if (!latest || latest.activatedOn > today) {
      throw new DebtNotFoundError("this debt has no schedule");
    }
    if (rowIds.length === 0) throw new DebtValidationError("pick at least one date to remove");
    const stored = await listPersonalDebtScheduleRows(tx, userId, debtId);
    const repayments = await listPersonalDebtRepayments(tx, userId, debtId);
    const state = toDebtsState([debt], repayments, schedules, stored);
    const progress = debtProgressById(state.schedules, debtId, state.repayments, today);
    const wanted = new Set(rowIds);
    const known = stored.filter((row) => row.scheduleId === latest.id && wanted.has(row.id));
    if (known.length !== wanted.size) {
      throw new DebtValidationError("one of the dates is not part of this schedule");
    }
    // A settled date has nothing left to drop: it is paid, and a waiver would not give it back.
    if (known.some((row) => row.waivedOn === null && (progress.get(row.id)?.unpaid ?? 0) <= 0)) {
      throw new DebtValidationError("a settled date cannot be removed");
    }
    // A date that was already waived stays waived: the waiver is not written twice.
    const fresh = known.filter((row) => row.waivedOn === null).map((row) => row.id);
    if (fresh.length === 0) return 0;
    return waivePersonalDebtScheduleRows(
      tx,
      userId,
      latest.id,
      fresh,
      today,
      // A repayment recorded so far keeps the due it paid; a later one goes to the next.
      lastLinkId(repayments),
    );
  });
}

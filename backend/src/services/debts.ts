import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import {
  batchExists,
  deletePersonalDebtRepayment,
  ensureSalary,
  getPersonalDebt,
  getPersonalDebtRepaymentByTransaction,
  getPersonalDebtRepaymentWithOrigin,
  getTxn,
  getUser,
  insertPersonalDebt,
  insertPersonalDebtRepayment,
  listPersonalDebtRepayments,
  listPersonalDebtScheduleRows,
  listPersonalDebtSchedules,
  listPersonalDebts,
  listBorrowedMoneyReceipts,
  listTxns,
  listTxnsByIds,
  updatePersonalDebt as updatePersonalDebtRow,
  type PersonalDebt,
  type PersonalDebtPatch,
  type PersonalDebtRepaymentRow,
} from "../db/repo";
import { userCycle } from "@/db/income-plan";
import {
  debtImpact,
  debtPaid,
  debtProgressById,
  debtStandingRows,
  EMPTY_DEBTS,
} from "@masroof/domain/debts";
import { safeToSpend, type SafeToSpend } from "@masroof/domain/formulas";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Category, Cycle, Piasters } from "@masroof/domain/types";
import { isRealDate } from "../lib/today";
import {
  assertNonNegativeCycles,
  insertChannelAwareTxnsInTransaction,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import {
  DebtConflictError,
  DebtNotFoundError,
  DebtValidationError,
  debtRoom,
  linkedExpenseIds,
  toDebtRepaymentState,
  toDebtsState,
} from "./debt-state";
import type { DebtAttribution } from "./debt-state";
import { debtScheduleView, type DebtScheduleView } from "./debt-schedule";
import { receiptView, type DebtReceiptView } from "./debt-receipts";
import { buildSnapshot } from "./ledger";
import { debtPaymentToken } from "./assistant-preview";

export { DebtValidationError, syncDebtRepaymentAmount } from "./debt-state";

/** A debt that does not exist or is not this user's: the route answers 404. */
export { DebtNotFoundError } from "./debt-state";

/** The expense already pays something else, or the debt changed under the request: 409. */
export { DebtConflictError } from "./debt-state";

/**
 * The tables the flexible personal debts added by hand.
 *
 * The paths that write them ask the catalog first: before the migration no debt is ever created
 * and no repayment is ever recorded, so the debts always read the same way before and after it.
 */
export const DEBT_TABLE = "personal_debts";
export const DEBT_COLUMN = "original_amount";
export const DEBT_REPAYMENT_TABLE = "personal_debt_repayments";
export const DEBT_REPAYMENT_COLUMN = "amount";

const MAX_NAME = 60;
const MAX_NOTES = 500;

/** Negative, so it can never collide with a saved transaction id; only used for the preview snapshot. */
const PREVIEW_TXN_ID = -1;

/** One repayment of a debt, as the debt's list shows it: the expense and what it paid. */
export type DebtRepaymentView = {
  /** The repayment's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  amount: Piasters;
  date: string;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  spendingChannelId: number | null;
  /** The channel's name; null when the expense has no channel (Unassigned). */
  channelName: string | null;
  merchantNorm: string;
  note: string;
};

/** One debt with its derived balance. Money is in piasters. */
export type PersonalDebtView = PersonalDebt & {
  /** What the repayments paid in all. */
  paidAmount: Piasters;
  /** What the debt still owes. */
  remainingAmount: Piasters;
  /** The debt is paid off: nothing is left to repay. */
  settled: boolean;
  /** The repayments that count, newest first. */
  repayments: DebtRepaymentView[];
  /**
   * The agreed schedule of the debt, or null while it is flexible.
   *
   * A schedule whose every remaining date was waived is still here, with `flexible` set: the
   * history of the agreement stays, and the debt reserves nothing.
   */
  schedule: DebtScheduleView | null;
  /**
   * The borrowed-money receipts of the debt, newest first, soft-deleted ones included: a
   * deleted receipt stops counting and can be restored.
   */
  receipts: DebtReceiptView[];
};

/** Everything the Daftar's debt section needs at `today`. */
export type DebtsView = {
  today: string;
  cycle: Cycle;
  /** The repayments dated in this Pay Cycle. */
  paidThisCycle: Piasters;
  /** What the debts reserve in this Pay Cycle: only the scheduled dues do. */
  reservedThisCycle: Piasters;
  /** What the debts still owe in all. */
  totalOwed: Piasters;
  /** The next due of a scheduled debt: the oldest one that still owes money. */
  nextDue: { debtId: number; debtName: string; dueDate: string; amount: Piasters } | null;
  /** The channel a new receipt lands in by default: last used, else the income source. */
  defaultChannelId: number | null;
  debts: PersonalDebtView[];
};

/** The categories and the channels a repayment is shown with. */
type LedgerLookups = {
  categoryById: Map<number, Category>;
  channelNameById: Map<number, string>;
};

/** The user's categories and channels, so a repayment can be named in the picker and the list. */
async function ledgerLookups(db: Db, userId: number): Promise<LedgerLookups> {
  const [categories, channels] = await Promise.all([
    getCategories(db, userId),
    db.listSpendingChannels(userId, true),
  ]);
  return {
    categoryById: new Map(categories.map((category) => [category.id, category])),
    channelNameById: new Map(channels.map((channel) => [channel.id, channel.kindName])),
  };
}

/**
 * The repayments of the debts, with the expense each one paid.
 *
 * A soft-deleted expense is left out: the repayment stops counting then, and the Ledger shows the
 * expense as deleted.
 */
async function repaymentViews(
  db: Db,
  userId: number,
  repayments: PersonalDebtRepaymentRow[],
  lookups: LedgerLookups,
): Promise<DebtRepaymentView[]> {
  const expenses = await listTxnsByIds(db, userId, repayments.map((repayment) => repayment.transactionId));
  const expenseById = new Map(expenses.map((expense) => [expense.id, expense]));
  const views: DebtRepaymentView[] = [];
  for (const repayment of repayments) {
    if (repayment.txnDeletedAt !== null) continue;
    const expense = expenseById.get(repayment.transactionId);
    if (!expense) continue;
    const category = lookups.categoryById.get(expense.categoryId);
    const channelId = expense.spendingChannelId ?? null;
    views.push({
      id: repayment.id,
      transactionId: repayment.transactionId,
      amount: repayment.amount,
      date: repayment.date,
      categoryId: expense.categoryId,
      categoryNameAr: category?.nameAr ?? "",
      categoryNameEn: category?.nameEn ?? "",
      spendingChannelId: channelId,
      channelName: channelId === null ? null : lookups.channelNameById.get(channelId) ?? null,
      merchantNorm: expense.merchantNorm,
      note: expense.note,
    });
  }
  return views;
}

/** The debts with their balances and their repayment history, oldest first. */
export async function listDebts(db: Db, userId: number, today: string): Promise<DebtsView> {
  const [user, debts, repayments, lookups, schedules, scheduleRows, receipts] = await Promise.all([
    getUser(db, userId),
    listPersonalDebts(db, userId),
    listPersonalDebtRepayments(db, userId),
    ledgerLookups(db, userId),
    listPersonalDebtSchedules(db, userId),
    listPersonalDebtScheduleRows(db, userId),
    listBorrowedMoneyReceipts(db, userId),
  ]);
  const cycle = userCycle(today, user);
  const byDebt = new Map<number, PersonalDebtRepaymentRow[]>();
  for (const repayment of repayments) {
    const list = byDebt.get(repayment.debtId) ?? [];
    list.push(repayment);
    byDebt.set(repayment.debtId, list);
  }
  const state = toDebtsState(debts, repayments, schedules, scheduleRows);
  const views: PersonalDebtView[] = [];
  for (const debt of debts) {
    const mine = byDebt.get(debt.id) ?? [];
    const live = mine.filter((repayment) => repayment.txnDeletedAt === null);
    const paid = debtPaid(toDebtRepaymentState(live));
    views.push({
      ...debt,
      paidAmount: paid,
      remainingAmount: Math.max(0, debt.originalAmount - paid),
      settled: debt.originalAmount > 0 && paid >= debt.originalAmount,
      repayments: (await repaymentViews(db, userId, live, lookups)).reverse(),
      schedule: debtScheduleView(state, { id: debt.id, originalAmount: debt.originalAmount }, today),
      receipts: receipts
        .filter((receipt) => receipt.debtId === debt.id)
        .sort((a, b) => b.id - a.id)
        .map((receipt) =>
          receiptView(
            receipt,
            receipt.channelId === null ? null : lookups.channelNameById.get(receipt.channelId) ?? null,
          ),
        ),
    });
  }
  const paidThisCycle = repayments
    .filter((repayment) => repayment.txnDeletedAt === null && repayment.date >= cycle.start && repayment.date <= cycle.end)
    .reduce((sum, repayment) => sum + repayment.amount, 0);
  const impact = debtImpact(state, cycle, today);
  // The next due of a scheduled debt: the oldest one that still owes money.
  const next = views
    .flatMap((debt) => (debt.schedule?.nextDue ? [{ debt, due: debt.schedule.nextDue }] : []))
    .sort((a, b) => a.due.dueDate.localeCompare(b.due.dueDate))[0];
  return {
    today,
    cycle,
    paidThisCycle,
    // A flexible debt reserves nothing; a scheduled one reserves the dues that are due.
    reservedThisCycle: impact.reserve,
    totalOwed: views.reduce((sum, debt) => sum + debt.remainingAmount, 0),
    nextDue: next
      ? {
          debtId: next.debt.id,
          debtName: next.debt.name,
          dueDate: next.due.dueDate,
          amount: next.due.amount,
        }
      : null,
    defaultChannelId: await resolveDefaultChannel(db, userId),
    debts: views,
  };
}

/** The user's note about the debt: free text, and blank means none. */
function debtNotes(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_NOTES) throw new DebtValidationError("this note is too long");
  return trimmed;
}

/**
 * The optional "Repay by" reminder date: blank means none, and any real date is allowed, including
 * one that has already passed. The date is informational only and never reserves money.
 */
function debtRepayByDate(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!isRealDate(trimmed)) throw new DebtValidationError("the repay-by date must be a real date");
  return trimmed;
}

export type NewPersonalDebtInput = {
  /** The person the money is owed to, or what it was borrowed for. */
  name: string;
  /** The amount that was owed, in piastres. */
  originalAmount: Piasters;
  /** The user's own note. Blank means none. */
  notes?: string | null;
  /** An optional informational "Repay by" reminder date. */
  repayByDate?: string | null;
};

/**
 * Saves a debt: the person it is owed to, the amount it was owed for and the user's note.
 *
 * Creating a debt records no funds: no expense, no income and no channel movement. The money only
 * leaves the budget when a repayment is actually made.
 */
export async function createPersonalDebt(
  db: Db,
  userId: number,
  input: NewPersonalDebtInput,
): Promise<PersonalDebtView> {
  if (!(await db.columnExists(DEBT_TABLE, DEBT_COLUMN))) {
    throw new DebtValidationError("personal debts are not available yet");
  }
  const name = input.name.trim();
  if (!name) throw new DebtValidationError("name is required");
  if (name.length > MAX_NAME) throw new DebtValidationError("name is too long");
  if (!Number.isSafeInteger(input.originalAmount) || input.originalAmount <= 0) {
    throw new DebtValidationError("the amount owed must be positive");
  }
  const repayByDate = debtRepayByDate(input.repayByDate);
  if (repayByDate !== null && !(await db.columnExists(DEBT_TABLE, "repay_by_date"))) {
    throw new DebtValidationError("personal debt deadlines are not available yet");
  }
  const debtId = await insertPersonalDebt(db, userId, {
    name,
    originalAmount: input.originalAmount,
    notes: debtNotes(input.notes),
    repayByDate,
  });
  const debt = await getPersonalDebt(db, userId, debtId);
  if (!debt) throw new DebtNotFoundError();
  return {
    ...debt,
    paidAmount: 0,
    remainingAmount: debt.originalAmount,
    settled: false,
    repayments: [],
    schedule: null,
    receipts: [],
  };
}

export type UpdatePersonalDebtInput = {
  name?: string;
  originalAmount?: Piasters;
  notes?: string | null;
  repayByDate?: string | null;
};

/**
 * Changes a debt's own facts: its name, what was owed, its note and its "Repay by" reminder date.
 * The reminder date stays informational: it never enters the schedule, the budget or a reserve.
 */
export async function updatePersonalDebt(
  db: Db,
  userId: number,
  id: number,
  input: UpdatePersonalDebtInput,
  today: string,
): Promise<PersonalDebt> {
  return runChannelLedgerTransaction(db, userId, (tx) => editDebt(tx, userId, id, input, today));
}

async function editDebt(
  db: Db,
  userId: number,
  id: number,
  input: UpdatePersonalDebtInput,
  today: string,
): Promise<PersonalDebt> {
  if (!(await db.columnExists(DEBT_TABLE, DEBT_COLUMN))) {
    throw new DebtValidationError("personal debts are not available yet");
  }
  const existing = await getPersonalDebt(db, userId, id);
  if (!existing) throw new DebtNotFoundError();
  const patch: PersonalDebtPatch = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new DebtValidationError("name is required");
    if (name.length > MAX_NAME) throw new DebtValidationError("name is too long");
    patch.name = name;
  }
  if (input.originalAmount !== undefined && input.originalAmount !== existing.originalAmount) {
    if (!Number.isSafeInteger(input.originalAmount) || input.originalAmount <= 0) {
      throw new DebtValidationError("the amount owed must be positive");
    }
    const repayments = await listPersonalDebtRepayments(db, userId, id);
    const scheduleState = toDebtsState(
      [existing],
      repayments,
      await listPersonalDebtSchedules(db, userId),
      await listPersonalDebtScheduleRows(db, userId, id),
    );
    const paid = debtPaid(scheduleState.repayments);
    if (input.originalAmount < paid) {
      throw new DebtValidationError("the amount owed cannot be less than what was already repaid");
    }
    const progress = debtProgressById(
      scheduleState.schedules,
      id,
      scheduleState.repayments,
      today,
    );
    const scheduledUnpaid = debtStandingRows(scheduleState.schedules, id, today).reduce(
      (sum, row) => sum + (progress.get(row.id)?.unpaid ?? row.plannedAmount),
      0,
    );
    if (input.originalAmount - paid < scheduledUnpaid) {
      throw new DebtValidationError("amount is below the outstanding scheduled dues");
    }
    patch.originalAmount = input.originalAmount;
  }
  if (input.notes !== undefined) patch.notes = debtNotes(input.notes);
  if (input.repayByDate !== undefined) {
    const next = debtRepayByDate(input.repayByDate);
    if (next !== null && !(await db.columnExists(DEBT_TABLE, "repay_by_date"))) {
      throw new DebtValidationError("personal debt deadlines are not available yet");
    }
    patch.repayByDate = next;
  }
  if (Object.keys(patch).length === 0) return existing;
  if (!(await updatePersonalDebtRow(db, userId, id, patch))) throw new DebtNotFoundError();
  const updated = await getPersonalDebt(db, userId, id);
  if (!updated) throw new DebtNotFoundError();
  return updated;
}

/** An expense category of this profile: the named one, or the first active one. */
async function expenseCategory(db: Db, userId: number, categoryId?: number): Promise<Category> {
  const categories = await getCategories(db, userId);
  if (categoryId === undefined) {
    const first = categories.find((candidate) => candidate.kind === "expense" && !candidate.archived);
    if (!first) throw new DebtValidationError("a repayment needs an expense category");
    return first;
  }
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category || category.kind !== "expense") throw new DebtValidationError("a repayment needs an expense category");
  if (category.archived) throw new DebtValidationError("category is archived");
  return category;
}

/**
 * The amount a repayment takes: what the debt still owes by default, or a positive part of it.
 *
 * A repayment above the remainder is refused: a debt is never overpaid, and the excess never
 * becomes credit.
 */
function validateRepayment(amount: Piasters, remaining: Piasters, date: string, today: string): Piasters {
  if (!isRealDate(date)) throw new DebtValidationError("the repayment date must be a real date");
  if (date > today) throw new DebtValidationError("the repayment date cannot be in the future");
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new DebtValidationError("the repayment amount must be positive");
  }
  if (amount > remaining) {
    throw new DebtValidationError("this repayment is more than the debt still owes");
  }
  return amount;
}

export type DebtPaymentPreview = {
  debtId: number;
  debtName: string;
  date: string;
  cycle: Cycle;
  inCurrentCycle: boolean;
  amount: Piasters;
  remainingBefore: Piasters;
  /** What the debt still owes after this repayment. */
  remainingAfter: Piasters;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay">;
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

/**
 * The snapshot the budget would read after the repayment.
 *
 * A repayment is counted once, through the debt: it is not an ordinary deduction and it reserves
 * nothing. The preview adds the same repayment the save will, so the numbers it shows are the
 * numbers the budget will use.
 */
function withRepayment(
  snapshot: LedgerSnapshot,
  input: { debtId: number; amount: Piasters; date: string },
): LedgerSnapshot {
  const debts = snapshot.debts ?? EMPTY_DEBTS;
  // The repayment would be recorded next, after every one that exists.
  const linkId = debts.repayments.reduce((max, repayment) => Math.max(max, repayment.linkId), 0) + 1;
  return {
    ...snapshot,
    debts: {
      ...debts,
      repayments: [
        ...debts.repayments,
        { debtId: input.debtId, linkId, transactionId: PREVIEW_TXN_ID, amount: input.amount, date: input.date },
      ],
    },
  };
}

/**
 * What a repayment would do, without writing anything: what the debt still owes before and after,
 * the Pay Cycle it counts in, and Safe-to-Spend before and after.
 */
export async function previewDebtRepayment(
  db: Db,
  userId: number,
  debtId: number,
  input: { amount?: Piasters; date: string; categoryId?: number },
  today: string,
): Promise<DebtPaymentPreview> {
  const debt = await getPersonalDebt(db, userId, debtId);
  if (!debt) throw new DebtNotFoundError();
  const room = await debtRoom(db, userId, debtId);
  if (!room) throw new DebtNotFoundError();
  const amount = validateRepayment(input.amount ?? room.remaining, room.remaining, input.date, today);
  const category = await expenseCategory(db, userId, input.categoryId);
  const user = await getUser(db, userId);
  const cycle = userCycle(input.date, user);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });
  const before = safeToSpend(snapshot);
  const after = safeToSpend(withRepayment(snapshot, { debtId, amount, date: input.date }));
  return {
    debtId,
    debtName: debt.name,
    date: input.date,
    cycle,
    inCurrentCycle: cycle.start === snapshot.current.cycle.start,
    amount,
    remainingBefore: room.remaining,
    remainingAfter: room.remaining - amount,
    safeToSpendBefore: { available: before.available, safePerDay: before.safePerDay },
    safeToSpendAfter: { available: after.available, safePerDay: after.safePerDay },
    defaultCategoryId: category.id,
    defaultChannelId: await resolveDefaultChannel(db, userId),
  };
}

export type PayDebtInput = {
  amount: Piasters;
  date: string;
  categoryId: number;
  spendingChannelId?: number | null;
  batchId: string;
};

export type DebtRepaymentResult = {
  repaymentId: number;
  transactionId: number;
  debtId: number;
  amount: Piasters;
  date: string;
  replayed: boolean;
};

/**
 * Records one Ledger expense that repays a debt, inside the channel-ledger transaction: the
 * expense, the repayment and the channel movement commit together or not at all.
 *
 * The channel is debited once, and the expense is an ordinary one, so the money leaves the budget
 * once. Idempotent per `batchId`: a replayed Confirm returns the first call's repayment.
 */
export async function payPersonalDebt(
  db: Db,
  userId: number,
  debtId: number,
  input: PayDebtInput,
  today: string,
  expected?: {
    debtName: string;
    remainingBefore: Piasters;
    previewToken?: string;
    safeToSpendBefore?: Pick<SafeToSpend, "available" | "safePerDay">;
    safeToSpendAfter?: Pick<SafeToSpend, "available" | "safePerDay">;
  },
): Promise<DebtRepaymentResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (
      !(await tx.columnExists(DEBT_TABLE, DEBT_COLUMN)) ||
      !(await tx.columnExists(DEBT_REPAYMENT_TABLE, DEBT_REPAYMENT_COLUMN))
    ) {
      throw new DebtValidationError("personal debts are not available yet");
    }
    const debt = await getPersonalDebt(tx, userId, debtId);
    if (!debt) throw new DebtNotFoundError();
    if (input.batchId.startsWith("salary:")) throw new DebtValidationError("reserved batch id");
    const replay = await batchExists(tx, userId, input.batchId);
    const room = replay ? null : await debtRoom(tx, userId, debtId);
    if (room) {
      if (expected && (debt.name !== expected.debtName || room.remaining !== expected.remainingBefore)) {
        throw new DebtConflictError("the debt changed since this repayment was proposed");
      }
      if (expected && input.spendingChannelId == null && (await resolveDefaultChannel(tx, userId)) !== null) {
        throw new DebtConflictError("the default spending channel changed since this repayment was proposed");
      }
      if (expected && (expected.previewToken !== undefined || expected.safeToSpendBefore || expected.safeToSpendAfter)) {
        const preview = await previewDebtRepayment(tx, userId, debtId, {
          amount: input.amount, date: input.date, categoryId: input.categoryId,
        }, today);
        const changed = (actual: Pick<SafeToSpend, "available" | "safePerDay">, reviewed?: Pick<SafeToSpend, "available" | "safePerDay">) =>
          reviewed !== undefined && (actual.available !== reviewed.available || actual.safePerDay !== reviewed.safePerDay);
        if (
          (expected.previewToken !== undefined && debtPaymentToken(userId, preview, input.spendingChannelId ?? null) !== expected.previewToken) ||
          changed(preview.safeToSpendBefore, expected.safeToSpendBefore) ||
          changed(preview.safeToSpendAfter, expected.safeToSpendAfter)
        ) {
          throw new DebtConflictError("the repayment preview changed; review it again");
        }
      }
      validateRepayment(input.amount, room.remaining, input.date, today);
      await expenseCategory(tx, userId, input.categoryId);
      const user = await getUser(tx, userId);
      await ensureSalary(tx, userId, userCycle(today, user), { user });
    }
    const [transactionId] = await insertChannelAwareTxnsInTransaction(
      tx,
      userId,
      input.batchId,
      [
        {
          date: input.date,
          amount: input.amount,
          type: "expense",
          categoryId: input.categoryId,
          spendingChannelId: input.spendingChannelId ?? null,
          merchantNorm: normalizeMerchant(debt.name),
          note: "",
          source: "form",
        },
      ],
      today,
    );
    if (transactionId === undefined) throw new Error("the repayment expense was not saved");
    if (!room) {
      // The same batch again: the first call's repayment, and nothing written this time.
      const existing = await getPersonalDebtRepaymentByTransaction(tx, userId, transactionId);
      if (
        !existing ||
        existing.txnDeletedAt !== null ||
        existing.debtId !== debtId ||
        existing.amount !== input.amount ||
        existing.date !== input.date
      ) {
        throw new DebtValidationError("batch already used");
      }
      return {
        repaymentId: existing.id,
        transactionId,
        debtId,
        amount: existing.amount,
        date: existing.date,
        replayed: true,
      };
    }
    const repaymentId = await insertPersonalDebtRepayment(tx, userId, {
      debtId,
      transactionId,
      amount: input.amount,
    });
    return { repaymentId, transactionId, debtId, amount: input.amount, date: input.date, replayed: false };
  });
}

/** The most candidates one page offers. */
const MAX_LINKABLE_EXPENSES = 100;

/** The whole ledger: the picker looks for an expense anywhere in the user's history. */
const ALL_DATES = { from: "0000-01-01", to: "9999-12-31" } as const;

/** The page cursor: the rows older than this one. */
export type LinkableCursor = { date: string; id: number };

/**
 * A Ledger expense the user can repay a debt with, with the context the picker shows: its date,
 * amount, category, channel and what it was for.
 */
export type LinkableDebtExpenseView = {
  id: number;
  date: string;
  amount: Piasters;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  spendingChannelId: number | null;
  /** The channel's name; null when the expense has no channel (Unassigned). */
  channelName: string | null;
  merchantNorm: string;
  note: string;
  /** The expense fits what the debt still owes. */
  fits: boolean;
};

export type LinkableDebtExpensesInput = {
  /** Text to look for in the merchant or the note. */
  search?: string;
  categoryId?: number;
  /** The channel to keep; "unassigned" for the expenses that have no channel. */
  channelId?: number | "unassigned";
  /** The page: the rows older than this one. */
  cursor?: LinkableCursor;
};

export type LinkableDebtExpensesView = {
  expenses: LinkableDebtExpenseView[];
  /** The next page: the rows older than the last one on this page. */
  nextCursor: LinkableCursor | null;
  /** What the debt still owes: what a candidate has to fit. */
  remaining: Piasters;
};

/**
 * The expenses the user can repay a debt with: their own live expenses that pay nothing yet, with
 * the date, amount, category, channel and context the picker shows.
 *
 * Nothing is matched automatically. An expense that already pays an installment, a payoff or
 * another debt is left out, and the list only says what fits what the debt still owes.
 */
export async function listLinkableDebtExpenses(
  db: Db,
  userId: number,
  debtId: number,
  input: LinkableDebtExpensesInput,
  today: string,
): Promise<LinkableDebtExpensesView> {
  const debt = await getPersonalDebt(db, userId, debtId);
  if (!debt) throw new DebtNotFoundError();
  const room = await debtRoom(db, userId, debtId);
  if (!room) throw new DebtNotFoundError();
  const [txns, lookups, linked] = await Promise.all([
    listTxns(db, userId, ALL_DATES.from, ALL_DATES.to),
    ledgerLookups(db, userId),
    linkedExpenseIds(db, userId),
  ]);
  const needle = input.search?.trim().toLowerCase() ?? "";
  const matched = txns
    .filter((txn) => txn.type === "expense" && !linked.has(txn.id))
    // A repayment is money that was already spent: an expense dated after today has not been paid
    // yet, so it cannot reduce what the debt owes.
    .filter((txn) => txn.date <= today)
    .filter((txn) => input.categoryId === undefined || txn.categoryId === input.categoryId)
    .filter((txn) => {
      if (input.channelId === undefined) return true;
      if (input.channelId === "unassigned") return (txn.spendingChannelId ?? null) === null;
      return (txn.spendingChannelId ?? null) === input.channelId;
    })
    .filter(
      (txn) =>
        needle === "" ||
        txn.merchantNorm.toLowerCase().includes(needle) ||
        txn.note.toLowerCase().includes(needle),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const cursor = input.cursor;
  const after = cursor
    ? matched.filter((txn) => txn.date < cursor.date || (txn.date === cursor.date && txn.id < cursor.id))
    : matched;
  const page = after.slice(0, MAX_LINKABLE_EXPENSES);
  const last = page[page.length - 1];
  const expenses = page.map((txn) => {
    const category = lookups.categoryById.get(txn.categoryId);
    const channelId = txn.spendingChannelId ?? null;
    return {
      id: txn.id,
      date: txn.date,
      amount: txn.amount,
      categoryId: txn.categoryId,
      categoryNameAr: category?.nameAr ?? "",
      categoryNameEn: category?.nameEn ?? "",
      spendingChannelId: channelId,
      channelName: channelId === null ? null : lookups.channelNameById.get(channelId) ?? null,
      merchantNorm: txn.merchantNorm,
      note: txn.note,
      fits: txn.amount <= room.remaining,
    };
  });
  return {
    expenses,
    nextCursor: after.length > page.length && last ? { date: last.date, id: last.id } : null,
    remaining: room.remaining,
  };
}

export type LinkDebtExpenseInput = { transactionId: number };

/**
 * Links a Ledger expense the user already recorded to a debt, in full.
 *
 * The expense keeps its date, amount, category and channel, and the channel is not charged again:
 * the link only changes what the expense means for the debt, so what the debt still owes falls by
 * the whole expense. The same expense cannot pay two things, and an expense dated after today is
 * not a payment yet: it cannot reduce what the debt owes.
 */
export async function linkDebtExpense(
  db: Db,
  userId: number,
  debtId: number,
  input: LinkDebtExpenseInput,
  today: string,
): Promise<DebtRepaymentResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (
      !(await tx.columnExists(DEBT_TABLE, DEBT_COLUMN)) ||
      !(await tx.columnExists(DEBT_REPAYMENT_TABLE, DEBT_REPAYMENT_COLUMN))
    ) {
      throw new DebtValidationError("personal debts are not available yet");
    }
    const debt = await getPersonalDebt(tx, userId, debtId);
    if (!debt) throw new DebtNotFoundError();
    const expense = await getTxn(tx, userId, input.transactionId);
    if (!expense || expense.type !== "expense") throw new DebtNotFoundError("the expense is not the user's");
    if (expense.date > today) {
      throw new DebtValidationError("this expense is dated in the future; it is not a payment yet");
    }
    // One expense pays one thing: an installment, a payoff or a debt.
    if (await tx.getInstallmentPaymentByTransaction(userId, expense.id)) {
      throw new DebtConflictError("this expense already pays an installment");
    }
    if (await tx.getInstallmentSettlementByTransaction(userId, expense.id)) {
      throw new DebtConflictError("this expense already paid an installment plan off");
    }
    const existing = await getPersonalDebtRepaymentByTransaction(tx, userId, expense.id);
    if (existing) {
      if (existing.debtId === debtId && existing.amount === expense.amount) {
        return {
          repaymentId: existing.id,
          transactionId: existing.transactionId,
          debtId,
          amount: existing.amount,
          date: existing.date,
          replayed: true,
        };
      }
      throw new DebtConflictError("this expense already pays a debt");
    }
    const room = await debtRoom(tx, userId, debtId);
    if (!room) throw new DebtNotFoundError();
    if (room.remaining <= 0) throw new DebtValidationError("this debt is already paid off");
    if (expense.amount > room.remaining) {
      throw new DebtValidationError("this expense is more than the debt still owes");
    }
    // The link only: the expense keeps its fields, and its channel is not charged again.
    const repaymentId = await insertPersonalDebtRepayment(tx, userId, {
      debtId,
      transactionId: expense.id,
      amount: expense.amount,
      origin: "link",
    });
    return {
      repaymentId,
      transactionId: expense.id,
      debtId,
      amount: expense.amount,
      date: expense.date,
      replayed: false,
    };
  });
}

/**
 * Removes the link between an expense and a debt and keeps the expense: it goes back to being
 * ordinary spending, and what the debt owes comes back with it.
 *
 * The channel is not touched: the money was spent either way.
 */
export async function unlinkDebtRepayment(db: Db, userId: number, repaymentId: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const repayment = await tx.getPersonalDebtRepayment(userId, repaymentId);
    if (!repayment) return false;
    await deletePersonalDebtRepayment(tx, userId, repaymentId);
    return true;
  });
}

/**
 * Immediate Undo of a repayment made from the debt: soft-deletes the expense, removes the link and
 * replays the channel cycles. The Ledger's own Undo later restores the expense as ordinary
 * spending.
 *
 * A link is undone the other way round: the expense was the user's own record, so the Undo only
 * removes the link and lets the expense go back to being ordinary spending.
 */
export async function undoDebtRepayment(db: Db, userId: number, repaymentId: number, today: string): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const withOrigin = await tx.columnExists(DEBT_REPAYMENT_TABLE, DEBT_REPAYMENT_COLUMN);
    const repayment = withOrigin
      ? await getPersonalDebtRepaymentWithOrigin(tx, userId, repaymentId)
      : await tx.getPersonalDebtRepayment(userId, repaymentId);
    if (!repayment) return false;
    if (repayment.origin === "link") {
      await deletePersonalDebtRepayment(tx, userId, repaymentId);
      return true;
    }
    await tx.softDeleteTxn(userId, repayment.transactionId);
    await deletePersonalDebtRepayment(tx, userId, repaymentId);
    await assertNonNegativeCycles(tx, userId, [repayment.date], today);
    return true;
  });
}

/** Which debt a linked expense pays: the expense id -> the debt it reduces. */
export type { DebtAttribution } from "./debt-state";

/**
 * Which debt each linked expense pays.
 *
 * Only the repayments whose expense still exists count: a deleted expense is an ordinary one
 * again.
 */
export async function debtAttributions(db: Db, userId: number): Promise<Map<number, DebtAttribution>> {
  const [debts, repayments] = await Promise.all([
    listPersonalDebts(db, userId),
    listPersonalDebtRepayments(db, userId),
  ]);
  const debtById = new Map(debts.map((debt) => [debt.id, debt]));
  const out = new Map<number, DebtAttribution>();
  for (const repayment of repayments) {
    if (repayment.txnDeletedAt !== null) continue;
    const debt = debtById.get(repayment.debtId);
    if (!debt) continue;
    out.set(repayment.transactionId, { debtId: debt.id, debtName: debt.name });
  }
  return out;
}

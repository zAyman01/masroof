import type { Piasters } from "@masroof/domain/types";
import type { Db } from "../db/client";
import {
  getInstallmentPlan,
  listInstallmentPayments,
  listInstallmentPlans,
  listInstallmentSettlements,
  listScheduledInstallments,
  listTxns,
} from "../db/repo";
import { linkedExpenseIds } from "./debt-state";
import { InstallmentNotFoundError } from "./installment-errors";
import { loadPaymentTarget } from "./installment-payment";
import { listContributionAllocations, type InstallmentAttribution } from "./installment-state";
import { ledgerLookups } from "./installment-view-helpers";

/** The most candidates one page offers. */
const MAX_LINKABLE_EXPENSES = 100;

/** The whole ledger: the picker looks for an expense anywhere in the user's history. */
const ALL_DATES = { from: "0000-01-01", to: "9999-12-31" } as const;

/** The page cursor: the rows older than this one. */
export type LinkableCursor = { date: string; id: number };

/**
 * A Ledger expense the user can link to a row, with the context the picker shows: its date,
 * amount, category, channel and what it was for.
 */
export type LinkableExpenseView = {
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
  /** The expense fits the row's unpaid remainder. */
  fits: boolean;
};

export type LinkableExpensesInput = {
  /** The row the expense would settle: its unpaid remainder is what the expense has to fit. */
  rowId?: number;
  /** Text to look for in the merchant or the note. */
  search?: string;
  categoryId?: number;
  /** The channel to keep; "unassigned" for the expenses that have no channel. */
  channelId?: number | "unassigned";
  /** The page: the rows older than this one. */
  cursor?: LinkableCursor;
};

export type LinkableExpensesView = {
  expenses: LinkableExpenseView[];
  /** The next page: the rows older than the last one on this page. */
  nextCursor: LinkableCursor | null;
  /** What the selected row still owes: what a candidate has to fit. */
  unpaid: Piasters;
  /** The row the candidates are measured against. */
  rowId: number | null;
};

/**
 * The expenses the user can link to a row: their own live expenses that no installment pays yet,
 * with the date, amount, category, channel and context the picker shows.
 *
 * Nothing is matched automatically. The list only says what fits the row's unpaid remainder; the
 * user picks the expense. An expense with no channel stays in the list as Unassigned, and an
 * expense that is already linked to an installment is left out.
 */
export async function listLinkableExpenses(
  db: Db,
  userId: number,
  planId: number,
  input: LinkableExpensesInput = {},
): Promise<LinkableExpensesView> {
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  const { target, unpaid } = await loadPaymentTarget(db, userId, planId, input.rowId);

  const [txns, lookups, linked] = await Promise.all([
    listTxns(db, userId, ALL_DATES.from, ALL_DATES.to),
    ledgerLookups(db, userId),
    // An expense pays one thing at a time: an installment, a payoff or a debt.
    linkedExpenseIds(db, userId),
  ]);
  const needle = input.search?.trim().toLowerCase() ?? "";
  const matched = txns
    .filter((txn) => txn.type === "expense" && !linked.has(txn.id))
    .filter((txn) => input.categoryId === undefined || txn.categoryId === input.categoryId)
    .filter((txn) => {
      if (input.channelId === undefined) return true;
      if (input.channelId === "unassigned") return (txn.spendingChannelId ?? null) === null;
      return (txn.spendingChannelId ?? null) === input.channelId;
    })
    .filter((txn) => needle === "" || txn.merchantNorm.toLowerCase().includes(needle) || txn.note.toLowerCase().includes(needle))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  // The page: the rows the cursor left behind are on the page before, so the next one starts
  // where this page ends. Nothing is out of reach: the picker asks for the next page.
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
      fits: txn.amount <= unpaid,
    };
  });
  return {
    expenses,
    nextCursor: after.length > page.length && last ? { date: last.date, id: last.id } : null,
    unpaid,
    rowId: target?.id ?? null,
  };
}

/**
 * Which installment each linked expense pays: the expense id -> the plan and the row it settles.
 *
 * Only the links whose expense still exists count: a deleted expense is an ordinary one again.
 */
export async function installmentAttributions(db: Db, userId: number): Promise<Map<number, InstallmentAttribution>> {
  const [plans, rows, payments, settlements, allocations] = await Promise.all([
    listInstallmentPlans(db, userId),
    listScheduledInstallments(db, userId),
    listInstallmentPayments(db, userId),
    listInstallmentSettlements(db, userId),
    listContributionAllocations(db, userId),
  ]);
  const planById = new Map(plans.map((plan) => [plan.id, plan]));
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const out = new Map<number, InstallmentAttribution>();
  for (const payment of payments) {
    if (payment.txnDeletedAt !== null) continue;
    const row = rowById.get(payment.scheduleId);
    const plan = row ? planById.get(row.planId) : undefined;
    if (!row || !plan) continue;
    out.set(payment.transactionId, {
      planId: plan.id,
      planName: plan.name,
      rowId: row.id,
      sequence: row.sequence,
    });
  }
  // A payoff is one expense that settles several rows: it is attributed to the plan and to every
  // row it covers.
  for (const settlement of settlements) {
    if (settlement.txnDeletedAt !== null) continue;
    const plan = planById.get(settlement.planId);
    if (!plan) continue;
    const covered = allocations
      .filter((allocation) => allocation.settlementId === settlement.id)
      .map((allocation) => ({
        rowId: allocation.scheduleId,
        sequence: rowById.get(allocation.scheduleId)?.sequence ?? 0,
        amount: allocation.amount,
      }));
    const first = covered[0];
    if (!first) continue;
    out.set(settlement.transactionId, {
      planId: plan.id,
      planName: plan.name,
      rowId: first.rowId,
      sequence: first.sequence,
      allocations: covered,
    });
  }
  return out;
}

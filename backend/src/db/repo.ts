import type { Category, Cycle, Txn } from "@masroof/domain/types";
import type { Db } from "./client";

export type {
  Evidence,
  FindingStateInput,
  FindingStateRow,
  FindingStatus,
  FixedItem,
  FixedItemInput,
  FixedItemRetirement,
  InstallmentCancellation,
  InstallmentFrequency,
  InstallmentPlan,
  InstallmentPaymentOrigin,
  InstallmentPaymentRow,
  InstallmentPlanPatch,
  InstallmentSettlement,
  InstallmentSettlementAllocation,
  NewFixedItemRetirement,
  NewInstallmentCancellation,
  NewInstallmentPayment,
  NewInstallmentPlan,
  NewInstallmentSettlement,
  NewInstallmentSettlementAllocation,
  NewScheduledInstallment,
  NewBorrowedMoneyReceipt,
  NewPersonalDebt,
  NewPersonalDebtRepayment,
  NewPersonalDebtSchedule,
  NewPersonalDebtScheduleRow,
  BorrowedMoneyReceipt,
  BorrowedMoneyReceiptPatch,
  PersonalDebt,
  PersonalDebtRepaymentOrigin,
  PersonalDebtRepaymentRow,
  PersonalDebtSchedule,
  PersonalDebtScheduleRow,
  ScheduledInstallment,
  ScheduledInstallmentRow,
  Goal,
  GoalInput,
  Language,
  LedgerTotals,
  NewEvidence,
  NewTarget,
  NewTxn,
  NewUser,
  RecentTxnRow,
  Target,
  TargetKind,
  TxnCursor,
  TxnPage,
  TxnPatch,
  TxnSource,
  UpdateUser,
  User,
} from "./types";
import type {
  Evidence,
  FindingStateInput,
  FindingStateRow,
  FixedItem,
  FixedItemInput,
  FixedItemRetirement,
  InstallmentCancellation,
  InstallmentPlan,
  InstallmentPaymentRow,
  InstallmentPlanPatch,
  InstallmentSettlement,
  InstallmentSettlementAllocation,
  NewFixedItemRetirement,
  NewInstallmentCancellation,
  NewInstallmentPayment,
  NewInstallmentPlan,
  NewInstallmentSettlement,
  NewInstallmentSettlementAllocation,
  NewScheduledInstallment,
  NewBorrowedMoneyReceipt,
  NewPersonalDebt,
  NewPersonalDebtRepayment,
  NewPersonalDebtSchedule,
  NewPersonalDebtScheduleRow,
  BorrowedMoneyReceipt,
  BorrowedMoneyReceiptPatch,
  PersonalDebt,
  PersonalDebtRepaymentRow,
  PersonalDebtSchedule,
  PersonalDebtScheduleRow,
  ScheduledInstallment,
  ScheduledInstallmentRow,
  Goal,
  GoalInput,
  LedgerTotals,
  NewEvidence,
  NewTarget,
  NewTxn,
  NewUser,
  RecentTxnRow,
  Target,
  TxnCursor,
  TxnPage,
  TxnPatch,
  UpdateUser,
  User,
} from "./types";
import { getCategories } from "./categories";
import { activateIncomePlan } from "./income-plan";
import { todayCairo } from "../lib/today";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NOTE = 200;

// ---------------------------------------------------------------- users

export async function createUser(db: Db, u: NewUser): Promise<number> {
  return db.createUser(u);
}

export function userIdByAuthAccountId(db: Db, authAccountId: string): Promise<number | null> {
  return db.userIdByAuthAccountId(authAccountId);
}

/** Idempotent per AuthAccount: a second (or concurrent) call returns the first call's user. */
export function createUserForAuthAccount(db: Db, authAccountId: string, u: NewUser): Promise<number> {
  return db.createUserForAuthAccount(authAccountId, u);
}

export async function getUser(db: Db, userId: number, today = todayCairo()): Promise<User> {
  const row = await db.getUser(userId);
  if (!row) throw new Error(`User not found: ${userId}`);
  return activateIncomePlan(db, row, today);
}

/** Replaces the user's profile fields. Throws if the user does not exist. */
export async function updateUser(db: Db, userId: number, u: UpdateUser): Promise<void> {
  if ((await db.updateUser(userId, u)) === 0) throw new Error(`User not found: ${userId}`);
}

// --------------------------------------------------------- transactions

/** True if this user owns the transaction, soft-deleted or not. Lets undo/restore tell 404 from a no-op. */
export function txnExists(db: Db, userId: number, id: number): Promise<boolean> {
  return db.txnExists(userId, id);
}

/** True when this user already saved this batch, so a replayed Confirm only returns its ids. */
export function batchExists(db: Db, userId: number, batchId: string): Promise<boolean> {
  return db.batchExists(userId, batchId);
}

/**
 * Non-deleted transactions with `from <= date <= to` (inclusive, YYYY-MM-DD),
 * oldest first: ordered by date, then id. `nature` is `nature_override ?? category.nature`.
 */
export function listTxns(db: Db, userId: number, from: string, to: string): Promise<Txn[]> {
  return db.listTxns(userId, from, to);
}

/** The user's own transactions by id: one read for many rows. */
export function listTxnsByIds(db: Db, userId: number, ids: number[]): Promise<Txn[]> {
  return db.listTxnsByIds(userId, ids);
}

/**
 * One page of the ledger, newest first, resuming after `cursor` when one is given.
 *
 * The ledger used to be read whole: the index route pulled every record the user has ever
 * entered, on every visit, and one edit loaded the whole table to find a single row.
 */
export function listTxnsPage(
  db: Db,
  userId: number,
  from: string,
  to: string,
  page: { limit: number; cursor?: TxnCursor | null; categoryId?: number },
): Promise<TxnPage> {
  return db.listTxnsPage(userId, from, to, page);
}

/** Totals over a window of the ledger, and the same totals per calendar year and month. */
export function ledgerTotals(db: Db, userId: number, from: string, to: string, categoryId?: number): Promise<LedgerTotals> {
  return db.ledgerTotals(userId, from, to, categoryId);
}

/** One record by id, scoped to the user. */
export function getTxn(db: Db, userId: number, id: number): Promise<Txn | null> {
  return db.getTxn(userId, id);
}

export function listRecentTxns(db: Db, userId: number, sinceMs: number): Promise<RecentTxnRow[]> {
  return db.listRecentTxns(userId, sinceMs);
}

function assertValid(t: NewTxn): void {
  if (!Number.isSafeInteger(t.amount) || t.amount <= 0) {
    throw new Error(`Invalid amount (positive integer piasters required): ${t.amount}`);
  }
  if (!DATE_RE.test(t.date)) throw new Error(`Invalid date: ${t.date}`);
  if (t.note.length > MAX_NOTE) throw new Error(`Note exceeds ${MAX_NOTE} characters`);
}

/**
 * Inserts one batch atomically and returns the new ids in input order.
 * Idempotent: if (userId, batchId) already has rows (even soft-deleted ones),
 * nothing is inserted and the existing ids are returned in their original order.
 */
export async function insertTxns(db: Db, userId: number, batchId: string, rows: NewTxn[]): Promise<number[]> {
  rows.forEach(assertValid);
  return db.insertTxns(userId, batchId, rows);
}

export async function updateTxn(db: Db, userId: number, id: number, patch: TxnPatch): Promise<boolean> {
  if (patch.amount !== undefined && (!Number.isSafeInteger(patch.amount) || patch.amount <= 0)) {
    throw new Error(`Invalid amount (positive integer piasters required): ${patch.amount}`);
  }
  if (patch.date !== undefined && !DATE_RE.test(patch.date)) {
    throw new Error(`Invalid date: ${patch.date}`);
  }
  if (patch.note !== undefined && patch.note.length > MAX_NOTE) {
    throw new Error(`Note exceeds ${MAX_NOTE} characters`);
  }
  return db.updateTxn(userId, id, patch);
}

/** Soft delete (Undo). A no-op for another user's id or an already-deleted row. */
export function softDeleteTxn(db: Db, userId: number, id: number): Promise<void> {
  return db.softDeleteTxn(userId, id);
}

export function restoreTxn(db: Db, userId: number, id: number): Promise<void> {
  return db.restoreTxn(userId, id);
}

// -------------------------------------------------------------- evidence

/** Records pending uploads (transactionId null) or attached photos. */
export function insertEvidence(db: Db, userId: number, rows: NewEvidence[]): Promise<Evidence[]> {
  return db.insertEvidence(userId, rows);
}

/** Evidence rows owned by this user with these ids, pending or attached. */
export function getEvidence(db: Db, userId: number, ids: number[]): Promise<Evidence[]> {
  return db.getEvidence(userId, ids);
}

/** Attached photos for a set of transactions, for ledger thumbnails. */
export function listEvidenceForTxns(db: Db, userId: number, txnIds: number[]): Promise<Evidence[]> {
  return db.listEvidenceForTxns(userId, txnIds);
}

/** Attaches every pending photo to every saved transaction in the batch. */
export function attachEvidence(db: Db, userId: number, txnIds: number[], evidenceIds: number[]): Promise<void> {
  return db.attachEvidence(userId, txnIds, evidenceIds);
}

/**
 * One salary income per user and cycle, dated cycle.start, using the user's current salary.
 * Idempotent through insertTxns with batchId `salary:<cycle.start>`.
 */
export async function ensureSalary(
  db: Db,
  userId: number,
  cycle: Cycle,
  prefetched?: { user?: User; categories?: Category[] },
): Promise<void> {
  const user = prefetched?.user ?? await getUser(db, userId);
  const scheduled = user.incomePlan?.pending;
  if (scheduled && cycle.start >= scheduled.from) return;
  const pending = await pendingSalary(db, userId, cycle, { ...prefetched, user });
  if (pending) await insertTxns(db, userId, pending.batchId, [pending.row]);
}

/** Calculate the same income for a read-only preview without creating a salary batch. */
export async function pendingSalary(
  db: Db,
  userId: number,
  cycle: Cycle,
  prefetched?: { user?: User; categories?: Category[] },
) {
  const user = prefetched?.user ?? (await getUser(db, userId));
  const pending = user.incomePlan?.pending;
  const terms = pending && cycle.start >= pending.from ? pending : undefined;
  const amount = terms?.salary ?? user.salary;
  const channelId = terms?.channelId ?? user.incomeReceivingChannelId;
  if (amount <= 0) return;
  const batchId = `salary:${cycle.start}`;
  if (await batchExists(db, userId, batchId)) return;
  const existing = await listTxns(db, userId, cycle.start, cycle.end);
  if (existing.some(row => row.type === "income" && row.source === "salary")) return;

  if (channelId !== null) {
    const receivingChannel = await db.findSpendingChannel(userId, channelId);
    if (!receivingChannel) throw new Error("Unknown income receiving channel");
    if (receivingChannel.archived) throw new Error("Archived income receiving channel");
  }

  const cats = prefetched?.categories ?? (await getCategories(db, userId));
  const salary = cats.find((c) => c.key === "salary");
  if (!salary) throw new Error("Salary category missing: run db:migrate:deploy and db:seed first");
  return {
    batchId,
    row: {
      date: cycle.start,
      amount,
      type: "income",
      categoryId: salary.id,
      spendingChannelId: channelId,
      merchantNorm: "salary",
      note: "",
      source: "salary",
    } satisfies NewTxn,
    nature: salary.nature,
    essential: salary.essential,
  };
}

// ---------------------------------------------------------- fixed items

export function listFixedItems(db: Db, userId: number): Promise<FixedItem[]> {
  return db.listFixedItems(userId);
}

/** Inserts (no id) or updates (id) a fixed item; returns its id. Throws if the id is not this user's. */
export function upsertFixedItem(db: Db, userId: number, item: FixedItemInput): Promise<number> {
  return db.upsertFixedItem(userId, item);
}

export function deleteFixedItem(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deleteFixedItem(userId, id);
}

// ------------------------------------------------- fixed costs moved into installments

/** The costs that were moved into an installment plan, oldest first. */
export function listFixedItemRetirements(db: Db, userId: number): Promise<FixedItemRetirement[]> {
  return db.listFixedItemRetirements(userId);
}

/** The retirement of one request: it is what makes a retried move safe. */
export function findFixedItemRetirementByRequest(
  db: Db,
  userId: number,
  requestId: string,
): Promise<FixedItemRetirement | null> {
  return db.findFixedItemRetirementByRequest(userId, requestId);
}

export function insertFixedItemRetirement(
  db: Db,
  userId: number,
  row: NewFixedItemRetirement,
): Promise<number> {
  return db.insertFixedItemRetirement(userId, row);
}

// ------------------------------------------------------------ installments

export function listInstallmentPlans(db: Db, userId: number): Promise<InstallmentPlan[]> {
  return db.listInstallmentPlans(userId);
}

export function getInstallmentPlan(db: Db, userId: number, id: number): Promise<InstallmentPlan | null> {
  return db.getInstallmentPlan(userId, id);
}

export function insertInstallmentPlan(db: Db, userId: number, plan: NewInstallmentPlan): Promise<number> {
  return db.insertInstallmentPlan(userId, plan);
}

export function updateInstallmentPlan(db: Db, userId: number, id: number, patch: InstallmentPlanPatch): Promise<boolean> {
  return db.updateInstallmentPlan(userId, id, patch);
}

export function listScheduledInstallments(db: Db, userId: number, planId?: number): Promise<ScheduledInstallment[]> {
  return db.listScheduledInstallments(userId, planId);
}

export function insertScheduledInstallments(
  db: Db,
  userId: number,
  planId: number,
  rows: NewScheduledInstallment[],
): Promise<void> {
  return db.insertScheduledInstallments(userId, planId, rows);
}

export function rewriteScheduledInstallments(
  db: Db,
  userId: number,
  planId: number,
  rows: ScheduledInstallmentRow[],
): Promise<number> {
  return db.rewriteScheduledInstallments(userId, planId, rows);
}

export function deleteScheduledInstallments(db: Db, userId: number, planId: number, ids: number[]): Promise<number> {
  return db.deleteScheduledInstallments(userId, planId, ids);
}

export function listInstallmentPayments(db: Db, userId: number, planId?: number): Promise<InstallmentPaymentRow[]> {
  return db.listInstallmentPayments(userId, planId);
}

export function getInstallmentPayment(db: Db, userId: number, id: number): Promise<InstallmentPaymentRow | null> {
  return db.getInstallmentPayment(userId, id);
}

/** One link with the origin it was written with: only for the paths that decide what an Undo does. */
export function getInstallmentPaymentWithOrigin(db: Db, userId: number, id: number): Promise<InstallmentPaymentRow | null> {
  return db.getInstallmentPaymentWithOrigin(userId, id);
}

export function insertInstallmentPayment(db: Db, userId: number, payment: NewInstallmentPayment): Promise<number> {
  return db.insertInstallmentPayment(userId, payment);
}

export function deleteInstallmentPayment(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deleteInstallmentPayment(userId, id);
}

export function listInstallmentCancellations(db: Db, userId: number, planId?: number): Promise<InstallmentCancellation[]> {
  return db.listInstallmentCancellations(userId, planId);
}

export function insertInstallmentCancellation(db: Db, userId: number, row: NewInstallmentCancellation): Promise<number> {
  return db.insertInstallmentCancellation(userId, row);
}

export function closeInstallmentCancellation(db: Db, userId: number, planId: number, endedAt: string): Promise<boolean> {
  return db.closeInstallmentCancellation(userId, planId, endedAt);
}

export function listInstallmentSettlements(db: Db, userId: number, planId?: number): Promise<InstallmentSettlement[]> {
  return db.listInstallmentSettlements(userId, planId);
}

export function getInstallmentSettlement(db: Db, userId: number, id: number): Promise<InstallmentSettlement | null> {
  return db.getInstallmentSettlement(userId, id);
}

export function getInstallmentSettlementByTransaction(db: Db, userId: number, transactionId: number): Promise<InstallmentSettlement | null> {
  return db.getInstallmentSettlementByTransaction(userId, transactionId);
}

export function insertInstallmentSettlement(db: Db, userId: number, row: NewInstallmentSettlement): Promise<number> {
  return db.insertInstallmentSettlement(userId, row);
}

export function deleteInstallmentSettlement(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deleteInstallmentSettlement(userId, id);
}

export async function listInstallmentSettlementAllocations(db: Db, userId: number, settlementId?: number): Promise<InstallmentSettlementAllocation[]> {
  const rows = await db.listInstallmentSettlementAllocations(userId, settlementId);
  if (settlementId !== undefined) return rows;
  // A paid statement allocates its one Ledger payment across the matched rows.
  for (const bill of await db.listStatements(userId)) {
    const payment = bill.payment;
    if (!payment || payment.transactionId == null) continue;
    for (const match of bill.matches) rows.push({
      id: -match.rowId, settlementId: -bill.id, scheduleId: match.rowId, amount: match.amount,
      transactionId: payment.transactionId, date: payment.date, txnDeletedAt: null,
    });
  }
  return rows;
}

export function insertInstallmentSettlementAllocations(db: Db, userId: number, rows: NewInstallmentSettlementAllocation[]): Promise<void> {
  return db.insertInstallmentSettlementAllocations(userId, rows);
}

export function deleteInstallmentSettlementAllocations(db: Db, userId: number, settlementId: number): Promise<number> {
  return db.deleteInstallmentSettlementAllocations(userId, settlementId);
}

export function setScheduledInstallmentsVoided(db: Db, userId: number, planId: number, voided: boolean): Promise<number> {
  return db.setScheduledInstallmentsVoided(userId, planId, voided);
}

export function deleteInstallmentPlan(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deleteInstallmentPlan(userId, id);
}

// ------------------------------------------------------- personal debts

/** The user's flexible personal debts, oldest first. */
export function listPersonalDebts(db: Db, userId: number): Promise<PersonalDebt[]> {
  return db.listPersonalDebts(userId);
}

export function getPersonalDebt(db: Db, userId: number, id: number): Promise<PersonalDebt | null> {
  return db.getPersonalDebt(userId, id);
}

export function insertPersonalDebt(db: Db, userId: number, debt: NewPersonalDebt): Promise<number> {
  return db.insertPersonalDebt(userId, debt);
}

/** The repayments of the user's debts, oldest first. */
export function listPersonalDebtRepayments(
  db: Db,
  userId: number,
  debtId?: number,
): Promise<PersonalDebtRepaymentRow[]> {
  return db.listPersonalDebtRepayments(userId, debtId);
}

export function getPersonalDebtRepayment(
  db: Db,
  userId: number,
  id: number,
): Promise<PersonalDebtRepaymentRow | null> {
  return db.getPersonalDebtRepayment(userId, id);
}

export function getPersonalDebtRepaymentByTransaction(
  db: Db,
  userId: number,
  transactionId: number,
): Promise<PersonalDebtRepaymentRow | null> {
  return db.getPersonalDebtRepaymentByTransaction(userId, transactionId);
}

export function getPersonalDebtRepaymentWithOrigin(
  db: Db,
  userId: number,
  id: number,
): Promise<PersonalDebtRepaymentRow | null> {
  return db.getPersonalDebtRepaymentWithOrigin(userId, id);
}

export function insertPersonalDebtRepayment(
  db: Db,
  userId: number,
  repayment: NewPersonalDebtRepayment,
): Promise<number> {
  return db.insertPersonalDebtRepayment(userId, repayment);
}

export function updatePersonalDebtRepaymentAmount(
  db: Db,
  userId: number,
  id: number,
  amount: number,
): Promise<boolean> {
  return db.updatePersonalDebtRepaymentAmount(userId, id, amount);
}

export function deletePersonalDebtRepayment(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deletePersonalDebtRepayment(userId, id);
}

/** The agreements of the user's debts, oldest first. */
export function listPersonalDebtSchedules(db: Db, userId: number): Promise<PersonalDebtSchedule[]> {
  return db.listPersonalDebtSchedules(userId);
}

export function insertPersonalDebtSchedule(
  db: Db,
  userId: number,
  schedule: NewPersonalDebtSchedule,
): Promise<number> {
  return db.insertPersonalDebtSchedule(userId, schedule);
}

/** The dated dues of the user's agreements, oldest agreement first. */
export function listPersonalDebtScheduleRows(
  db: Db,
  userId: number,
  debtId?: number,
): Promise<PersonalDebtScheduleRow[]> {
  return db.listPersonalDebtScheduleRows(userId, debtId);
}

export function insertPersonalDebtScheduleRows(
  db: Db,
  userId: number,
  scheduleId: number,
  rows: NewPersonalDebtScheduleRow[],
): Promise<void> {
  return db.insertPersonalDebtScheduleRows(userId, scheduleId, rows);
}

export function waivePersonalDebtScheduleRows(
  db: Db,
  userId: number,
  scheduleId: number,
  ids: number[],
  waivedOn: string,
  waivedAtLinkId: number,
): Promise<number> {
  return db.waivePersonalDebtScheduleRows(userId, scheduleId, ids, waivedOn, waivedAtLinkId);
}

// ------------------------------------------------- borrowed-money receipts

/**
 * The receipts of the user's debts, oldest first, soft-deleted ones included.
 *
 * The table is added by hand, so the read asks the catalog first: before the migration no
 * receipt was ever recorded, so the list is empty.
 */
export function listBorrowedMoneyReceipts(
  db: Db,
  userId: number,
  debtId?: number,
): Promise<BorrowedMoneyReceipt[]> {
  return db.listBorrowedMoneyReceipts(userId, debtId);
}

export function getBorrowedMoneyReceipt(
  db: Db,
  userId: number,
  id: number,
): Promise<BorrowedMoneyReceipt | null> {
  return db.getBorrowedMoneyReceipt(userId, id);
}

export function findBorrowedMoneyReceiptByRequest(
  db: Db,
  userId: number,
  requestId: string,
): Promise<BorrowedMoneyReceipt | null> {
  return db.findBorrowedMoneyReceiptByRequest(userId, requestId);
}

export function insertBorrowedMoneyReceipt(
  db: Db,
  userId: number,
  receipt: NewBorrowedMoneyReceipt,
): Promise<number> {
  return db.insertBorrowedMoneyReceipt(userId, receipt);
}

export function updateBorrowedMoneyReceipt(
  db: Db,
  userId: number,
  id: number,
  patch: BorrowedMoneyReceiptPatch,
): Promise<boolean> {
  return db.updateBorrowedMoneyReceipt(userId, id, patch);
}

export function setBorrowedMoneyReceiptDeleted(
  db: Db,
  userId: number,
  id: number,
  deletedAt: number | null,
): Promise<boolean> {
  return db.setBorrowedMoneyReceiptDeleted(userId, id, deletedAt);
}

// ---------------------------------------------------------------- goals

export function listGoals(db: Db, userId: number): Promise<Goal[]> {
  return db.listGoals(userId);
}

/** Inserts (no id) or updates (id) a goal; returns its id. Throws if the id is not this user's. */
export function upsertGoal(db: Db, userId: number, goal: GoalInput): Promise<number> {
  return db.upsertGoal(userId, goal);
}

export function deleteGoal(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deleteGoal(userId, id);
}

// ------------------------------------------------------ merchant memory

/** The category id the user last assigned to this normalized merchant, or null. */
export function getMerchantMemory(db: Db, userId: number, merchantNorm: string): Promise<number | null> {
  return db.getMerchantMemory(userId, merchantNorm);
}

/** All of the user's merchant memory as merchantNorm -> category key. */
export function listMerchantMemoryKeys(db: Db, userId: number): Promise<Record<string, string>> {
  return db.listMerchantMemoryKeys(userId);
}

export function setMerchantMemory(db: Db, userId: number, merchantNorm: string, categoryId: number): Promise<void> {
  return db.setMerchantMemory(userId, merchantNorm, categoryId);
}

// ------------------------------------------------- findings and feedback

export function getFindingStates(db: Db, userId: number): Promise<FindingStateRow[]> {
  return db.getFindingStates(userId);
}

/** Sets (replaces) the state for a finding key. */
export function setFindingState(db: Db, userId: number, s: FindingStateInput): Promise<void> {
  return db.setFindingState(userId, s);
}

/** Not-helpful counts keyed by finding type. Types never voted on are absent. */
export function getFeedback(db: Db, userId: number): Promise<Record<string, number>> {
  return db.getFeedback(userId);
}

export function incrementFeedback(db: Db, userId: number, findingType: string): Promise<void> {
  return db.incrementFeedback(userId, findingType);
}

// -------------------------------------------------------------- targets

export function insertTarget(db: Db, userId: number, t: NewTarget): Promise<number> {
  return db.insertTarget(userId, t);
}

export function listTargets(db: Db, userId: number): Promise<Target[]> {
  return db.listTargets(userId);
}

export function deleteTarget(db: Db, userId: number, id: number): Promise<boolean> {
  return db.deleteTarget(userId, id);
}

export function countRows(db: Db, table: Parameters<Db["countRows"]>[0]): Promise<number> {
  return db.countRows(table);
}

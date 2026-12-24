import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import {
  batchExists,
  deleteFixedItem,
  findFixedItemRetirementByRequest,
  getTxn,
  getUser,
  insertFixedItemRetirement,
  insertInstallmentPayment,
  insertInstallmentPlan,
  insertScheduledInstallments,
  listFixedItems,
  listScheduledInstallments,
  listTxns,
  type FixedItem,
} from "../db/repo";
import { cycleFor } from "@masroof/domain/cycle";
import { fixedTotal, safeToSpend, type SafeToSpend } from "@masroof/domain/formulas";
import {
  equalSchedule,
  installmentImpact,
  linkedInstallmentTxnIds,
  type InstallmentsState,
} from "@masroof/domain/installments";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Cycle, Piasters } from "@masroof/domain/types";
import { isRealDate } from "../lib/today";
import {
  insertChannelAwareTxnsInTransaction,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { buildSnapshot } from "./ledger";
import { linkedExpenseIds } from "./debt-state";
import {
  InstallmentConflictError,
  InstallmentNotFoundError,
  InstallmentValidationError,
  ORIGIN_COLUMN,
  ORIGIN_TABLE,
} from "./installments";

/**
 * Moving one Fixed Cost into an installment plan.
 *
 * A purchase or a debt the user tracked as a monthly bill becomes a finite plan with a finish
 * line. The move retires that one cost from the current Pay Cycle onward and activates exactly
 * one plan in the same operation: the plan's rows start reserving where the cost used to, so the
 * money the user set aside for it is still set aside.
 *
 * The move is one-way. The cost row is gone and only an immutable retirement record is left, so a
 * later cancellation of the plan never brings the old cost back, and a cycle that closed before
 * the move keeps the reserve it had.
 */

export { InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError };

/** The most payments one plan can have. */
const MAX_PAYMENTS = 600;

/**
 * The table the retired costs are recorded in.
 *
 * It is added by hand (ADR 0015), so the path that writes it asks the catalog first: nothing is
 * retired and no plan is activated before the table is there.
 */
const RETIREMENT_TABLE = "fixed_item_retirements";
const RETIREMENT_COLUMN = "retired_at";

/**
 * How the current-cycle due is settled when the user moves a cost into a plan.
 *
 * - "link": the user already recorded the payment; that expense pays the due. The channel is not
 *   charged again.
 * - "record": the user paid the due but never recorded it; the move records it once, with the
 *   channel and the date it was paid on.
 *
 * Neither: the due stays unpaid and keeps its scheduled date.
 */
export type MovePaymentInput =
  | { mode: "link"; transactionId: number }
  | { mode: "record"; amount: Piasters; date: string; spendingChannelId?: number | null };

export type MoveFixedItemInput = {
  /** The plan's name; the cost's own name by default. */
  name?: string;
  /** The plan's category; the cost's own category by default. */
  categoryId?: number;
  /** The regular amount in piastres; the cost's expected amount by default. */
  monthlyAmount?: Piasters;
  /** The first due date of the plan. */
  nextDueDate: string;
  /** How many payments are still to come. */
  paymentsRemaining: number;
  /** The payments made before tracking began: a baseline, never a row and never an expense. */
  priorCount?: number | null;
  priorAmount?: Piasters | null;
  priorLastPaidDate?: string | null;
  notes?: string | null;
  /** How the current-cycle due is settled; absent leaves it unpaid on its scheduled date. */
  payment?: MovePaymentInput | null;
  /**
   * The key that makes a retried move safe: one move per request.
   *
   * The preview does not need it; the move does, and refuses without one.
   */
  requestId?: string;
  /** The cost's facts as the user saw them: a cost that changed under the form is a stale request. */
  expected?: { name?: string; categoryId?: number; expectedAmount?: Piasters } | null;
};

/** One expense the user can link to the current-cycle due, with what the picker shows. */
export type MoveLinkableExpense = {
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
  /** The expense fits what the due still owes. */
  fits: boolean;
};

/** What the move would create, and what it would do to the budget. Nothing is written. */
export type MovePreview = {
  fixedItemId: number;
  name: string;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  /** The cost's own expected amount: what it reserves every month. */
  expectedAmount: Piasters;
  today: string;
  cycle: Cycle;
  /** The plan the move would create. */
  plan: {
    name: string;
    categoryId: number;
    monthlyAmount: Piasters;
    nextDueDate: string;
    paymentsRemaining: number;
    rows: { dueDate: string; plannedAmount: Piasters }[];
  };
  /** The whole fixed reserve of this Pay Cycle, before and after the move. */
  fixedTotalBefore: Piasters;
  fixedTotalAfter: Piasters;
  /** The whole installment reserve of this Pay Cycle, before and after the move. */
  installmentTotalBefore: Piasters;
  installmentTotalAfter: Piasters;
  /** The new plan's own reserve in this Pay Cycle. */
  planReserve: Piasters;
  /** What the cost's category spent in this cycle: the shared-category difference. */
  categorySpent: Piasters;
  /** The due that falls in this cycle, and what it still owes. */
  currentDue: { dueDate: string; amount: Piasters; unpaid: Piasters } | null;
  /** The expenses the user can link to the current-cycle due. */
  linkable: MoveLinkableExpense[];
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment" | "fixed" | "variable">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment" | "fixed" | "variable">;
  defaultChannelId: number | null;
};

/** What the move did. */
export type MoveResult = {
  planId: number;
  fixedItemId: number;
  requestId: string;
  /** The move ran before with this request: nothing was written this time. */
  replayed: boolean;
  /** The payment that settled the current-cycle due, when there was one. */
  paymentId: number | null;
  transactionId: number | null;
};

/** The plan the move creates, with the dated rows it reserves. */
type MovePlan = {
  name: string;
  categoryId: number;
  monthlyAmount: Piasters;
  nextDueDate: string;
  paymentsRemaining: number;
  anchorDay: number;
  rows: { dueDate: string; plannedAmount: Piasters }[];
};

/** The payment that settles the current-cycle due, as the move sees it. */
type ResolvedPayment = {
  mode: "link" | "record";
  amount: Piasters;
  date: string;
  /** The expense the link points at; null when the move records the payment itself. */
  transactionId: number | null;
  spendingChannelId: number | null;
  categoryId: number;
};

/** The cost the user wants to move, or null when it is not this user's. */
async function findCost(db: Db, userId: number, id: number): Promise<FixedItem | null> {
  const items = await listFixedItems(db, userId);
  return items.find((item) => item.id === id) ?? null;
}

/**
 * The plan the move creates: the cost's own facts, with the dates and the count the user confirms.
 *
 * The rows are the equal ones the plan starts from: one dated row per remaining payment, from the
 * next due date. The user can change the schedule afterwards, in the Daftar.
 *
 * The first due date has to fall in the cycle the move happens in or later: a plan that starts
 * before this cycle would put a reserve into a cycle that already closed, and that cycle's
 * figures are not the user's to change.
 */
async function buildMovePlan(
  db: Db,
  userId: number,
  cost: FixedItem,
  input: MoveFixedItemInput,
  cycle: Cycle,
): Promise<MovePlan> {
  const name = (input.name ?? cost.name).trim();
  if (!name) throw new InstallmentValidationError("name is required");
  if (name.length > 60) throw new InstallmentValidationError("name is too long");
  const categories = await getCategories(db, userId);
  const categoryId = input.categoryId ?? cost.categoryId;
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category || category.kind !== "expense") {
    throw new InstallmentValidationError("installments need an expense category");
  }
  if (category.archived) throw new InstallmentValidationError("category is archived");
  const monthlyAmount = input.monthlyAmount ?? cost.expectedAmount;
  if (!Number.isSafeInteger(monthlyAmount) || monthlyAmount <= 0) {
    throw new InstallmentValidationError("monthly amount must be positive");
  }
  if (!isRealDate(input.nextDueDate)) throw new InstallmentValidationError("next due date must be a real date");
  if (input.nextDueDate < cycle.start) {
    throw new InstallmentValidationError("the first payment cannot fall before this Pay Cycle");
  }
  const count = input.paymentsRemaining;
  if (!Number.isInteger(count) || count < 1 || count > MAX_PAYMENTS) {
    throw new InstallmentValidationError("payments remaining must be between 1 and 600");
  }
  if (input.priorCount !== undefined && input.priorCount !== null) {
    if (!Number.isInteger(input.priorCount) || input.priorCount < 0) {
      throw new InstallmentValidationError("prior count must be zero or more");
    }
  }
  if (input.priorAmount !== undefined && input.priorAmount !== null) {
    if (!Number.isSafeInteger(input.priorAmount) || input.priorAmount < 0) {
      throw new InstallmentValidationError("prior amount must be zero or more");
    }
  }
  if (input.priorLastPaidDate != null && !isRealDate(input.priorLastPaidDate)) {
    throw new InstallmentValidationError("prior last paid date must be a real date");
  }
  return {
    name,
    categoryId: category.id,
    monthlyAmount,
    nextDueDate: input.nextDueDate,
    paymentsRemaining: count,
    anchorDay: Number(input.nextDueDate.slice(8, 10)),
    rows: equalSchedule(input.nextDueDate, count, monthlyAmount),
  };
}

/**
 * The due that falls in this Pay Cycle: the plan's first payment, when it is due by the cycle's end.
 *
 * It is null when the plan's first payment falls in a later cycle: nothing of the plan is due yet,
 * so there is nothing to settle.
 */
function currentCycleDue(plan: MovePlan, cycle: Cycle): { dueDate: string; amount: Piasters } | null {
  const first = plan.rows[0];
  if (!first || first.dueDate > cycle.end) return null;
  return { dueDate: first.dueDate, amount: first.plannedAmount };
}

/**
 * The payment the user chose, checked against the due it settles.
 *
 * A linked expense keeps its own fields: it is the user's own record, so it has to be one of
 * theirs, it has to be an expense of this cycle up to today, it cannot pay two installments, and it
 * has to fit what the due still owes. A deleted expense is not there any more, and an expense that
 * already paid a plan off is a payoff: it cannot pay an installment as well.
 *
 * A recorded payment is the actual payment of this cycle: it has to fit the same remainder, and it
 * cannot be dated before the cycle started or after today.
 */
async function resolvePayment(
  db: Db,
  userId: number,
  plan: MovePlan,
  cycle: Cycle,
  today: string,
  payment: MovePaymentInput | null | undefined,
  unpaid: Piasters,
): Promise<ResolvedPayment | null> {
  if (!payment) return null;
  if (payment.mode === "link") {
    const expense = await getTxn(db, userId, payment.transactionId);
    if (!expense || expense.type !== "expense") throw new InstallmentNotFoundError("the expense is not the user's");
    if (expense.date < cycle.start || expense.date > today) {
      throw new InstallmentValidationError("this expense is not from the current Pay Cycle");
    }
    if ((await db.listStatements(userId)).some(bill => bill.payment?.transactionId === expense.id)) {
      throw new InstallmentConflictError("this expense already pays a statement");
    }
    if (await db.getInstallmentSettlementByTransaction(userId, expense.id)) {
      throw new InstallmentConflictError("this expense already paid an installment plan off");
    }
    if (await db.getInstallmentPaymentByTransaction(userId, expense.id)) {
      throw new InstallmentConflictError("this expense already pays an installment");
    }
    if (await db.getPersonalDebtRepaymentByTransaction(userId, expense.id)) {
      throw new InstallmentConflictError("this expense already pays a debt");
    }
    if (expense.amount > unpaid) {
      throw new InstallmentValidationError("this expense is more than the installment's unpaid amount");
    }
    return {
      mode: "link",
      amount: expense.amount,
      date: expense.date,
      transactionId: expense.id,
      spendingChannelId: expense.spendingChannelId ?? null,
      categoryId: expense.categoryId,
    };
  }
  if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
    throw new InstallmentValidationError("the payment amount must be positive");
  }
  if (payment.amount > unpaid) {
    throw new InstallmentValidationError("this payment is more than the installment's unpaid amount");
  }
  if (!isRealDate(payment.date)) throw new InstallmentValidationError("payment date must be a real date");
  if (payment.date > today) throw new InstallmentValidationError("payment date cannot be in the future");
  if (payment.date < cycle.start) {
    throw new InstallmentValidationError("the payment is not from the current Pay Cycle");
  }
  return {
    mode: "record",
    amount: payment.amount,
    date: payment.date,
    transactionId: null,
    spendingChannelId: payment.spendingChannelId ?? null,
    categoryId: plan.categoryId,
  };
}

/**
 * The state the budget would read after the move: the cost retired from this cycle, the new plan's
 * rows, and the payment that settles the current-cycle due.
 *
 * The synthetic row ids are negative, so they can never collide with a saved row. A linked payment
 * keeps the id of the expense it points at: that expense is already in the ledger, and the budget
 * leaves it out of the ordinary deductions only once the link is there.
 */
function afterState(
  snapshot: LedgerSnapshot,
  plan: MovePlan,
  payment: ResolvedPayment | null,
): InstallmentsState {
  const all = snapshot.installments;
  const rows = [
    ...(all?.rows ?? []),
    ...plan.rows.map((row, index) => ({
      id: -(index + 1),
      planId: -1,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      voided: false,
    })),
  ];
  const payments = [
    ...(all?.payments ?? []),
    ...(payment
      ? [{ scheduleId: -1, transactionId: payment.transactionId ?? -1, amount: payment.amount, date: payment.date }]
      : []),
  ];
  return {
    rows,
    payments,
    ...(all?.cancellations ? { cancellations: all.cancellations } : {}),
  };
}

/**
 * What the move would do, without writing anything: the plan it would create, the reserve it
 * takes over, and Safe-to-Spend before and after.
 *
 * The preview reads the same rows the Daftar reads, so the numbers it shows are the numbers the
 * budget will use.
 */
export async function previewFixedItemMove(
  db: Db,
  userId: number,
  fixedItemId: number,
  input: MoveFixedItemInput,
  today: string,
): Promise<MovePreview> {
  const cost = await findCost(db, userId, fixedItemId);
  if (!cost) throw new InstallmentNotFoundError();
  const user = await getUser(db, userId);
  const cycle = cycleFor(today, user.payDay);
  const plan = await buildMovePlan(db, userId, cost, input, cycle);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });
  const due = currentCycleDue(plan, cycle);
  if (input.payment && !due) {
    throw new InstallmentValidationError("no payment of this cycle to settle");
  }
  const payment = await resolvePayment(db, userId, plan, cycle, today, input.payment, due?.amount ?? 0);

  const before = safeToSpend(snapshot);
  const afterSnapshot = {
    ...snapshot,
    // The cost stops reserving from this cycle: the cycles that closed before it keep theirs.
    fixedItems: snapshot.fixedItems.map((item) =>
      item.id === fixedItemId ? { ...item, retiredFrom: cycle.start } : item,
    ),
    installments: afterState(snapshot, plan, payment),
  };
  const after = safeToSpend(afterSnapshot);
  const impactBefore = installmentImpact(snapshot.installments, cycle, today);
  const impactAfter = installmentImpact(afterSnapshot.installments, cycle, today);

  const categories = await getCategories(db, userId);
  const category = categories.find((candidate) => candidate.id === plan.categoryId);
  // What the cost's own category spent in this cycle: the spending the cost's reserve used to
  // cover, and that shows on its own once the cost is gone. It is the cost's category that matters
  // here, not the plan's: the cost's category is the one that loses its reserve.
  //
  // The expense the move links is left out: once it is linked it is paid for by the plan, not by
  // the category's own spending.
  const linked = linkedInstallmentTxnIds(snapshot.installments);
  const linkedExpense = payment?.mode === "link" ? payment.transactionId : null;
  const categorySpent = snapshot.current.txns
    .filter(
      (txn) =>
        txn.type === "expense" &&
        txn.categoryId === cost.categoryId &&
        !linked.has(txn.id) &&
        txn.id !== linkedExpense,
    )
    .reduce((sum, txn) => sum + txn.amount, 0);

  return {
    fixedItemId,
    name: cost.name,
    categoryId: plan.categoryId,
    categoryNameAr: category?.nameAr ?? "",
    categoryNameEn: category?.nameEn ?? "",
    expectedAmount: cost.expectedAmount,
    today,
    cycle,
    plan: {
      name: plan.name,
      categoryId: plan.categoryId,
      monthlyAmount: plan.monthlyAmount,
      nextDueDate: plan.nextDueDate,
      paymentsRemaining: plan.paymentsRemaining,
      rows: plan.rows,
    },
    fixedTotalBefore: fixedTotal(snapshot, snapshot.current.txns, cycle),
    fixedTotalAfter: fixedTotal(afterSnapshot, afterSnapshot.current.txns, cycle),
    // The reserve the installments hold in this cycle: a payment that settles a due replaces its
    // reserve, so a plan that is paid reserves nothing.
    installmentTotalBefore: impactBefore.reserve,
    installmentTotalAfter: impactAfter.reserve,
    planReserve: impactAfter.reserve - impactBefore.reserve,
    categorySpent,
    currentDue: due
      ? { dueDate: due.dueDate, amount: due.amount, unpaid: due.amount - (payment?.amount ?? 0) }
      : null,
    linkable: await linkableExpenses(db, userId, cycle, today, due?.amount ?? 0),
    safeToSpendBefore: {
      available: before.available,
      safePerDay: before.safePerDay,
      installment: before.installment,
      fixed: before.fixed,
      variable: before.variable,
    },
    safeToSpendAfter: {
      available: after.available,
      safePerDay: after.safePerDay,
      installment: after.installment,
      fixed: after.fixed,
      variable: after.variable,
    },
    defaultChannelId: await resolveDefaultChannel(db, userId),
  };
}

/**
 * The expenses the user can link to the current-cycle due: their own live expenses of this cycle
 * that no installment pays yet.
 *
 * Nothing is matched automatically: the list says what fits what the due still owes, and the user
 * picks the expense. An expense dated after today is not offered: a payment cannot be made for a
 * day that has not come.
 */
async function linkableExpenses(
  db: Db,
  userId: number,
  cycle: Cycle,
  today: string,
  unpaid: Piasters,
): Promise<MoveLinkableExpense[]> {
  if (unpaid <= 0) return [];
  const [txns, categories, channels, links] = await Promise.all([
    listTxns(db, userId, cycle.start, cycle.end),
    getCategories(db, userId),
    db.listSpendingChannels(userId, true),
    // An expense pays one thing at a time: an installment, a payoff or a debt.
    linkedExpenseIds(db, userId),
  ]);
  const linked = links;
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const channelById = new Map(channels.map((channel) => [channel.id, channel.kindName]));
  return txns
    .filter((txn) => txn.type === "expense" && !linked.has(txn.id) && txn.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map((txn) => {
      const category = categoryById.get(txn.categoryId);
      const channelId = txn.spendingChannelId ?? null;
      return {
        id: txn.id,
        date: txn.date,
        amount: txn.amount,
        categoryId: txn.categoryId,
        categoryNameAr: category?.nameAr ?? "",
        categoryNameEn: category?.nameEn ?? "",
        spendingChannelId: channelId,
        channelName: channelId === null ? null : channelById.get(channelId) ?? null,
        merchantNorm: txn.merchantNorm,
        note: txn.note,
        fits: txn.amount <= unpaid,
      };
    });
}

/**
 * Moves one Fixed Cost into an installment plan, in one operation.
 *
 * The cost is retired from the current Pay Cycle onward, exactly one plan is activated, and the
 * current-cycle due is settled the way the user asked: linked to an expense they already recorded,
 * or recorded once here. Everything commits together or not at all: a move that fails leaves the
 * cost and the plan exactly as they were.
 *
 * The request key makes a retried move safe: the same key returns the first move's result instead
 * of moving a second time. A competing request for the same cost finds the cost gone and is
 * refused, so there is never a second plan.
 */
export async function moveFixedItemToInstallments(
  db: Db,
  userId: number,
  fixedItemId: number,
  input: MoveFixedItemInput,
  today: string,
): Promise<MoveResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!input.requestId || input.requestId.length > 100) {
      throw new InstallmentValidationError("the request key is missing");
    }
    // The retirement record is what keeps the cost's history, so the move asks the catalog first:
    // without the table the cost is never retired and no plan is activated.
    if (!(await tx.columnExists(RETIREMENT_TABLE, RETIREMENT_COLUMN))) {
      throw new InstallmentValidationError("moving a fixed cost into installments is not available yet");
    }
    // The same request twice: the first move's result, and nothing written this time.
    const replay = await findFixedItemRetirementByRequest(tx, userId, input.requestId);
    if (replay) {
      // The key belongs to one move: a key used for another cost is a collision, not a replay.
      if (replay.fixedItemId !== fixedItemId) {
        throw new InstallmentConflictError("this request key was already used for another move");
      }
      return {
        planId: replay.planId,
        fixedItemId: replay.fixedItemId,
        requestId: input.requestId,
        replayed: true,
        paymentId: null,
        transactionId: null,
      };
    }

    const cost = await findCost(tx, userId, fixedItemId);
    if (!cost) throw new InstallmentNotFoundError();
    // The cost the user saw is not the cost that is there: the form is stale.
    if (input.expected) {
      if (input.expected.name !== undefined && input.expected.name !== cost.name) {
        throw new InstallmentConflictError("the fixed cost changed while you were editing");
      }
      if (input.expected.categoryId !== undefined && input.expected.categoryId !== cost.categoryId) {
        throw new InstallmentConflictError("the fixed cost changed while you were editing");
      }
      if (input.expected.expectedAmount !== undefined && input.expected.expectedAmount !== cost.expectedAmount) {
        throw new InstallmentConflictError("the fixed cost changed while you were editing");
      }
    }

    const user = await getUser(tx, userId);
    const cycle = cycleFor(today, user.payDay);
    const plan = await buildMovePlan(tx, userId, cost, input, cycle);
    const due = currentCycleDue(plan, cycle);
    if (input.payment && !due) {
      throw new InstallmentValidationError("no payment of this cycle to settle");
    }
    const payment = await resolvePayment(tx, userId, plan, cycle, today, input.payment, due?.amount ?? 0);
    // The payment's own batch: a batch that is already there belongs to another move.
    if (payment?.mode === "record") {
      const batchId = `move:${input.requestId}`;
      if (await batchExists(tx, userId, batchId)) {
        throw new InstallmentValidationError("batch already used");
      }
    }

    // One plan, activated in the same operation as the retirement.
    const planId = await insertInstallmentPlan(tx, userId, {
      name: plan.name,
      categoryId: plan.categoryId,
      monthlyAmount: plan.monthlyAmount,
      frequency: "monthly",
      anchorDay: plan.anchorDay,
      nextDueDate: plan.nextDueDate,
      provider: null,
      purchaseDate: null,
      cashPrice: null,
      financedAmount: null,
      downPaymentAmount: null,
      downPaymentDate: null,
      priorCount: input.priorCount ?? null,
      priorAmount: input.priorAmount ?? null,
      priorLastPaidDate: input.priorLastPaidDate ?? null,
      notes: input.notes ?? null,
    });
    await insertScheduledInstallments(
      tx,
      userId,
      planId,
      plan.rows.map((row, index) => ({
        planId,
        sequence: index + 1,
        dueDate: row.dueDate,
        plannedAmount: row.plannedAmount,
        voidedAt: null,
      })),
    );

    // The current-cycle due, settled the way the user asked.
    let paymentId: number | null = null;
    let transactionId: number | null = null;
    if (payment) {
      const rows = await listScheduledInstallments(tx, userId, planId);
      const row = rows[0];
      if (!row) throw new InstallmentValidationError("the plan has no payment to settle");
      if (payment.mode === "link") {
        if (payment.transactionId === null) throw new InstallmentValidationError("the expense is missing");
        // A link records where its expense came from, so it needs the column that says it.
        if (!(await tx.columnExists(ORIGIN_TABLE, ORIGIN_COLUMN))) {
          throw new InstallmentValidationError("linking an expense is not available yet");
        }
        paymentId = await insertInstallmentPayment(tx, userId, {
          scheduleId: row.id,
          transactionId: payment.transactionId,
          amount: payment.amount,
          origin: "link",
        });
        transactionId = payment.transactionId;
      } else {
        const batchId = `move:${input.requestId}`;
        const [saved] = await insertChannelAwareTxnsInTransaction(
          tx,
          userId,
          batchId,
          [
            {
              date: payment.date,
              amount: payment.amount,
              type: "expense",
              categoryId: payment.categoryId,
              spendingChannelId: payment.spendingChannelId,
              merchantNorm: normalizeMerchant(plan.name),
              note: "",
              source: "form",
            },
          ],
          today,
        );
        if (saved === undefined) throw new Error("the payment expense was not saved");
        transactionId = saved;
        paymentId = await insertInstallmentPayment(tx, userId, {
          scheduleId: row.id,
          transactionId: saved,
          amount: payment.amount,
        });
      }
    }

    // The cost is retired from this cycle onward; the record keeps its history.
    const deleted = await deleteFixedItem(tx, userId, fixedItemId);
    if (!deleted) throw new InstallmentConflictError("the fixed cost changed while you were editing");
    await insertFixedItemRetirement(tx, userId, {
      fixedItemId,
      name: cost.name,
      categoryId: cost.categoryId,
      expectedAmount: cost.expectedAmount,
      retiredAt: today,
      retiredFrom: cycle.start,
      planId,
      requestId: input.requestId,
    });

    return { planId, fixedItemId, requestId: input.requestId, replayed: false, paymentId, transactionId };
  });
}

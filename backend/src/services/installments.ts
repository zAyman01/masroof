import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import {
  batchExists,
  ensureSalary,
  getInstallmentPlan,
  getUser,
  insertInstallmentPayment,
  insertInstallmentPlan,
  insertScheduledInstallments,
  listInstallmentPayments,
  listInstallmentPlans,
  listScheduledInstallments,
  type InstallmentPlan,
  type InstallmentPaymentRow,
  type ScheduledInstallment,
} from "../db/repo";
import { cycleFor } from "@masroof/domain/cycle";
import { safeToSpend, type SafeToSpend } from "@masroof/domain/formulas";
import {
  finishLine,
  generateInstallmentSchedule,
  installmentImpact,
  installmentRemaining,
  installmentRowStatus,
  nextUnpaidRow,
  paidByRow,
  unpaidPortion,
  type InstallmentsState,
  type InstallmentRowStatus,
} from "@masroof/domain/installments";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Category, Cycle, Piasters } from "@masroof/domain/types";
import {
  assertNonNegativeCycles,
  insertChannelAwareTxnsInTransaction,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { buildSnapshot } from "./ledger";
import { toInstallmentsState } from "./installment-state";

/** A plan problem the user can fix by changing the form: the route answers 400. */
export class InstallmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallmentValidationError";
  }
}

/** A plan, row or payment that does not exist or is not this user's: the route answers 404. */
export class InstallmentNotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "InstallmentNotFoundError";
  }
}

export const MAX_INSTALLMENTS = 600;

export type InstallmentRowView = {
  id: number;
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  paidAmount: Piasters;
  status: InstallmentRowStatus;
  voided: boolean;
};

export type InstallmentPlanView = InstallmentPlan & {
  remainingAmount: Piasters;
  remainingCount: number;
  /** Non-voided rows. */
  totalCount: number;
  paidCount: number;
  nextDue: { rowId: number; dueDate: string; amount: Piasters } | null;
  lastDueDate: string | null;
  overdue: boolean;
  completed: boolean;
  rows: InstallmentRowView[];
};

export type DaftarView = {
  today: string;
  cycle: Cycle;
  /** Unpaid current and overdue dues reserved in this Pay Cycle. */
  reservedThisCycle: Piasters;
  /** Linked installment payments dated in this Pay Cycle. */
  paidThisCycle: Piasters;
  nextDue: { planId: number; planName: string; rowId: number; dueDate: string; amount: Piasters } | null;
  plans: InstallmentPlanView[];
};

export type NewInstallmentPlanInput = {
  name: string;
  /** Defaults to the first active expense category. */
  categoryId?: number;
  monthlyAmount: Piasters;
  nextDueDate: string;
  paymentsRemaining: number;
};

function rowViews(rows: ScheduledInstallment[], paid: Map<number, Piasters>): InstallmentRowView[] {
  return rows.map((row) => ({
    id: row.id,
    sequence: row.sequence,
    dueDate: row.dueDate,
    plannedAmount: row.plannedAmount,
    paidAmount: paid.get(row.id) ?? 0,
    status: installmentRowStatus(row.plannedAmount, paid.get(row.id) ?? 0),
    voided: row.voidedAt !== null,
  }));
}

function planView(plan: InstallmentPlan, rows: ScheduledInstallment[], payments: InstallmentPaymentRow[], today: string): InstallmentPlanView {
  const state = toInstallmentsState(rows, payments);
  const paid = paidByRow(state.payments);
  const remaining = installmentRemaining(state.rows, state.payments);
  const live = state.rows.filter((row) => !row.voided);
  const target = nextUnpaidRow(state.rows, state.payments);
  return {
    ...plan,
    remainingAmount: remaining.amount,
    remainingCount: remaining.count,
    totalCount: live.length,
    paidCount: live.filter((row) => (paid.get(row.id) ?? 0) >= row.plannedAmount).length,
    nextDue: target
      ? { rowId: target.id, dueDate: target.dueDate, amount: unpaidPortion(target.plannedAmount, paid.get(target.id) ?? 0) }
      : null,
    lastDueDate: finishLine(state.rows),
    overdue: target !== null && target.dueDate < today,
    completed: live.length > 0 && remaining.count === 0,
    rows: rowViews(rows, paid),
  };
}

/** Active plans by next due date, then completed ones, for the Daftar. */
function sortPlans(plans: InstallmentPlanView[]): InstallmentPlanView[] {
  return [...plans].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const aDue = a.nextDue?.dueDate ?? "9999-12-31";
    const bDue = b.nextDue?.dueDate ?? "9999-12-31";
    return aDue.localeCompare(bDue) || a.id - b.id;
  });
}

/** Everything the Daftar and Home summary need at `today`. */
export async function listDaftar(db: Db, userId: number, today: string): Promise<DaftarView> {
  const [user, plans, rows, payments] = await Promise.all([
    getUser(db, userId),
    listInstallmentPlans(db, userId),
    listScheduledInstallments(db, userId),
    listInstallmentPayments(db, userId),
  ]);
  const cycle = cycleFor(today, user.payDay);
  const impact = installmentImpact(toInstallmentsState(rows, payments), cycle, today);
  const planIdByRow = new Map(rows.map((row) => [row.id, row.planId]));
  const rowsByPlan = new Map<number, ScheduledInstallment[]>();
  for (const row of rows) {
    const list = rowsByPlan.get(row.planId) ?? [];
    list.push(row);
    rowsByPlan.set(row.planId, list);
  }
  const paymentsByPlan = new Map<number, InstallmentPaymentRow[]>();
  for (const payment of payments) {
    const planId = planIdByRow.get(payment.scheduleId);
    if (planId === undefined) continue;
    const list = paymentsByPlan.get(planId) ?? [];
    list.push(payment);
    paymentsByPlan.set(planId, list);
  }
  const views = sortPlans(
    plans.map((plan) => planView(plan, rowsByPlan.get(plan.id) ?? [], paymentsByPlan.get(plan.id) ?? [], today)),
  );
  const next = views.find((plan) => plan.nextDue !== null);
  return {
    today,
    cycle,
    reservedThisCycle: impact.reserve,
    paidThisCycle: impact.actual,
    nextDue: next?.nextDue
      ? { planId: next.id, planName: next.name, ...next.nextDue }
      : null,
    plans: views,
  };
}

/** An expense category of this profile: the named one, or the first active one. */
async function expenseCategory(db: Db, userId: number, categoryId?: number): Promise<Category> {
  const categories = await getCategories(db, userId);
  if (categoryId === undefined) {
    const first = categories.find((candidate) => candidate.kind === "expense" && !candidate.archived);
    if (!first) throw new InstallmentValidationError("installments need an expense category");
    return first;
  }
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category || category.kind !== "expense") throw new InstallmentValidationError("installments need an expense category");
  if (category.archived) throw new InstallmentValidationError("category is archived");
  return category;
}

/**
 * Saves a plan and its forward schedule: one dated row per remaining payment from the next due
 * date, even when overdue. Prior progress creates no extra rows or expenses.
 */
export async function createInstallmentPlan(
  db: Db,
  userId: number,
  today: string,
  input: NewInstallmentPlanInput,
): Promise<InstallmentPlanView> {
  if (!Number.isSafeInteger(input.monthlyAmount) || input.monthlyAmount <= 0) {
    throw new InstallmentValidationError("monthly amount must be positive");
  }
  if (!Number.isInteger(input.paymentsRemaining) || input.paymentsRemaining < 1 || input.paymentsRemaining > MAX_INSTALLMENTS) {
    throw new InstallmentValidationError("payments remaining must be between 1 and 600");
  }
  const category = await expenseCategory(db, userId, input.categoryId);
  const anchorDay = Number(input.nextDueDate.slice(8, 10));
  const dates = generateInstallmentSchedule(input.nextDueDate, input.paymentsRemaining, anchorDay);

  return db.transaction(async (tx) => {
    const planId = await insertInstallmentPlan(tx, userId, {
      name: input.name,
      categoryId: category.id,
      monthlyAmount: input.monthlyAmount,
      frequency: "monthly",
      anchorDay,
      nextDueDate: input.nextDueDate,
      provider: null,
      purchaseDate: null,
      cashPrice: null,
      financedAmount: null,
      downPaymentAmount: null,
      downPaymentDate: null,
      priorCount: null,
      priorAmount: null,
      priorLastPaidDate: null,
      notes: null,
    });
    await insertScheduledInstallments(
      tx,
      userId,
      planId,
      dates.map((dueDate, index) => ({
        planId,
        sequence: index + 1,
        dueDate,
        plannedAmount: input.monthlyAmount,
        voidedAt: null,
      })),
    );
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    return planView(plan, await listScheduledInstallments(tx, userId, planId), [], today);
  });
}

type PlanState = {
  state: InstallmentsState;
  target: { id: number; dueDate: string; plannedAmount: Piasters };
  paidAmount: Piasters;
  unpaid: Piasters;
};

/** The plan with its rows and live payment state, and the row a payment would target. */
async function loadPlanState(db: Db, userId: number, plan: InstallmentPlan, rowId?: number): Promise<PlanState> {
  const [rows, payments] = await Promise.all([
    listScheduledInstallments(db, userId, plan.id),
    listInstallmentPayments(db, userId, plan.id),
  ]);
  const state = toInstallmentsState(rows, payments);
  const paid = paidByRow(state.payments);
  const target = rowId === undefined ? nextUnpaidRow(state.rows, state.payments) : rows.find((row) => row.id === rowId && row.voidedAt === null) ?? null;
  if (!target) throw new InstallmentValidationError("no unpaid installment");
  const paidAmount = paid.get(target.id) ?? 0;
  const unpaid = unpaidPortion(target.plannedAmount, paidAmount);
  if (unpaid <= 0) throw new InstallmentValidationError("installment is already settled");
  return { state, target, paidAmount, unpaid };
}

function validatePayment(input: PreviewPaymentInput, unpaid: Piasters, today: string) {
  if (input.date > today) throw new InstallmentValidationError("payment date cannot be in the future");
  if (input.amount !== undefined && input.amount !== unpaid) {
    throw new InstallmentValidationError("pay the full unpaid remainder of this installment");
  }
}

export type PreviewPaymentInput = { rowId?: number; amount?: Piasters; date: string; categoryId?: number };
export type PaymentPreview = {
  planId: number;
  planName: string;
  rowId: number;
  dueDate: string;
  date: string;
  cycle: Cycle;
  inCurrentCycle: boolean;
  amount: Piasters;
  unpaidBefore: Piasters;
  rowStatusAfter: InstallmentRowStatus;
  remainingAmountBefore: Piasters;
  remainingAmountAfter: Piasters;
  reserveBefore: Piasters;
  reserveAfter: Piasters;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

/** Negative, so it can never collide with a saved transaction id; only used for the preview snapshot. */
const PREVIEW_TXN_ID = -1;

/**
 * What a payment would do, without writing anything: the row's status, the plan's remaining amount,
 * the affected cycle's reserve, and Safe-to-Spend before and after.
 */
export async function previewInstallmentPayment(
  db: Db,
  userId: number,
  planId: number,
  input: PreviewPaymentInput,
  today: string,
): Promise<PaymentPreview> {
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  const loaded = await loadPlanState(db, userId, plan, input.rowId);
  validatePayment(input, loaded.unpaid, today);
  const amount = loaded.unpaid;

  const categoryId = input.categoryId ?? plan.categoryId;
  await expenseCategory(db, userId, categoryId);
  const user = await getUser(db, userId);
  const cycle = cycleFor(input.date, user.payDay);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });

  // Linked expenses enter the budget only through installmentImpact.
  const all = snapshot.installments ?? loaded.state;
  const afterState: InstallmentsState = {
    rows: all.rows,
    payments: [
      ...all.payments,
      { scheduleId: loaded.target.id, transactionId: PREVIEW_TXN_ID, amount, date: input.date },
    ],
  };
  const before = safeToSpend(snapshot);
  const after = safeToSpend({ ...snapshot, installments: afterState });
  const remainingBefore = installmentRemaining(loaded.state.rows, loaded.state.payments).amount;
  const remainingAfter = remainingBefore - amount;
  const impactBefore = installmentImpact(all, cycle, today);
  const impactAfter = installmentImpact(afterState, cycle, today);

  return {
    planId,
    planName: plan.name,
    rowId: loaded.target.id,
    dueDate: loaded.target.dueDate,
    date: input.date,
    cycle,
    inCurrentCycle: cycle.start === snapshot.current.cycle.start,
    amount,
    unpaidBefore: loaded.unpaid,
    rowStatusAfter: installmentRowStatus(loaded.target.plannedAmount, loaded.paidAmount + amount),
    remainingAmountBefore: remainingBefore,
    remainingAmountAfter: remainingAfter,
    reserveBefore: impactBefore.reserve,
    reserveAfter: impactAfter.reserve,
    safeToSpendBefore: { available: before.available, safePerDay: before.safePerDay, installment: before.installment },
    safeToSpendAfter: { available: after.available, safePerDay: after.safePerDay, installment: after.installment },
    defaultCategoryId: plan.categoryId,
    defaultChannelId: await resolveDefaultChannel(db, userId),
  };
}

export type PayInstallmentInput = {
  rowId?: number;
  amount: Piasters;
  date: string;
  categoryId?: number;
  spendingChannelId?: number | null;
  batchId: string;
};

export type PayInstallmentResult = {
  paymentId: number;
  transactionId: number;
  planId: number;
  rowId: number;
  amount: Piasters;
  date: string;
  replayed: boolean;
};

/**
 * Records one Ledger expense linked to one schedule row, inside the channel-ledger transaction:
 * the expense, the link, the channel movement and the budget validation commit together or not
 * at all. Idempotent per `batchId`: a replayed Confirm returns the first call's payment.
 */
export async function payInstallment(
  db: Db,
  userId: number,
  planId: number,
  input: PayInstallmentInput,
  today: string,
): Promise<PayInstallmentResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    if (input.batchId.startsWith("salary:")) throw new InstallmentValidationError("reserved batch id");
    const categoryId = input.categoryId ?? plan.categoryId;
    const replay = await batchExists(tx, userId, input.batchId);
    const loaded = replay ? null : await loadPlanState(tx, userId, plan, input.rowId);
    if (loaded) {
      validatePayment(input, loaded.unpaid, today);
      await expenseCategory(tx, userId, categoryId);
      const user = await getUser(tx, userId);
      await ensureSalary(tx, userId, cycleFor(today, user.payDay), { user });
    }
    const [transactionId] = await insertChannelAwareTxnsInTransaction(tx, userId, input.batchId, [
      {
        date: input.date,
        amount: input.amount,
        type: "expense",
        categoryId,
        spendingChannelId: input.spendingChannelId ?? null,
        merchantNorm: normalizeMerchant(plan.name),
        note: "",
        source: "form",
      },
    ], today);
    if (transactionId === undefined) throw new Error("payment expense was not saved");

    if (!loaded) {
      const payments = await listInstallmentPayments(tx, userId, planId);
      const existing = payments.find((payment) => payment.transactionId === transactionId);
      const expense = await tx.getTxnChannelState(userId, transactionId);
      if (
        !existing || !expense || existing.txnDeletedAt !== null ||
        (input.spendingChannelId != null && input.spendingChannelId !== expense.spendingChannelId) ||
        (input.rowId !== undefined && input.rowId !== existing.scheduleId) ||
        input.amount !== existing.amount || input.date !== existing.date
      ) {
        throw new InstallmentValidationError("batch already used");
      }
      return {
        paymentId: existing.id,
        transactionId,
        planId,
        rowId: existing.scheduleId,
        amount: existing.amount,
        date: existing.date,
        replayed: true,
      };
    }
    const rowId = loaded.target.id;
    const paymentId = await insertInstallmentPayment(tx, userId, { scheduleId: rowId, transactionId, amount: input.amount });
    return { paymentId, transactionId, planId, rowId, amount: input.amount, date: input.date, replayed: false };
  });
}

/**
 * Immediate Undo of a payment made from the plan: soft-deletes the expense, removes the link and
 * replays the channel cycles. The Ledger's own Undo later restores the expense as ordinary spending.
 */
export async function undoInstallmentPayment(db: Db, userId: number, paymentId: number, today: string): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const payment = await tx.getInstallmentPayment(userId, paymentId);
    if (!payment) return false;
    await tx.softDeleteTxn(userId, payment.transactionId);
    await tx.deleteInstallmentPayment(userId, paymentId);
    await assertNonNegativeCycles(tx, userId, [payment.date], today);
    return true;
  });
}

export type { InstallmentPlan, ScheduledInstallment, InstallmentPaymentRow };

import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import {
  batchExists,
  deleteScheduledInstallments,
  ensureSalary,
  getInstallmentPlan,
  getUser,
  insertInstallmentPayment,
  insertInstallmentPlan,
  insertScheduledInstallments,
  listInstallmentPayments,
  listInstallmentPlans,
  listScheduledInstallments,
  rewriteScheduledInstallments,
  updateInstallmentPlan as updateInstallmentPlanRow,
  type InstallmentPlan,
  type InstallmentPlanPatch,
  type InstallmentPaymentRow,
  type ScheduledInstallment,
} from "../db/repo";
import { cycleFor } from "@masroof/domain/cycle";
import { safeToSpend, type SafeToSpend } from "@masroof/domain/formulas";
import {
  equalSchedule,
  finishLine,
  installmentImpact,
  installmentRemaining,
  installmentRowStatus,
  nextUnpaidRow,
  paidByRow,
  type ScheduleEntry,
  unpaidPortion,
  type InstallmentsState,
  type InstallmentRowStatus,
} from "@masroof/domain/installments";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Category, Cycle, Piasters } from "@masroof/domain/types";
import { isRealDate } from "../lib/today";
import {
  assertNonNegativeCycles,
  insertChannelAwareTxnsInTransaction,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { buildSnapshot } from "./ledger";
import { InstallmentValidationError, linkedRowRoom, toInstallmentsState } from "./installment-state";
import type { InstallmentAttribution } from "./installment-state";

export { InstallmentValidationError };

/** A plan, row or payment that does not exist or is not this user's: the route answers 404. */
export class InstallmentNotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "InstallmentNotFoundError";
  }
}

/** The plan changed while the user was editing it: the route answers 409. */
export class InstallmentConflictError extends Error {
  constructor(message = "the plan changed while you were editing it") {
    super(message);
    this.name = "InstallmentConflictError";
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
  /** What the linked payments paid in all. */
  paidAmount: Piasters;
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
  paymentsRemaining?: number;
  /** The dated rows the user reviewed. The equal rows are generated when it is absent. */
  schedule?: ScheduleEntry[];
  provider?: string | null;
  purchaseDate?: string | null;
  cashPrice?: Piasters | null;
  financedAmount?: Piasters | null;
  downPaymentAmount?: Piasters | null;
  downPaymentDate?: string | null;
  priorCount?: number | null;
  priorAmount?: Piasters | null;
  priorLastPaidDate?: string | null;
  notes?: string | null;
};

const MAX_PROVIDER = 120;
const MAX_NOTES = 500;

/** An optional fact: absent leaves it alone, blank means unknown. */
function optionalText(value: string | null | undefined, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return null;
  if (trimmed.length > max) throw new InstallmentValidationError("this text is too long");
  return trimmed;
}

/** An optional amount: absent leaves it alone, blank means unknown. */
function optionalAmount(value: Piasters | null | undefined): Piasters | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new InstallmentValidationError("amount must be zero or more");
  return value;
}

/** An optional date: absent leaves it alone, blank means unknown. */
function optionalDate(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value.trim() === "") return null;
  if (!isRealDate(value)) throw new InstallmentValidationError("date must be a real YYYY-MM-DD date");
  return value;
}

/** The count of payments made before tracking: absent leaves it alone, blank means unknown. */
function optionalCount(value: number | null | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || value < 0) throw new InstallmentValidationError("count must be zero or more");
  return value;
}

/** The dated rows to save: the ones the user reviewed, or the equal rows from the next due date. */
function planSchedule(input: NewInstallmentPlanInput): ScheduleEntry[] {
  if (input.schedule === undefined) {
    const count = input.paymentsRemaining;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
      throw new InstallmentValidationError("payments remaining must be between 1 and 600");
    }
    return equalSchedule(input.nextDueDate, count, input.monthlyAmount);
  }
  const schedule = byDate(input.schedule);
  validateSchedule(schedule);
  const first = schedule[0];
  if (!first || first.dueDate !== input.nextDueDate) {
    throw new InstallmentValidationError("the first payment must fall on the next due date");
  }
  if (input.paymentsRemaining !== undefined && input.paymentsRemaining !== schedule.length) {
    throw new InstallmentValidationError("payments remaining does not match the schedule");
  }
  return schedule;
}

/** The rows in the order the Daftar reads them: by due date. */
function byDate<T extends { dueDate: string }>(rows: T[]): T[] {
  return rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.dueDate.localeCompare(b.row.dueDate) || a.index - b.index).map((entry) => entry.row);
}

/** The dated rows to save: real dates and positive amounts. */
function validateSchedule(schedule: ScheduleEntry[]): void {
  if (schedule.length === 0) throw new InstallmentValidationError("a plan needs at least one payment");
  if (schedule.length > MAX_INSTALLMENTS) {
    throw new InstallmentValidationError("a plan cannot have more than 600 payments");
  }
  for (const row of schedule) {
    if (!isRealDate(row.dueDate)) throw new InstallmentValidationError("payment date must be a real YYYY-MM-DD date");
    if (!Number.isSafeInteger(row.plannedAmount) || row.plannedAmount <= 0) {
      throw new InstallmentValidationError("payment amount must be positive");
    }
  }
}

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
    paidAmount: [...paid.values()].reduce((sum, amount) => sum + amount, 0),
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
  if (!input.name.trim()) {
    throw new InstallmentValidationError("name is required");
  }
  if (!isRealDate(input.nextDueDate)) {
    throw new InstallmentValidationError("next due date must be a real date");
  }
  const category = await expenseCategory(db, userId, input.categoryId);
  const schedule = planSchedule(input);
  const anchorDay = Number(input.nextDueDate.slice(8, 10));

  return db.transaction(async (tx) => {
    const planId = await insertInstallmentPlan(tx, userId, {
      name: input.name.trim(),
      categoryId: category.id,
      monthlyAmount: input.monthlyAmount,
      frequency: "monthly",
      anchorDay,
      nextDueDate: input.nextDueDate,
      provider: optionalText(input.provider, MAX_PROVIDER) ?? null,
      purchaseDate: optionalDate(input.purchaseDate) ?? null,
      cashPrice: optionalAmount(input.cashPrice) ?? null,
      financedAmount: optionalAmount(input.financedAmount) ?? null,
      downPaymentAmount: optionalAmount(input.downPaymentAmount) ?? null,
      downPaymentDate: optionalDate(input.downPaymentDate) ?? null,
      priorCount: optionalCount(input.priorCount) ?? null,
      priorAmount: optionalAmount(input.priorAmount) ?? null,
      priorLastPaidDate: optionalDate(input.priorLastPaidDate) ?? null,
      notes: optionalText(input.notes, MAX_NOTES) ?? null,
    });
    await insertScheduledInstallments(
      tx,
      userId,
      planId,
      schedule.map((row, index) => ({
        planId,
        sequence: index + 1,
        dueDate: row.dueDate,
        plannedAmount: row.plannedAmount,
        voidedAt: null,
      })),
    );
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    return planView(plan, await listScheduledInstallments(tx, userId, planId), [], today);
  });
}

/** One unpaid payment in a forward edit: its terms, and the stored row it keeps when it has one. */
export type ScheduleRowInput = { id?: number; dueDate: string; plannedAmount: Piasters };

export type UpdateInstallmentPlanInput = {
  name?: string;
  categoryId?: number;
  monthlyAmount?: Piasters;
  /** The day of the month the schedule follows. Short months clamp and later recover it. */
  anchorDay?: number;
  provider?: string | null;
  purchaseDate?: string | null;
  cashPrice?: Piasters | null;
  financedAmount?: Piasters | null;
  downPaymentAmount?: Piasters | null;
  downPaymentDate?: string | null;
  priorCount?: number | null;
  priorAmount?: Piasters | null;
  priorLastPaidDate?: string | null;
  notes?: string | null;
  /** The new terms of the plan's unpaid payments, in order. */
  schedule?: ScheduleRowInput[];
  /** The rows the user saw as paid. The edit is rejected when the plan changed under it. */
  paidRowIds?: number[];
};

/**
 * A forward edit of a plan: the facts the user changed and the new terms of the unpaid payments.
 *
 * A row with a payment keeps its terms and its links, settled or partly paid, even when the paid
 * rows are not next to each other. Only the unpaid rows follow the new schedule, so a linked
 * expense keeps its category and its amount. A plan whose payments are all settled is read-only.
 *
 * The edit takes the same per-user lock the payment path takes, so a payment that lands while the
 * user is editing is never overwritten: the stale rows are rejected and nothing is written.
 */
export async function updateInstallmentPlan(
  db: Db,
  userId: number,
  planId: number,
  input: UpdateInstallmentPlanInput,
  today: string,
): Promise<InstallmentPlanView> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    const rows = await listScheduledInstallments(tx, userId, planId);
    const payments = await listInstallmentPayments(tx, userId, planId);
    const paid = paidByRow(toInstallmentsState(rows, payments).payments);
    const preserved = rows.filter((row) => (paid.get(row.id) ?? 0) > 0);
    const editable = rows.filter((row) => (paid.get(row.id) ?? 0) === 0);
    if (editable.length === 0) throw new InstallmentValidationError("a settled plan is read-only");
    // The payments the user saw are not the payments the plan has now.
    if (input.paidRowIds !== undefined) {
      const seen = new Set(input.paidRowIds);
      const current = new Set(preserved.map((row) => row.id));
      if (seen.size !== current.size || [...current].some((id) => !seen.has(id))) {
        throw new InstallmentConflictError();
      }
    }

    const patch: InstallmentPlanPatch = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new InstallmentValidationError("name is required");
      patch.name = name;
    }
    if (input.categoryId !== undefined) patch.categoryId = (await expenseCategory(tx, userId, input.categoryId)).id;
    if (input.monthlyAmount !== undefined) {
      if (!Number.isSafeInteger(input.monthlyAmount) || input.monthlyAmount <= 0) {
        throw new InstallmentValidationError("monthly amount must be positive");
      }
      patch.monthlyAmount = input.monthlyAmount;
    }
    if (input.anchorDay !== undefined) {
      if (!Number.isInteger(input.anchorDay) || input.anchorDay < 1 || input.anchorDay > 31) {
        throw new InstallmentValidationError("anchor day must be a day of the month");
      }
      patch.anchorDay = input.anchorDay;
    }
    const provider = optionalText(input.provider, MAX_PROVIDER);
    if (provider !== undefined) patch.provider = provider;
    const purchaseDate = optionalDate(input.purchaseDate);
    if (purchaseDate !== undefined) patch.purchaseDate = purchaseDate;
    const cashPrice = optionalAmount(input.cashPrice);
    if (cashPrice !== undefined) patch.cashPrice = cashPrice;
    const financedAmount = optionalAmount(input.financedAmount);
    if (financedAmount !== undefined) patch.financedAmount = financedAmount;
    const downPaymentAmount = optionalAmount(input.downPaymentAmount);
    if (downPaymentAmount !== undefined) patch.downPaymentAmount = downPaymentAmount;
    const downPaymentDate = optionalDate(input.downPaymentDate);
    if (downPaymentDate !== undefined) patch.downPaymentDate = downPaymentDate;
    const priorCount = optionalCount(input.priorCount);
    if (priorCount !== undefined) patch.priorCount = priorCount;
    const priorAmount = optionalAmount(input.priorAmount);
    if (priorAmount !== undefined) patch.priorAmount = priorAmount;
    const priorLastPaidDate = optionalDate(input.priorLastPaidDate);
    if (priorLastPaidDate !== undefined) patch.priorLastPaidDate = priorLastPaidDate;
    const notes = optionalText(input.notes, MAX_NOTES);
    if (notes !== undefined) patch.notes = notes;

    const submitted = byDate(
      input.schedule ?? editable.map((row) => ({ id: row.id, dueDate: row.dueDate, plannedAmount: row.plannedAmount })),
    );
    validateSchedule(submitted.map((row) => ({ dueDate: row.dueDate, plannedAmount: row.plannedAmount })));
    const editableIds = new Set(editable.map((row) => row.id));
    const keptIds = new Set<number>();
    for (const row of submitted) {
      if (row.id === undefined) continue;
      if (!editableIds.has(row.id)) throw new InstallmentConflictError("a payment landed while you were editing");
      if (keptIds.has(row.id)) throw new InstallmentValidationError("a payment can appear once");
      keptIds.add(row.id);
    }

    if (Object.keys(patch).length > 0) {
      const changed = await updateInstallmentPlanRow(tx, userId, planId, patch);
      if (!changed) throw new InstallmentNotFoundError();
    }
    // The unpaid payments the user dropped.
    const removed = editable.filter((row) => !keptIds.has(row.id)).map((row) => row.id);
    if (removed.length > 0) await deleteScheduledInstallments(tx, userId, planId, removed);
    // The payments the user added: they are written with their own terms, so they only need their
    // place in the schedule.
    const added = submitted.filter((row) => row.id === undefined);
    if (added.length > 0) {
      const existing = await listScheduledInstallments(tx, userId, planId);
      let sequence = existing.reduce((max, row) => Math.max(max, row.sequence), 0);
      await insertScheduledInstallments(
        tx,
        userId,
        planId,
        added.map((row) => ({
          planId,
          sequence: ++sequence,
          dueDate: row.dueDate,
          plannedAmount: row.plannedAmount,
          voidedAt: null,
        })),
      );
    }

    const stored = await listScheduledInstallments(tx, userId, planId);
    const terms = new Map<number, { dueDate: string; plannedAmount: Piasters }>();
    for (const row of preserved) terms.set(row.id, { dueDate: row.dueDate, plannedAmount: row.plannedAmount });
    for (const row of submitted) {
      if (row.id !== undefined) terms.set(row.id, { dueDate: row.dueDate, plannedAmount: row.plannedAmount });
    }
    // The schedule reads in date order, so the rows are numbered that way. The added payments keep
    // the terms they were written with.
    const ordered = stored
      .map((row) => ({ row, terms: terms.get(row.id) ?? { dueDate: row.dueDate, plannedAmount: row.plannedAmount } }))
      .sort((a, b) => a.terms.dueDate.localeCompare(b.terms.dueDate) || a.row.sequence - b.row.sequence);
    await rewriteScheduledInstallments(
      tx,
      userId,
      planId,
      ordered.map((entry, index) => ({
        id: entry.row.id,
        dueDate: entry.terms.dueDate,
        plannedAmount: entry.terms.plannedAmount,
        sequence: index + 1,
      })),
    );
    // The plan's next due date follows the first payment still to pay.
    const after = toInstallmentsState(
      await listScheduledInstallments(tx, userId, planId),
      await listInstallmentPayments(tx, userId, planId),
    );
    const target = nextUnpaidRow(after.rows, after.payments);
    if (target) await updateInstallmentPlanRow(tx, userId, planId, { nextDueDate: target.dueDate });

    const updated = await getInstallmentPlan(tx, userId, planId);
    if (!updated) throw new InstallmentNotFoundError();
    return planView(
      updated,
      await listScheduledInstallments(tx, userId, planId),
      await listInstallmentPayments(tx, userId, planId),
      today,
    );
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

/**
 * The amount a payment takes: the row's unpaid remainder by default, or a positive part of it.
 *
 * A payment above the remainder is refused: it never spills into a later row and never becomes
 * credit. A row that is already settled takes no new payment.
 */
function validatePayment(input: PreviewPaymentInput, unpaid: Piasters, today: string): Piasters {
  if (input.date > today) throw new InstallmentValidationError("payment date cannot be in the future");
  if (input.amount === undefined) return unpaid;
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new InstallmentValidationError("the payment amount must be positive");
  }
  if (input.amount > unpaid) {
    throw new InstallmentValidationError("this payment is more than the installment's unpaid amount");
  }
  return input.amount;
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
  /** What the row still owes after this payment. */
  unpaidAfter: Piasters;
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
  const amount = validatePayment(input, loaded.unpaid, today);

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
    unpaidAfter: loaded.unpaid - amount,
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
    const amount = loaded ? validatePayment(input, loaded.unpaid, today) : input.amount;
    if (loaded) {
      await expenseCategory(tx, userId, categoryId);
      const user = await getUser(tx, userId);
      await ensureSalary(tx, userId, cycleFor(today, user.payDay), { user });
    }
    const [transactionId] = await insertChannelAwareTxnsInTransaction(tx, userId, input.batchId, [
      {
        date: input.date,
        amount,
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
    const paymentId = await insertInstallmentPayment(tx, userId, { scheduleId: rowId, transactionId, amount });
    return { paymentId, transactionId, planId, rowId, amount, date: input.date, replayed: false };
  });
}

/**
 * Which installment each linked expense pays: the expense id -> the plan and the row it settles.
 *
 * Only the links whose expense still exists count: a deleted expense is an ordinary one again.
 */
export async function installmentAttributions(db: Db, userId: number): Promise<Map<number, InstallmentAttribution>> {
  const [plans, rows, payments] = await Promise.all([
    listInstallmentPlans(db, userId),
    listScheduledInstallments(db, userId),
    listInstallmentPayments(db, userId),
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
  return out;
}

/**
 * Keeps a linked payment's allocation in step with its expense after an edit, and refuses an edit
 * that would push the row's total above what it plans to collect.
 *
 * The row's paid amount, the plan's remaining amount, its completion and the reserves all follow
 * the allocation, so a correction lands everywhere at once.
 */
export async function syncInstallmentPaymentAmount(
  tx: Db,
  userId: number,
  transactionId: number,
  amount: Piasters,
): Promise<void> {
  const room = await linkedRowRoom(tx, userId, transactionId);
  if (!room || room.amount === amount) return;
  if (room.paid + amount > room.plannedAmount) {
    throw new InstallmentValidationError("this payment is more than the installment it pays");
  }
  await tx.updateInstallmentPaymentAmount(userId, room.id, amount);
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

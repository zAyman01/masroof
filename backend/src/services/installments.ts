import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import {
  batchExists,
  closeInstallmentCancellation,
  deleteInstallmentPlan as deleteInstallmentPlanRow,
  deleteScheduledInstallments,
  deleteInstallmentSettlement,
  deleteInstallmentSettlementAllocations,
  ensureSalary,
  getInstallmentPlan,
  getInstallmentPaymentWithOrigin,
  getInstallmentSettlement,
  getInstallmentSettlementByTransaction,
  getTxn,
  getUser,
  insertInstallmentCancellation,
  insertInstallmentPayment,
  insertInstallmentPlan,
  insertInstallmentSettlement,
  insertInstallmentSettlementAllocations,
  insertScheduledInstallments,
  listInstallmentCancellations,
  listInstallmentPayments,
  listInstallmentPlans,
  listInstallmentSettlementAllocations,
  listInstallmentSettlements,
  listScheduledInstallments,
  listTxns,
  listTxnsByIds,
  rewriteScheduledInstallments,
  setScheduledInstallmentsVoided,
  updateInstallmentPlan as updateInstallmentPlanRow,
  type InstallmentCancellation,
  type InstallmentPlan,
  type InstallmentPlanPatch,
  type InstallmentPaymentRow,
  type InstallmentSettlement,
  type InstallmentSettlementAllocation,
  type ScheduledInstallment,
} from "../db/repo";
import { userCycle } from "@/db/income-plan";
import { addDays } from "@masroof/domain/cycle";
import type { Gameya, GameyaPayout } from "../db/types";
import { safeToSpend, type SafeToSpend } from "@masroof/domain/formulas";
import {
  equalSchedule,
  finishLine,
  installmentImpact,
  installmentRemaining,
  installmentRowStatus,
  nextUnpaidRow,
  paidByRow,
  settlementAllocations,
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
  assertChannelCanReceiveNewRecord,
  insertChannelAwareTxnsInTransaction,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { buildSnapshot } from "./ledger";
import { linkedExpenseIds } from "./debt-state";
import { listContributionAllocations, InstallmentValidationError, linkedRowRoom, toInstallmentsState } from "./installment-state";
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

/**
 * One linked payment, as the plan's list shows it: the expense and the row it pays.
 *
 * The origin is not here: the ordinary read of the links leaves it out, so the Daftar keeps
 * working before the column that carries it is added.
 */
export type InstallmentPaymentView = {
  /** The link's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  rowId: number;
  sequence: number;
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

/**
 * One payoff of a plan: the single expense that settles every row it is allocated to.
 *
 * The amount and the allocations are locked while the expense is linked, so the expense and the
 * rows it pays always agree.
 */
export type InstallmentSettlementView = {
  /** The payoff's own id: what an Undo or an Unlink takes. */
  id: number;
  transactionId: number;
  planId: number;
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
  /** The rows the payoff settles, and what it pays in each of them. */
  allocations: { rowId: number; sequence: number; amount: Piasters }[];
};

/** One period during which the plan was cancelled. */
export type InstallmentCancellationView = {
  /** The date the cancellation took effect. */
  startedAt: string;
  /** The date the plan was restored; null while the plan stays cancelled. */
  endedAt: string | null;
  /** What was unpaid when the plan was cancelled: the dated snapshot. */
  unpaidAmount: Piasters;
  /** The reason the user gave for cancelling, when they gave one. */
  reason: string | null;
};

export type InstallmentPlanView = InstallmentPlan & {
  gameya?: Gameya & { grossReceived: number; received: boolean; payouts: GameyaPayout[] };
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
  /** The plan is cancelled: it waits in the history until it is restored. */
  cancelled: boolean;
  /** The date the plan was cancelled. */
  cancelledAt: string | null;
  /** The reason the user gave for cancelling, when they gave one. */
  cancellationReason: string | null;
  /** What was unpaid when the plan was cancelled: the dated snapshot. */
  cancelledUnpaidAmount: Piasters | null;
  /** Every cancellation the plan went through, oldest first. */
  cancellations: InstallmentCancellationView[];
  /** The payoffs that settled the plan. */
  settlements: InstallmentSettlementView[];
  rows: InstallmentRowView[];
  /** The payments linked to the plan's rows, newest first. */
  payments: InstallmentPaymentView[];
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
export function planSchedule(input: NewInstallmentPlanInput): ScheduleEntry[] {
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
export function validateSchedule(schedule: ScheduleEntry[]): void {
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

function planView(
  plan: InstallmentPlan,
  rows: ScheduledInstallment[],
  payments: InstallmentPaymentRow[],
  today: string,
  linked: InstallmentPaymentView[] = [],
  cancellations: InstallmentCancellation[] = [],
  settlements: InstallmentSettlementView[] = [],
  allocations: InstallmentSettlementAllocation[] = [],
): InstallmentPlanView {
  const state = toInstallmentsState(rows, payments, { allocations, cancellations });
  const paid = paidByRow(state.payments);
  const remaining = installmentRemaining(state.rows, state.payments);
  const live = state.rows.filter((row) => !row.voided);
  const target = nextUnpaidRow(state.rows, state.payments);
  // The open period is the cancellation the plan is in now; the older ones are its history.
  const open = cancellations.find((period) => period.endedAt === null) ?? null;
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
    cancelled: open !== null,
    cancelledAt: open?.startedAt ?? null,
    cancellationReason: open?.reason ?? null,
    cancelledUnpaidAmount: open?.unpaidAmount ?? null,
    cancellations: cancellations.map((period) => ({
      startedAt: period.startedAt,
      endedAt: period.endedAt,
      unpaidAmount: period.unpaidAmount,
      reason: period.reason,
    })),
    settlements,
    rows: rowViews(rows, paid),
    payments: linked,
  };
}

/** The categories and the channels a linked expense is shown with. */
type LedgerLookups = {
  categoryById: Map<number, Category>;
  channelNameById: Map<number, string>;
};

/** The user's categories and channels, so an expense can be named in the picker and the plan list. */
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
 * The payments linked to a plan's rows, with the expense each one pays.
 *
 * A soft-deleted expense is left out: the link stops counting then, and the Ledger shows the
 * expense as deleted.
 */
async function linkedPaymentViews(
  db: Db,
  userId: number,
  rows: ScheduledInstallment[],
  payments: InstallmentPaymentRow[],
  lookups?: LedgerLookups,
): Promise<InstallmentPaymentView[]> {
  const names = lookups ?? (await ledgerLookups(db, userId));
  const sequenceByRow = new Map(rows.map((row) => [row.id, row.sequence]));
  // One read for the plan's expenses, not one read per payment.
  const expenses = await listTxnsByIds(db, userId, payments.map((payment) => payment.transactionId));
  const expenseById = new Map(expenses.map((expense) => [expense.id, expense]));
  const views: InstallmentPaymentView[] = [];
  for (const payment of payments) {
    if (payment.txnDeletedAt !== null) continue;
    const expense = expenseById.get(payment.transactionId);
    if (!expense) continue;
    const category = names.categoryById.get(expense.categoryId);
    const channelId = expense.spendingChannelId ?? null;
    views.push({
      id: payment.id,
      transactionId: payment.transactionId,
      rowId: payment.scheduleId,
      sequence: sequenceByRow.get(payment.scheduleId) ?? 0,
      amount: payment.amount,
      date: payment.date,
      categoryId: expense.categoryId,
      categoryNameAr: category?.nameAr ?? "",
      categoryNameEn: category?.nameEn ?? "",
      spendingChannelId: channelId,
      channelName: channelId === null ? null : names.channelNameById.get(channelId) ?? null,
      merchantNorm: expense.merchantNorm,
      note: expense.note,
    });
  }
  return views;
}

/**
 * The payoffs of a plan, with the expense each one paid with and the rows it settles.
 *
 * A soft-deleted expense is left out: the payoff stops counting then, and the Ledger shows the
 * expense as deleted.
 */
async function settlementViews(
  db: Db,
  userId: number,
  rows: ScheduledInstallment[],
  settlements: InstallmentSettlement[],
  lookups?: LedgerLookups,
): Promise<InstallmentSettlementView[]> {
  if (settlements.length === 0) return [];
  const names = lookups ?? (await ledgerLookups(db, userId));
  const sequenceByRow = new Map(rows.map((row) => [row.id, row.sequence]));
  const allocations = await listContributionAllocations(db, userId);
  const bySettlement = new Map<number, typeof allocations>();
  for (const allocation of allocations) {
    const list = bySettlement.get(allocation.settlementId) ?? [];
    list.push(allocation);
    bySettlement.set(allocation.settlementId, list);
  }
  const expenses = await listTxnsByIds(db, userId, settlements.map((settlement) => settlement.transactionId));
  const expenseById = new Map(expenses.map((expense) => [expense.id, expense]));
  const views: InstallmentSettlementView[] = [];
  for (const settlement of settlements) {
    if (settlement.txnDeletedAt !== null) continue;
    const expense = expenseById.get(settlement.transactionId);
    if (!expense) continue;
    const category = names.categoryById.get(expense.categoryId);
    const channelId = expense.spendingChannelId ?? null;
    views.push({
      id: settlement.id,
      transactionId: settlement.transactionId,
      planId: settlement.planId,
      amount: settlement.amount,
      date: settlement.date,
      categoryId: expense.categoryId,
      categoryNameAr: category?.nameAr ?? "",
      categoryNameEn: category?.nameEn ?? "",
      spendingChannelId: channelId,
      channelName: channelId === null ? null : names.channelNameById.get(channelId) ?? null,
      merchantNorm: expense.merchantNorm,
      note: expense.note,
      allocations: (bySettlement.get(settlement.id) ?? []).map((allocation) => ({
        rowId: allocation.scheduleId,
        sequence: sequenceByRow.get(allocation.scheduleId) ?? 0,
        amount: allocation.amount,
      })),
    });
  }
  return views;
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
  const [user, plans, gameyas, payouts, rows, payments, lookups, cancellations, settlements, allocations] = await Promise.all([
    getUser(db, userId),
    listInstallmentPlans(db, userId),
    db.listGameyas(userId),
    db.listGameyaPayouts(userId),
    listScheduledInstallments(db, userId),
    listInstallmentPayments(db, userId),
    ledgerLookups(db, userId),
    listInstallmentCancellations(db, userId),
    listInstallmentSettlements(db, userId),
    listContributionAllocations(db, userId),
  ]);
  const cycle = userCycle(today, user);
  const impact = installmentImpact(toInstallmentsState(rows, payments, { allocations, cancellations }), cycle, today);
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
    await Promise.all(
      plans.map(async (plan) => {
        const planRows = rowsByPlan.get(plan.id) ?? [];
        const planPayments = paymentsByPlan.get(plan.id) ?? [];
        const linked = await linkedPaymentViews(db, userId, planRows, planPayments, lookups);
        const payoffs = await settlementViews(
          db,
          userId,
          planRows,
          settlements.filter((settlement) => settlement.planId === plan.id),
          lookups,
        );
        const planCancellations = cancellations.filter((period) => period.planId === plan.id);
        const planAllocations = allocations.filter((allocation) =>
          planRows.some((row) => row.id === allocation.scheduleId),
        );
        const view = planView(plan, planRows, planPayments, today, linked, planCancellations, payoffs, planAllocations);
        const circle = gameyas.find((item) => item.planId === plan.id);
        if (circle) {
          view.gameya = gameyaProgress(circle, payouts.filter((item) => item.planId === plan.id));
          view.completed = view.completed && view.gameya.received;
        }
        return view;
      }),
    ),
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
export async function expenseCategory(db: Db, userId: number, categoryId?: number): Promise<Category> {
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
  return db.transaction((tx) => savePlan(tx, userId, today, input));
}

async function savePlan(tx: Db, userId: number, today: string, input: NewInstallmentPlanInput) {
  const category = await expenseCategory(tx, userId, input.categoryId);
  const schedule = planSchedule(input);
  const anchorDay = Number(input.nextDueDate.slice(8, 10));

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
  return planView(plan, await listScheduledInstallments(tx, userId, planId), [], today, [], [], []);
}

function gameyaProgress(circle: Gameya, payouts: GameyaPayout[]) {
  const grossReceived = payouts.reduce((sum, item) => sum + item.amount + item.withheldAmount, 0);
  const received = circle.completedGross !== null || (circle.expectedGross !== null && grossReceived >= circle.expectedGross);
  return { ...circle, payouts, grossReceived, received };
}

export type GameyaInput = Pick<Gameya, "requestId" | "frequency" | "expectedGross" | "turnDate"> & {
  name: string;
  categoryId?: number;
  regularAmount: number;
  nextDueDate: string;
  remainingCount: number;
};

async function circleView(db: Db, userId: number, planId: number, today: string) {
  const view = (await listDaftar(db, userId, today)).plans.find((plan) => plan.id === planId);
  if (!view?.gameya) throw new InstallmentNotFoundError();
  return view;
}

export async function createGameya(db: Db, userId: number, today: string, input: GameyaInput, review?: (tx: Db) => Promise<void>) {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = (await tx.listGameyas(userId)).find((item) => item.requestId === input.requestId);
    if (existing) {
      const view = await circleView(tx, userId, existing.planId, today);
      if (view.name !== input.name || view.monthlyAmount !== input.regularAmount || view.totalCount !== input.remainingCount ||
          view.rows[0]?.dueDate !== input.nextDueDate || existing.frequency !== input.frequency ||
          existing.turnDate !== input.turnDate || existing.expectedGross !== input.expectedGross ||
          (input.categoryId !== undefined && view.categoryId !== input.categoryId)) {
        throw new InstallmentConflictError("participation request already used");
      }
      return view;
    }
    await review?.(tx);
    const schedule = input.frequency === "weekly"
      ? Array.from({ length: input.remainingCount }, (_, i) => ({
          dueDate: addDays(input.nextDueDate, 7 * i),
          plannedAmount: input.regularAmount,
        }))
      : undefined;
    const plan = await savePlan(tx, userId, today, {
      name: input.name,
      categoryId: input.categoryId,
      nextDueDate: input.nextDueDate,
      monthlyAmount: input.regularAmount,
      paymentsRemaining: input.remainingCount,
      schedule,
    });
    const circle: Gameya = {
      planId: plan.id,
      frequency: input.frequency,
      expectedGross: input.expectedGross,
      turnDate: input.turnDate,
      completedGross: null,
      requestId: input.requestId,
    };
    await tx.insertGameya(userId, circle);
    return { ...plan, gameya: gameyaProgress(circle, []) };
  });
}

async function requireOrdinaryPlan(db: Db, userId: number, planId: number) {
  if ((await db.listGameyas(userId)).some((item) => item.planId === planId)) {
    throw new InstallmentValidationError("use contribution and payout actions for a savings circle");
  }
}

export type PayoutInput = Omit<GameyaPayout, "id" | "planId">;
export type CompletionInput = { action: "accept" | "complete" } | { action: "correct"; expectedGross: number };

export async function saveGameyaPayout(db: Db, userId: number, planId: number, today: string, input: PayoutInput | CompletionInput, review?: (tx: Db) => Promise<void>) {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const circle = (await tx.listGameyas(userId)).find((item) => item.planId === planId);
    if (!circle) throw new InstallmentNotFoundError();
    const payouts = await tx.listGameyaPayouts(userId);
    const { grossReceived, received } = gameyaProgress(circle, payouts.filter((item) => item.planId === planId));
    if ("action" in input) {
      await review?.(tx);
      if (input.action === "correct") {
        if (input.expectedGross < grossReceived) throw new InstallmentValidationError("expected payout is below receipts");
        await tx.updateGameya(userId, planId, { expectedGross: input.expectedGross, completedGross: null });
      } else {
        if (grossReceived === 0 || (input.action === "complete") !== (circle.expectedGross === null)) {
          throw new InstallmentValidationError("confirm the recorded receipts first");
        }
        if (!received) await tx.updateGameya(userId, planId, { completedGross: grossReceived });
      }
    } else {
      const replay = payouts.find((item) => item.requestId === input.requestId);
      if (replay) {
        if (replay.planId !== planId || replay.amount !== input.amount || replay.date !== input.date ||
            replay.spendingChannelId !== input.spendingChannelId || replay.withheldRowId !== input.withheldRowId ||
            replay.withheldAmount !== input.withheldAmount) {
          throw new InstallmentConflictError("payout request already used");
        }
        return circleView(tx, userId, planId, today);
      }
      await review?.(tx);
      await validateGameyaPayout(tx, userId, planId, today, input, circle, payouts);
      await tx.insertGameyaPayout(userId, { ...input, planId });
      await assertNonNegativeCycles(tx, userId, [input.date], today);
    }
    return circleView(tx, userId, planId, today);
  });
}

export async function validateGameyaPayout(db: Db, userId: number, planId: number, today: string, input: PayoutInput, circle: Gameya, payouts: GameyaPayout[]) {
  if (!isRealDate(input.date) || !Number.isSafeInteger(input.amount) || input.amount <= 0 ||
      !Number.isSafeInteger(input.withheldAmount) || input.withheldAmount < 0) {
    throw new InstallmentValidationError("invalid payout date or amount");
  }
  const { grossReceived, received } = gameyaProgress(circle, payouts.filter((item) => item.planId === planId));
  if (received || input.date > today) throw new InstallmentValidationError("payout already completed or dated in the future");
  const gross = grossReceived + input.amount + input.withheldAmount;
  if (!Number.isSafeInteger(gross) || (circle.expectedGross !== null && gross > circle.expectedGross)) {
    throw new InstallmentValidationError("correct the expected payout before recording more");
  }
  if (input.spendingChannelId !== null) await assertChannelCanReceiveNewRecord(db, userId, input.spendingChannelId);
  if (input.withheldRowId !== null) {
    const plan = await getInstallmentPlan(db, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    const { unpaid } = await loadPlanState(db, userId, plan, input.withheldRowId);
    if (input.withheldAmount <= 0 || input.withheldAmount !== unpaid || payouts.some((item) => item.withheldRowId === input.withheldRowId)) {
      throw new InstallmentValidationError("withhold one unpaid contribution exactly once");
    }
  } else if (input.withheldAmount !== 0) {
    throw new InstallmentValidationError("select the contribution withheld");
  }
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
  reviewedGuard?: (tx: Db) => Promise<void>,
): Promise<InstallmentPlanView> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    await reviewedGuard?.(tx);
    await requireOrdinaryPlan(tx, userId, planId);
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    const rows = await listScheduledInstallments(tx, userId, planId);
    const payments = await listInstallmentPayments(tx, userId, planId);
    // The payoffs count as payments: a row a payoff settled is settled, not editable.
    const allocations = await planAllocations(tx, userId, planId, rows);
    const paid = paidByRow(toInstallmentsState(rows, payments, { allocations }).payments);
    const preserved = rows.filter((row) => (paid.get(row.id) ?? 0) > 0);
    const editable = rows.filter((row) => (paid.get(row.id) ?? 0) === 0);
    if (
      editable.length === 0 &&
      preserved.every((row) => (paid.get(row.id) ?? 0) >= row.plannedAmount)
    ) {
      throw new InstallmentValidationError("a settled plan is read-only");
    }
    if (editable.length === 0 && input.schedule !== undefined) {
      throw new InstallmentValidationError("paid payment terms cannot be changed");
    }
    // A cancelled plan is read-only until it is restored: no edit brings it back.
    if (await currentCancellation(tx, userId, planId)) {
      throw new InstallmentValidationError("this plan is cancelled; restore it before editing it");
    }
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

    const submitted = editable.length === 0
      ? []
      : byDate(
          input.schedule ?? editable.map((row) => ({ id: row.id, dueDate: row.dueDate, plannedAmount: row.plannedAmount })),
        );
    if (editable.length > 0) {
      validateSchedule(submitted.map((row) => ({ dueDate: row.dueDate, plannedAmount: row.plannedAmount })));
    }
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
    if (removed.length > 0) {
      // A row with a link keeps it, even when the link's expense is only soft-deleted: the edit
      // is refused rather than leaving a payment the user thinks they dropped.
      const deleted = await deleteScheduledInstallments(tx, userId, planId, removed);
      if (deleted !== removed.length) {
        throw new InstallmentConflictError("a payment landed while you were editing");
      }
    }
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
      { allocations: await planAllocations(tx, userId, planId) },
    );
    const target = nextUnpaidRow(after.rows, after.payments);
    if (target) await updateInstallmentPlanRow(tx, userId, planId, { nextDueDate: target.dueDate });

    const updated = await getInstallmentPlan(tx, userId, planId);
    if (!updated) throw new InstallmentNotFoundError();
    const finalRows = await listScheduledInstallments(tx, userId, planId);
    const finalPayments = await listInstallmentPayments(tx, userId, planId);
    const linked = await linkedPaymentViews(tx, userId, finalRows, finalPayments);
    const payoffs = await settlementViews(
      tx,
      userId,
      finalRows,
      await listInstallmentSettlements(tx, userId, planId),
    );
    return planView(
      updated,
      finalRows,
      finalPayments,
      today,
      linked,
      await listInstallmentCancellations(tx, userId, planId),
      payoffs,
      await planAllocations(tx, userId, planId),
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
  const [rows, payments, allocations] = await Promise.all([
    listScheduledInstallments(db, userId, plan.id),
    listInstallmentPayments(db, userId, plan.id),
    listContributionAllocations(db, userId),
  ]);
  const rowIds = new Set(rows.map((row) => row.id));
  // The payoffs count as payments: a row a payoff settled takes no second payment.
  const state = toInstallmentsState(rows, payments, {
    allocations: allocations.filter((allocation) => rowIds.has(allocation.scheduleId)),
  });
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
  return paymentPreview(db, userId, planId, input, today);
}

async function paymentPreview(
  db: Db, userId: number, planId: number, input: PreviewPaymentInput, today: string, linkedTransactionId?: number,
): Promise<PaymentPreview> {
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  if (await currentCancellation(db, userId, planId)) {
    throw new InstallmentValidationError("this plan is cancelled; restore it before paying it");
  }
  const loaded = await loadPlanState(db, userId, plan, input.rowId);
  const amount = validatePayment(input, loaded.unpaid, linkedTransactionId === undefined ? today : input.date > today ? input.date : today);

  const categoryId = input.categoryId ?? plan.categoryId;
  if (linkedTransactionId === undefined) await expenseCategory(db, userId, categoryId);
  const user = await getUser(db, userId);
  const cycle = userCycle(input.date, user);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });

  // Linked expenses enter the budget only through installmentImpact.
  const all = snapshot.installments ?? loaded.state;
  const afterState: InstallmentsState = {
    ...all,
    rows: all.rows,
    payments: [
      ...all.payments,
      { scheduleId: loaded.target.id, transactionId: linkedTransactionId ?? PREVIEW_TXN_ID, amount, date: input.date },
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
  review?: (tx: Db) => Promise<void>,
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
      await review?.(tx);
      // A cancelled plan takes no new payment until it is restored.
      if (await currentCancellation(tx, userId, planId)) {
        throw new InstallmentValidationError("this plan is cancelled; restore it before paying it");
      }
      await expenseCategory(tx, userId, categoryId);
      const user = await getUser(tx, userId);
      await ensureSalary(tx, userId, userCycle(today, user), { user });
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
  const rows = await listScheduledInstallments(db, userId, planId);
  const payments = await listInstallmentPayments(db, userId, planId);
  // The payoffs count as payments: a row a payoff settled has nothing left to link.
  const allocations = await planAllocations(db, userId, planId, rows);
  const state = toInstallmentsState(rows, payments, { allocations });
  const paid = paidByRow(state.payments);
  const target = input.rowId === undefined
    ? nextUnpaidRow(state.rows, state.payments)
    : state.rows.find((row) => row.id === input.rowId && !row.voided) ?? null;
  const unpaid = target ? unpaidPortion(target.plannedAmount, paid.get(target.id) ?? 0) : 0;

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

export type LinkInstallmentExpenseInput = { rowId: number; transactionId: number };

export type InstallmentExpenseLinkPreview = PaymentPreview & {
  transactionId: number;
  expense: { categoryId: number; spendingChannelId: number | null; merchantNorm: string; note: string };
};

/** Preview an existing expense as an installment payment without charging its channel again. */
export async function previewInstallmentExpenseLink(
  db: Db, userId: number, planId: number, input: LinkInstallmentExpenseInput, today: string,
): Promise<InstallmentExpenseLinkPreview> {
  if (!(await db.columnExists(ORIGIN_TABLE, ORIGIN_COLUMN))) {
    throw new InstallmentValidationError("linking an expense is not available yet");
  }
  const expense = await getTxn(db, userId, input.transactionId);
  if (!expense || expense.type !== "expense") throw new InstallmentNotFoundError("the expense is not the user's");
  if ((await linkedExpenseIds(db, userId)).has(expense.id)) {
    throw new InstallmentConflictError("this expense already pays another obligation");
  }
  const preview = await paymentPreview(db, userId, planId, {
    rowId: input.rowId, amount: expense.amount, date: expense.date, categoryId: expense.categoryId,
  }, today, expense.id);
  return { ...preview, defaultCategoryId: expense.categoryId, defaultChannelId: expense.spendingChannelId ?? null,
    transactionId: expense.id, expense: { categoryId: expense.categoryId, spendingChannelId: expense.spendingChannelId ?? null,
      merchantNorm: expense.merchantNorm, note: expense.note } };
}

export type LinkInstallmentExpenseResult = {
  paymentId: number;
  transactionId: number;
  planId: number;
  rowId: number;
  amount: Piasters;
  date: string;
  replayed: boolean;
};

/**
 * The column that says where a linked expense came from.
 *
 * It is added by hand (ADR 0015), so the paths that write or read it ask the catalog first. The
 * check runs inside the caller's transaction, so a migration landing in between cannot make one
 * path write a link another path cannot read.
 */
export const ORIGIN_TABLE = "installment_payments";
export const ORIGIN_COLUMN = "origin";

/**
 * Links a Ledger expense the user already recorded to one schedule row, in full.
 *
 * The expense keeps its date, amount, category and channel, and the channel is not charged again:
 * the link only changes what the expense means for the budget, so the row's reserve is replaced by
 * the spending that was already recorded. The whole expense has to fit the row's unpaid remainder,
 * and the same expense cannot pay two installments.
 *
 * The write takes the same per-user lock the payment path takes, so two links competing for the
 * same expense or the same row are serialized: the first one wins and the second is refused.
 */
export async function linkInstallmentExpense(
  db: Db,
  userId: number,
  planId: number,
  input: LinkInstallmentExpenseInput,
  review?: (tx: Db) => Promise<void>,
): Promise<LinkInstallmentExpenseResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    // A link records where its expense came from, so it needs the column that says it. Without
    // the column the link is refused: guessing would risk deleting the user's own expense later.
    if (!(await tx.columnExists(ORIGIN_TABLE, ORIGIN_COLUMN))) {
      throw new InstallmentValidationError("linking an expense is not available yet");
    }
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    // A cancelled plan takes no new link until it is restored.
    if (await currentCancellation(tx, userId, planId)) {
      throw new InstallmentValidationError("this plan is cancelled; restore it before linking to it");
    }
    const rows = await listScheduledInstallments(tx, userId, planId);
    const row = rows.find((candidate) => candidate.id === input.rowId && candidate.voidedAt === null);
    if (!row) throw new InstallmentNotFoundError("the installment is not the plan's");
    // The expense: this user's own, an expense, and still there.
    const expense = await getTxn(tx, userId, input.transactionId);
    if (!expense || expense.type !== "expense") throw new InstallmentNotFoundError("the expense is not the user's");
    // One expense pays one plan: an expense that already paid a plan off cannot pay another row.
    if (await tx.getInstallmentSettlementByTransaction(userId, input.transactionId)) {
      throw new InstallmentConflictError("this expense already paid an installment plan off");
    }
    // One expense pays one thing: an installment that already pays a debt cannot pay a row too.
    if (await tx.getPersonalDebtRepaymentByTransaction(userId, input.transactionId)) {
      throw new InstallmentConflictError("this expense already pays a debt");
    }
    // The room the row has left.
    const payments = await listInstallmentPayments(tx, userId, planId);
    // The payoffs count too: a row a payoff settled has nothing left to link.
    const allocations = await planAllocations(tx, userId, planId, rows);
    const paid = paidByRow(toInstallmentsState(rows, payments, { allocations }).payments).get(row.id) ?? 0;
    const unpaid = unpaidPortion(row.plannedAmount, paid);
    // The same expense twice: a retry of the same link returns the link it made, even when the
    // link itself settled the row, and an expense that already pays another installment is refused.
    const existing = await tx.getInstallmentPaymentByTransaction(userId, input.transactionId);
    if (existing) {
      if (existing.scheduleId === row.id && existing.amount === expense.amount) {
        await review?.(tx);
        return {
          paymentId: existing.id,
          transactionId: existing.transactionId,
          planId,
          rowId: row.id,
          amount: existing.amount,
          date: existing.date,
          replayed: true,
        };
      }
      throw new InstallmentConflictError("this expense is already linked to another installment");
    }
    if (unpaid <= 0) throw new InstallmentValidationError("installment is already settled");
    if (expense.amount > unpaid) {
      throw new InstallmentValidationError("this expense is more than the installment's unpaid amount");
    }
    await review?.(tx);
    // The link only: the expense keeps its fields, and its channel is not charged again.
    const paymentId = await insertInstallmentPayment(tx, userId, {
      scheduleId: row.id,
      transactionId: expense.id,
      amount: expense.amount,
      origin: "link",
    });
    return {
      paymentId,
      transactionId: expense.id,
      planId,
      rowId: row.id,
      amount: expense.amount,
      date: expense.date,
      replayed: false,
    };
  });
}

/**
 * Removes the link between an expense and a row and keeps the expense: it goes back to being
 * ordinary spending, and the row's reserve comes back with it.
 *
 * The channel is not touched: the money was spent either way.
 */
export async function unlinkInstallmentPayment(db: Db, userId: number, paymentId: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const payment = await tx.getInstallmentPayment(userId, paymentId);
    if (!payment) return false;
    await tx.deleteInstallmentPayment(userId, paymentId);
    return true;
  });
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
 *
 * A link is undone the other way round: the expense was the user's own record, so the Undo only
 * removes the link and lets the expense go back to being ordinary spending.
 *
 * The two are told apart by the origin the link was written with. That column is added by hand, so
 * the check runs inside this transaction: with the column there the origin is read, and without it
 * no link can exist (a link is refused before the column is added), so every payment is one the
 * plan created and the Undo reverses its expense as it always did.
 */
export async function undoInstallmentPayment(db: Db, userId: number, paymentId: number, today: string): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const withOrigin = await tx.columnExists(ORIGIN_TABLE, ORIGIN_COLUMN);
    const payment = withOrigin
      ? await getInstallmentPaymentWithOrigin(tx, userId, paymentId)
      : await tx.getInstallmentPayment(userId, paymentId);
    if (!payment) return false;
    if (payment.origin === "link") {
      await tx.deleteInstallmentPayment(userId, paymentId);
      return true;
    }
    await tx.softDeleteTxn(userId, payment.transactionId);
    await tx.deleteInstallmentPayment(userId, paymentId);
    await assertNonNegativeCycles(tx, userId, [payment.date], today);
    return true;
  });
}

// ------------------------------------------- paying off, cancelling and restoring a plan

/**
 * The tables that hold the cancellation periods and the payoffs are added by hand, so the paths
 * that write them ask the catalog first: nothing is voided and no payoff is recorded before the
 * tables are there.
 */
const CANCELLATION_TABLE = "installment_cancellations";
const CANCELLATION_COLUMN = "started_at";
const SETTLEMENT_TABLE = "installment_settlements";
const SETTLEMENT_COLUMN = "amount";

/** The reason the user gave for cancelling: free text, and blank means none. */
const MAX_REASON = 300;

/** One row of a plan, as the previews show it. */
export type PlanRowPreview = {
  rowId: number;
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  paidAmount: Piasters;
  /** What the row still owes. */
  unpaid: Piasters;
};

/** The plan with everything the previews and the actions need. */
type PlanBundle = {
  state: InstallmentsState;
  rows: ScheduledInstallment[];
  payments: InstallmentPaymentRow[];
  allocations: InstallmentSettlementAllocation[];
  cancellations: InstallmentCancellation[];
  settlements: InstallmentSettlement[];
};

/** The plan with its rows, its payments, its payoffs and its cancellation periods. */
async function loadPlanBundle(db: Db, userId: number, planId: number): Promise<PlanBundle> {
  const [rows, payments, allocations, cancellations, settlements] = await Promise.all([
    listScheduledInstallments(db, userId, planId),
    listInstallmentPayments(db, userId, planId),
    listContributionAllocations(db, userId),
    listInstallmentCancellations(db, userId, planId),
    listInstallmentSettlements(db, userId, planId),
  ]);
  const rowIds = new Set(rows.map((row) => row.id));
  const mine = allocations.filter((allocation) => rowIds.has(allocation.scheduleId));
  return {
    state: toInstallmentsState(rows, payments, { allocations: mine, cancellations }),
    rows,
    payments,
    allocations: mine,
    cancellations,
    settlements,
  };
}

/** The payoff allocations of one plan: what each payoff pays in each of the plan's rows. */
async function planAllocations(
  db: Db,
  userId: number,
  planId: number,
  rows?: ScheduledInstallment[],
): Promise<InstallmentSettlementAllocation[]> {
  const list = rows ?? (await listScheduledInstallments(db, userId, planId));
  const rowIds = new Set(list.map((row) => row.id));
  return (await listContributionAllocations(db, userId)).filter((allocation) => rowIds.has(allocation.scheduleId));
}

/** The cancellation the plan is in now, or null when the plan is tracked. */
async function currentCancellation(db: Db, userId: number, planId: number): Promise<InstallmentCancellation | null> {
  const periods = await listInstallmentCancellations(db, userId, planId);
  return periods.find((period) => period.endedAt === null) ?? null;
}

/** The state of one plan: its rows, their payments and its cancellation periods. */
function planOnlyState(state: InstallmentsState, planId: number): InstallmentsState {
  const rows = state.rows.filter((row) => row.planId === planId);
  const rowIds = new Set(rows.map((row) => row.id));
  return {
    rows,
    payments: state.payments.filter((payment) => rowIds.has(payment.scheduleId)),
    ...(state.cancellations
      ? { cancellations: state.cancellations.filter((period) => period.planId === planId) }
      : {}),
  };
}

/** The rows of a plan with what each one paid and what it still owes. */
function planRowPreviews(bundle: PlanBundle): PlanRowPreview[] {
  const paid = paidByRow(bundle.state.payments);
  return bundle.rows
    .filter((row) => row.voidedAt === null)
    .map((row) => ({
      rowId: row.id,
      sequence: row.sequence,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      paidAmount: paid.get(row.id) ?? 0,
      unpaid: unpaidPortion(row.plannedAmount, paid.get(row.id) ?? 0),
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence);
}

/**
 * A linked expense dated in the future.
 *
 * The cancellation waits for it: the user edits its date, unlinks it or deletes it through the
 * ordinary correction paths, then tries again.
 */
export type FutureDatedExpense = {
  transactionId: number;
  date: string;
  amount: Piasters;
  merchantNorm: string;
};

async function futureDatedLinkedExpense(
  db: Db,
  userId: number,
  planId: number,
  today: string,
): Promise<FutureDatedExpense | null> {
  const [payments, settlements] = await Promise.all([
    listInstallmentPayments(db, userId, planId),
    listInstallmentSettlements(db, userId, planId),
  ]);
  const candidates = [
    ...payments
      .filter((payment) => payment.txnDeletedAt === null)
      .map((payment) => ({ transactionId: payment.transactionId, date: payment.date, amount: payment.amount })),
    ...settlements
      .filter((settlement) => settlement.txnDeletedAt === null)
      .map((settlement) => ({ transactionId: settlement.transactionId, date: settlement.date, amount: settlement.amount })),
  ]
    .filter((candidate) => candidate.date > today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.transactionId - b.transactionId);
  const first = candidates[0];
  if (!first) return null;
  const expense = await getTxn(db, userId, first.transactionId);
  return { ...first, merchantNorm: expense?.merchantNorm ?? "" };
}

/** The reason the user gave for cancelling: blank means none. */
function cancellationReason(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_REASON) throw new InstallmentValidationError("this reason is too long");
  return trimmed;
}

// ------------------------------------------------------------------ settling a plan

export type SettlePreview = {
  planId: number;
  planName: string;
  today: string;
  /** The date the payoff would be dated: it decides the Pay Cycle it counts in. */
  date: string;
  cycle: Cycle;
  /** The exact sum of the remainders the payoff covers. It is locked: the user cannot change it. */
  amount: Piasters;
  /** The rows the payoff settles, and what it pays in each of them. */
  allocations: PlanRowPreview[];
  /** The plan's own reserve in the Pay Cycle, before and after the payoff. */
  reserveBefore: Piasters;
  reserveAfter: Piasters;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

/**
 * What settling the plan would do, without writing anything: the exact amount, the rows it
 * settles, the reserve it replaces and Safe-to-Spend before and after.
 */
export async function previewInstallmentSettlement(
  db: Db,
  userId: number,
  planId: number,
  input: { date: string; categoryId?: number },
  today: string,
): Promise<SettlePreview> {
  await requireOrdinaryPlan(db, userId, planId);
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  if (await currentCancellation(db, userId, planId)) {
    throw new InstallmentValidationError("this plan is cancelled; restore it before paying it off");
  }
  const bundle = await loadPlanBundle(db, userId, planId);
  const allocations = settlementAllocations(bundle.state.rows, bundle.state.payments);
  if (allocations.length === 0) throw new InstallmentValidationError("this plan is already settled");
  const amount = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
  const categoryId = input.categoryId ?? plan.categoryId;
  await expenseCategory(db, userId, categoryId);
  const user = await getUser(db, userId);
  const cycle = userCycle(input.date, user);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });
  const all = snapshot.installments ?? bundle.state;
  const afterState: InstallmentsState = {
    ...all,
    rows: all.rows,
    payments: [
      ...all.payments,
      ...allocations.map((allocation) => ({
        scheduleId: allocation.scheduleId,
        transactionId: PREVIEW_TXN_ID,
        amount: allocation.amount,
        date: input.date,
      })),
    ],
    ...(all.cancellations ? { cancellations: all.cancellations } : {}),
  };
  const before = safeToSpend(snapshot);
  const after = safeToSpend({ ...snapshot, installments: afterState });
  const impactBefore = installmentImpact(planOnlyState(all, planId), cycle, today);
  const impactAfter = installmentImpact(planOnlyState(afterState, planId), cycle, today);
  const rows = planRowPreviews(bundle);
  return {
    planId,
    planName: plan.name,
    today,
    date: input.date,
    cycle,
    amount,
    allocations: rows.filter((row) => allocations.some((allocation) => allocation.scheduleId === row.rowId)),
    reserveBefore: impactBefore.reserve,
    reserveAfter: impactAfter.reserve,
    safeToSpendBefore: { available: before.available, safePerDay: before.safePerDay, installment: before.installment },
    safeToSpendAfter: { available: after.available, safePerDay: after.safePerDay, installment: after.installment },
    defaultCategoryId: plan.categoryId,
    defaultChannelId: await resolveDefaultChannel(db, userId),
  };
}

export type SettleInstallmentPlanInput = {
  /** The exact sum of the remainders: the amount is locked to it. */
  amount: Piasters;
  date: string;
  categoryId?: number;
  spendingChannelId?: number | null;
  batchId: string;
};

export type SettleResult = {
  settlementId: number;
  transactionId: number;
  planId: number;
  amount: Piasters;
  date: string;
  /** The rows the payoff settles, and what it pays in each of them. */
  allocations: { rowId: number; amount: Piasters }[];
  replayed: boolean;
};

/**
 * Records one Ledger expense for the exact sum of the unpaid remainders and allocates it across
 * every row it covers, so every one of them is settled and the plan completes.
 *
 * The amount and the allocations are locked: the expense is one record, the channel is debited
 * once, and a replayed Confirm returns the first call's payoff.
 */
export async function settleInstallmentPlan(
  db: Db,
  userId: number,
  planId: number,
  input: SettleInstallmentPlanInput,
  today: string,
  review?: (tx: Db) => Promise<void>,
): Promise<SettleResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    await requireOrdinaryPlan(tx, userId, planId);
    if (!(await tx.columnExists(SETTLEMENT_TABLE, SETTLEMENT_COLUMN))) {
      throw new InstallmentValidationError("paying a plan off is not available yet");
    }
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    if (input.batchId.startsWith("salary:")) throw new InstallmentValidationError("reserved batch id");
    if (await currentCancellation(tx, userId, planId)) {
      throw new InstallmentValidationError("this plan is cancelled; restore it before paying it off");
    }
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new InstallmentValidationError("the payoff amount must be positive");
    }
    if (input.date > today) throw new InstallmentValidationError("payment date cannot be in the future");
    const replay = await batchExists(tx, userId, input.batchId);
    const bundle = await loadPlanBundle(tx, userId, planId);
    const allocations = replay ? [] : settlementAllocations(bundle.state.rows, bundle.state.payments);
    if (!replay) {
      await review?.(tx);
      if (allocations.length === 0) throw new InstallmentValidationError("this plan is already settled");
      const exact = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
      if (exact !== input.amount) {
        throw new InstallmentValidationError("the payoff amount changed; preview it again");
      }
    }
    const categoryId = input.categoryId ?? plan.categoryId;
    await expenseCategory(tx, userId, categoryId);
    const user = await getUser(tx, userId);
    await ensureSalary(tx, userId, userCycle(today, user), { user });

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
    if (transactionId === undefined) throw new Error("the payoff expense was not saved");

    const existing = await getInstallmentSettlementByTransaction(tx, userId, transactionId);
    if (existing) {
      const settled = await listInstallmentSettlementAllocations(tx, userId, existing.id);
      return {
        settlementId: existing.id,
        transactionId,
        planId,
        amount: existing.amount,
        date: existing.date,
        allocations: settled.map((allocation) => ({ rowId: allocation.scheduleId, amount: allocation.amount })),
        replayed: true,
      };
    }
    if (replay) throw new InstallmentValidationError("batch already used");

    const settlementId = await insertInstallmentSettlement(tx, userId, { planId, transactionId, amount: input.amount });
    await insertInstallmentSettlementAllocations(
      tx,
      userId,
      allocations.map((allocation) => ({
        settlementId,
        scheduleId: allocation.scheduleId,
        amount: allocation.amount,
      })),
    );
    return {
      settlementId,
      transactionId,
      planId,
      amount: input.amount,
      date: input.date,
      allocations: allocations.map((allocation) => ({ rowId: allocation.scheduleId, amount: allocation.amount })),
      replayed: false,
    };
  });
}

/**
 * Immediate Undo of a payoff: soft-deletes the expense and removes the whole allocation set, so
 * every row it covered returns to the paid state it had before.
 */
export async function undoInstallmentSettlement(db: Db, userId: number, settlementId: number, today: string): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const settlement = await getInstallmentSettlement(tx, userId, settlementId);
    if (!settlement) return false;
    await tx.softDeleteTxn(userId, settlement.transactionId);
    await deleteInstallmentSettlement(tx, userId, settlementId);
    await assertNonNegativeCycles(tx, userId, [settlement.date], today);
    return true;
  });
}

/**
 * Removes the whole allocation set of a payoff and keeps the expense: it goes back to being
 * ordinary spending, and every row it covered goes back to what it still owes.
 */
export async function unlinkInstallmentSettlement(db: Db, userId: number, settlementId: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const settlement = await getInstallmentSettlement(tx, userId, settlementId);
    if (!settlement) return false;
    await deleteInstallmentSettlementAllocations(tx, userId, settlementId);
    await deleteInstallmentSettlement(tx, userId, settlementId);
    return true;
  });
}

// -------------------------------------------------------------- cancelling a plan

export type CancellationPreview = {
  planId: number;
  planName: string;
  today: string;
  cycle: Cycle;
  /** What the plan still owes: the remainders the cancellation voids. */
  unpaidAmount: Piasters;
  /** What the linked payments already paid: it stays. */
  paidAmount: Piasters;
  /** The payments that stay, and their ledger and channel effects. */
  linkedPaymentCount: number;
  /** The plan's own reserve in the Pay Cycle, and what is left of it after. */
  reserveBefore: Piasters;
  reserveAfter: Piasters;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  /** A linked expense dated in the future: the cancellation waits until it is corrected. */
  blocked: FutureDatedExpense | null;
  /** The rows the cancellation voids, and what each one still owes. */
  rows: PlanRowPreview[];
};

/**
 * What cancelling the plan would do, without writing anything: the unpaid amount, the reserve it
 * releases and the payments that stay.
 */
export async function previewInstallmentCancellation(
  db: Db,
  userId: number,
  planId: number,
  today: string,
): Promise<CancellationPreview> {
  await requireOrdinaryPlan(db, userId, planId);
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  if (await currentCancellation(db, userId, planId)) {
    throw new InstallmentValidationError("this plan is already cancelled");
  }
  const bundle = await loadPlanBundle(db, userId, planId);
  const rows = planRowPreviews(bundle);
  const unpaidAmount = rows.reduce((sum, row) => sum + row.unpaid, 0);
  const paidAmount = bundle.state.payments.reduce((sum, payment) => sum + payment.amount, 0);
  const user = await getUser(db, userId);
  const cycle = userCycle(today, user);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });
  const all = snapshot.installments ?? bundle.state;
  const afterState: InstallmentsState = {
    ...all,
    rows: all.rows.map((row) => (row.planId === planId ? { ...row, voided: true } : row)),
    payments: all.payments,
    cancellations: [
      ...(all.cancellations ?? []).filter((period) => period.planId !== planId),
      { planId, startedAt: today, endedAt: null },
    ],
  };
  const before = safeToSpend(snapshot);
  const after = safeToSpend({ ...snapshot, installments: afterState });
  const impactBefore = installmentImpact(planOnlyState(all, planId), cycle, today);
  const impactAfter = installmentImpact(planOnlyState(afterState, planId), cycle, today);
  const linked = bundle.payments.filter((payment) => payment.txnDeletedAt === null);
  return {
    planId,
    planName: plan.name,
    today,
    cycle,
    unpaidAmount,
    paidAmount,
    linkedPaymentCount: linked.length + bundle.settlements.filter((settlement) => settlement.txnDeletedAt === null).length,
    reserveBefore: impactBefore.reserve,
    reserveAfter: impactAfter.reserve,
    safeToSpendBefore: { available: before.available, safePerDay: before.safePerDay, installment: before.installment },
    safeToSpendAfter: { available: after.available, safePerDay: after.safePerDay, installment: after.installment },
    blocked: await futureDatedLinkedExpense(db, userId, planId, today),
    rows,
  };
}

export type CancelInstallmentPlanInput = { reason?: string | null };

/**
 * Stops tracking the plan: the unpaid remainders are voided, the current and future reserves are
 * released and the payments that were made stay where they are.
 *
 * The plan keeps its payments, their ledger and channel effects, and waits in the history with the
 * date it was cancelled and a snapshot of what was unpaid then. A cancelled plan takes no new
 * payment and no new link, and correcting an old payment never brings it back.
 */
export async function cancelInstallmentPlan(
  db: Db,
  userId: number,
  planId: number,
  input: CancelInstallmentPlanInput,
  today: string,
  review?: (tx: Db) => Promise<void>,
): Promise<InstallmentPlanView> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    await requireOrdinaryPlan(tx, userId, planId);
    if (!(await tx.columnExists(CANCELLATION_TABLE, CANCELLATION_COLUMN))) {
      throw new InstallmentValidationError("cancelling a plan is not available yet");
    }
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    if (await currentCancellation(tx, userId, planId)) {
      throw new InstallmentValidationError("this plan is already cancelled");
    }
    await review?.(tx);
    const blocked = await futureDatedLinkedExpense(tx, userId, planId, today);
    if (blocked) {
      throw new InstallmentValidationError(
        "a linked expense is dated in the future; edit its date, unlink it or delete it first",
      );
    }
    const bundle = await loadPlanBundle(tx, userId, planId);
    const unpaidAmount = planRowPreviews(bundle).reduce((sum, row) => sum + row.unpaid, 0);
    await setScheduledInstallmentsVoided(tx, userId, planId, true);
    await insertInstallmentCancellation(tx, userId, {
      planId,
      startedAt: today,
      endedAt: null,
      unpaidAmount,
      reason: cancellationReason(input.reason),
    });
    const rows = await listScheduledInstallments(tx, userId, planId);
    const payments = await listInstallmentPayments(tx, userId, planId);
    const linked = await linkedPaymentViews(tx, userId, rows, payments);
    const payoffs = await settlementViews(tx, userId, rows, await listInstallmentSettlements(tx, userId, planId));
    return planView(
      plan,
      rows,
      payments,
      today,
      linked,
      await listInstallmentCancellations(tx, userId, planId),
      payoffs,
      await planAllocations(tx, userId, planId),
    );
  });
}

// -------------------------------------------------------------- restoring a plan

export type RestorePreview = {
  planId: number;
  planName: string;
  today: string;
  cycle: Cycle;
  /** What the plan owes again: the rows that come back with their unpaid portions. */
  unpaidAmount: Piasters;
  /** What of it is overdue. */
  overdueAmount: Piasters;
  /** The plan's own reserve in the Pay Cycle, and what comes back with the restore. */
  reserveBefore: Piasters;
  reserveAfter: Piasters;
  safeToSpendBefore: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  safeToSpendAfter: Pick<SafeToSpend, "available" | "safePerDay" | "installment">;
  /** Every restored row is settled: the plan comes back completed. */
  becomesCompleted: boolean;
  /** The rows that come back, and what each one still owes. */
  rows: PlanRowPreview[];
};

/**
 * What restoring the plan would do, without writing anything: the reserve that comes back, the
 * overdue dues it resumes and whether the plan comes back active or completed.
 */
export async function previewInstallmentRestore(
  db: Db,
  userId: number,
  planId: number,
  today: string,
): Promise<RestorePreview> {
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  if (!(await currentCancellation(db, userId, planId))) {
    throw new InstallmentValidationError("this plan is not cancelled");
  }
  const bundle = await loadPlanBundle(db, userId, planId);
  const rows = bundle.rows.map((row) => {
    const paid = paidByRow(bundle.state.payments).get(row.id) ?? 0;
    return {
      rowId: row.id,
      sequence: row.sequence,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      paidAmount: paid,
      unpaid: unpaidPortion(row.plannedAmount, paid),
    };
  });
  const user = await getUser(db, userId);
  const cycle = userCycle(today, user);
  const snapshot = await buildSnapshot(db, userId, today, { readOnly: true });
  const all = snapshot.installments ?? bundle.state;
  const afterState: InstallmentsState = {
    ...all,
    rows: all.rows.map((row) => (row.planId === planId ? { ...row, voided: false } : row)),
    payments: all.payments,
    cancellations: (all.cancellations ?? []).map((period) =>
      period.planId === planId && period.endedAt === null ? { ...period, endedAt: today } : period,
    ),
  };
  const before = safeToSpend(snapshot);
  const after = safeToSpend({ ...snapshot, installments: afterState });
  const impactBefore = installmentImpact(planOnlyState(all, planId), cycle, today);
  const impactAfter = installmentImpact(planOnlyState(afterState, planId), cycle, today);
  const unpaidAmount = rows.reduce((sum, row) => sum + row.unpaid, 0);
  return {
    planId,
    planName: plan.name,
    today,
    cycle,
    unpaidAmount,
    overdueAmount: rows.filter((row) => row.dueDate < today).reduce((sum, row) => sum + row.unpaid, 0),
    reserveBefore: impactBefore.reserve,
    reserveAfter: impactAfter.reserve,
    safeToSpendBefore: { available: before.available, safePerDay: before.safePerDay, installment: before.installment },
    safeToSpendAfter: { available: after.available, safePerDay: after.safePerDay, installment: after.installment },
    becomesCompleted: rows.length > 0 && rows.every((row) => row.unpaid === 0),
    rows,
  };
}

/**
 * Brings the plan back: the rows it had when it was cancelled start reserving again, current and
 * future dues included, and the dues that became overdue while it was cancelled come back too.
 *
 * The restore takes effect on its own date: a cycle that closed while the plan was cancelled keeps
 * the reserve it had, and no payment expense is created or moved.
 */
export async function restoreInstallmentPlan(
  db: Db,
  userId: number,
  planId: number,
  today: string,
  review?: (tx: Db) => Promise<void>,
): Promise<InstallmentPlanView> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await tx.columnExists(CANCELLATION_TABLE, CANCELLATION_COLUMN))) {
      throw new InstallmentValidationError("restoring a plan is not available yet");
    }
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    if (!(await currentCancellation(tx, userId, planId))) {
      throw new InstallmentValidationError("this plan is not cancelled");
    }
    await review?.(tx);
    await setScheduledInstallmentsVoided(tx, userId, planId, false);
    await closeInstallmentCancellation(tx, userId, planId, today);
    const rows = await listScheduledInstallments(tx, userId, planId);
    const payments = await listInstallmentPayments(tx, userId, planId);
    // The next due date follows the first payment still to pay.
    const after = toInstallmentsState(rows, payments, { allocations: await planAllocations(tx, userId, planId) });
    const target = nextUnpaidRow(after.rows, after.payments);
    await updateInstallmentPlanRow(tx, userId, planId, { nextDueDate: target?.dueDate ?? plan.nextDueDate });
    const updated = await getInstallmentPlan(tx, userId, planId);
    if (!updated) throw new InstallmentNotFoundError();
    const linked = await linkedPaymentViews(tx, userId, rows, payments);
    const payoffs = await settlementViews(tx, userId, rows, await listInstallmentSettlements(tx, userId, planId));
    return planView(
      updated,
      rows,
      payments,
      today,
      linked,
      await listInstallmentCancellations(tx, userId, planId),
      payoffs,
      await planAllocations(tx, userId, planId),
    );
  });
}

// -------------------------------------------------------------- deleting a plan

/**
 * Deletes a plan that has no linked payment.
 *
 * A plan with payments keeps them, and with them the ledger and channel effects, so it is
 * cancelled instead of deleted.
 */
export async function deleteInstallmentPlan(db: Db, userId: number, planId: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    await requireOrdinaryPlan(tx, userId, planId);
    const plan = await getInstallmentPlan(tx, userId, planId);
    if (!plan) return false;
    const bundle = await loadPlanBundle(tx, userId, planId);
    // A link keeps its row while its expense is only soft-deleted: deleting the plan would take
    // the restorable link with it, so the plan is cancelled instead.
    const linked = bundle.payments;
    const payoffs = bundle.settlements;
    if (linked.length > 0 || payoffs.length > 0) {
      throw new InstallmentValidationError("this plan has payments; cancel it instead of deleting it");
    }
    return deleteInstallmentPlanRow(tx, userId, planId);
  });
}

export type { InstallmentPlan, ScheduledInstallment, InstallmentPaymentRow };

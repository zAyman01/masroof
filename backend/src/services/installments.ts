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
  getInstallmentSettlement,
  getInstallmentSettlementByTransaction,
  getTxn,
  getUser,
  insertInstallmentCancellation,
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

import { PREVIEW_TXN_ID, previewBudgetChange, type BudgetChange } from "./installment-budget-preview";
import {
  finishLine,
  installmentImpact,
  installmentRemaining,
  nextUnpaidRow,
  paidByRow,
  settlementAllocations,
  unpaidPortion,
  type InstallmentsState,
} from "@masroof/domain/installments";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Cycle, Piasters } from "@masroof/domain/types";
import { isRealDate } from "../lib/today";
import {
  assertNonNegativeCycles,
  insertChannelAwareTxnsInTransaction,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { buildSnapshot } from "./ledger";
import { listContributionAllocations, planAllocations, toInstallmentsState } from "./installment-state";
import { byDate, planSchedule, validateSchedule } from "./installment-schedule";
import { optionalAmount, optionalCount, optionalDate, optionalText } from "./installment-helpers";
import { ledgerLookups, type LedgerLookups, rowViews, sortPlans, cancellationReason } from "./installment-view-helpers";
import { InstallmentNotFoundError, InstallmentConflictError, InstallmentValidationError } from "./installment-errors";
import type {
  InstallmentPaymentView,
  InstallmentSettlementView,
  InstallmentPlanView,
  DaftarView,
  NewInstallmentPlanInput,
} from "./installment-types";
import { createGameyaService, gameyaProgress, requireOrdinaryPlan } from "./gameya";
import { expenseCategory, currentCancellation } from "./installment-plan-checks";
import { createInstallmentPaymentCommands } from "./installment-payment-commands";
import { createInstallmentPaymentPreviews } from "./installment-payment-preview";

export { InstallmentNotFoundError, InstallmentConflictError, InstallmentValidationError };
export { MAX_INSTALLMENTS } from "./installment-types";
export type {
  InstallmentPaymentView,
  InstallmentSettlementView,
  InstallmentCancellationView,
  InstallmentPlanView,
  DaftarView,
  NewInstallmentPlanInput,
} from "./installment-types";

const MAX_PROVIDER = 120;
const MAX_NOTES = 500;

export { byDate, planSchedule, validateSchedule } from "./installment-schedule";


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

export async function savePlan(tx: Db, userId: number, today: string, input: NewInstallmentPlanInput) {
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
// ------------------------------------------------------------------ settling a plan

export type SettlePreview = BudgetChange & {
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
  const rows = planRowPreviews(bundle);
  return {
    planId,
    planName: plan.name,
    today,
    date: input.date,
    cycle,
    amount,
    allocations: rows.filter((row) => allocations.some((allocation) => allocation.scheduleId === row.rowId)),
    ...previewBudgetChange({ snapshot, before: all, after: afterState, cycle, today, scope: { planId } }),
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
    const categoryId = input.categoryId ?? plan.categoryId;
    const expenseInput = {
      date: input.date, amount: input.amount, type: "expense" as const, categoryId,
      spendingChannelId: input.spendingChannelId ?? null,
      merchantNorm: normalizeMerchant(plan.name), note: "", source: "form" as const,
    };
    if (replay) {
      const ids = await insertChannelAwareTxnsInTransaction(tx, userId, input.batchId, [expenseInput], today);
      const transactionId = ids[0];
      const existing = transactionId === undefined ? null : await getInstallmentSettlementByTransaction(tx, userId, transactionId);
      const expense = transactionId === undefined ? null : await tx.getTxn(userId, transactionId);
      if (ids.length !== 1 || !existing || existing.planId !== planId || existing.txnDeletedAt !== null ||
          !expense || expense.type !== "expense" || expense.amount !== input.amount ||
          existing.amount !== input.amount || expense.date !== input.date || expense.categoryId !== categoryId ||
          (input.spendingChannelId != null && expense.spendingChannelId !== input.spendingChannelId)) {
        throw new InstallmentValidationError("batch already used");
      }
      const settled = await listInstallmentSettlementAllocations(tx, userId, existing.id);
      return {
        settlementId: existing.id, transactionId: existing.transactionId, planId,
        amount: existing.amount, date: existing.date,
        allocations: settled.map((allocation) => ({ rowId: allocation.scheduleId, amount: allocation.amount })),
        replayed: true,
      };
    }
    const bundle = await loadPlanBundle(tx, userId, planId);
    const allocations = settlementAllocations(bundle.state.rows, bundle.state.payments);
    await review?.(tx);
    if (allocations.length === 0) throw new InstallmentValidationError("this plan is already settled");
    const exact = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
    if (exact !== input.amount) {
      throw new InstallmentValidationError("the payoff amount changed; preview it again");
    }
    await expenseCategory(tx, userId, categoryId);
    const user = await getUser(tx, userId);
    await ensureSalary(tx, userId, userCycle(today, user), { user });

    const [transactionId] = await insertChannelAwareTxnsInTransaction(tx, userId, input.batchId, [expenseInput], today);
    if (transactionId === undefined) throw new Error("the payoff expense was not saved");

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

export type CancellationPreview = BudgetChange & {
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
  const linked = bundle.payments.filter((payment) => payment.txnDeletedAt === null);
  return {
    planId,
    planName: plan.name,
    today,
    cycle,
    unpaidAmount,
    paidAmount,
    linkedPaymentCount: linked.length + bundle.settlements.filter((settlement) => settlement.txnDeletedAt === null).length,
    ...previewBudgetChange({ snapshot, before: all, after: afterState, cycle, today, scope: { planId } }),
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

export type RestorePreview = BudgetChange & {
  planId: number;
  planName: string;
  today: string;
  cycle: Cycle;
  /** What the plan owes again: the rows that come back with their unpaid portions. */
  unpaidAmount: Piasters;
  /** What of it is overdue. */
  overdueAmount: Piasters;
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
  const unpaidAmount = rows.reduce((sum, row) => sum + row.unpaid, 0);
  return {
    planId,
    planName: plan.name,
    today,
    cycle,
    unpaidAmount,
    overdueAmount: rows.filter((row) => row.dueDate < today).reduce((sum, row) => sum + row.unpaid, 0),
    ...previewBudgetChange({ snapshot, before: all, after: afterState, cycle, today, scope: { planId } }),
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

export { expenseCategory };
export { loadPlanState, syncInstallmentPaymentAmount, type PreviewPaymentInput } from "./installment-payment";
export { ORIGIN_TABLE, ORIGIN_COLUMN, type LinkInstallmentExpenseInput } from "./installment-link-checks";
export {
  listLinkableExpenses,
  installmentAttributions,
  type LinkableCursor,
  type LinkableExpenseView,
  type LinkableExpensesInput,
  type LinkableExpensesView,
} from "./installment-expenses";
export type { PaymentPreview, InstallmentExpenseLinkPreview } from "./installment-payment-preview";
export type {
  PayInstallmentInput,
  PayInstallmentResult,
  LinkInstallmentExpenseResult,
} from "./installment-payment-commands";

const paymentChecks = { expenseCategory, currentCancellation };
export const { previewInstallmentPayment, previewInstallmentExpenseLink } = createInstallmentPaymentPreviews(paymentChecks);
export const {
  payInstallment,
  linkInstallmentExpense,
  unlinkInstallmentPayment,
  undoInstallmentPayment,
} = createInstallmentPaymentCommands(paymentChecks);

export { gameyaProgress, requireOrdinaryPlan, validateGameyaPayout } from "./gameya";
export type { GameyaInput, PayoutInput, CompletionInput } from "./gameya";

export const { circleView, createGameya, saveGameyaPayout } = createGameyaService({ listDaftar, savePlan });

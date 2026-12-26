import type { Db } from "../db/client";
import { getInstallmentPlan, getUser } from "../db/repo";
import { userCycle } from "@/db/income-plan";
import { PREVIEW_TXN_ID, previewBudgetChange, type BudgetChange } from "./installment-budget-preview";
import {
  installmentRemaining, installmentRowStatus, type InstallmentsState, type InstallmentRowStatus,
} from "@masroof/domain/installments";
import type { Cycle, Piasters } from "@masroof/domain/types";
import { resolveDefaultChannel } from "./channel-ledger";
import { buildSnapshot } from "./ledger";
import { linkedExpenseIds } from "./debt-state";
import { InstallmentNotFoundError, InstallmentConflictError, InstallmentValidationError } from "./installment-errors";
import { loadPlanState, validatePayment, type PreviewPaymentInput } from "./installment-payment";
import { requireLinkOrigin, getLinkExpense, type LinkInstallmentExpenseInput } from "./installment-link-checks";
import type { PaymentDependencies } from "./installment-plan-checks";

export type PaymentPreview = BudgetChange & {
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
  defaultCategoryId: number;
  defaultChannelId: number | null;
};

export type InstallmentExpenseLinkPreview = PaymentPreview & {
  transactionId: number;
  expense: { categoryId: number; spendingChannelId: number | null; merchantNorm: string; note: string };
};

export function createInstallmentPaymentPreviews({ currentCancellation, expenseCategory }: PaymentDependencies) {
  /**
   * What a payment would do, without writing anything: the row's status, the plan's remaining amount,
   * the affected cycle's reserve, and Safe-to-Spend before and after.
   */
  async function previewInstallmentPayment(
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
    // Linking reuses the ledger date, even when that expense was recorded ahead of today.
    const latestDate = linkedTransactionId !== undefined && input.date > today ? input.date : today;
    const amount = validatePayment(input, loaded.unpaid, latestDate);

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
    const remainingBefore = installmentRemaining(loaded.state.rows, loaded.state.payments).amount;
    const remainingAfter = remainingBefore - amount;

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
      ...previewBudgetChange({ snapshot, before: all, after: afterState, cycle, today, scope: "all" }),
      defaultCategoryId: plan.categoryId,
      defaultChannelId: await resolveDefaultChannel(db, userId),
    };
  }

  /** Preview an existing expense as an installment payment without charging its channel again. */
  async function previewInstallmentExpenseLink(
    db: Db, userId: number, planId: number, input: LinkInstallmentExpenseInput, today: string,
  ): Promise<InstallmentExpenseLinkPreview> {
    await requireLinkOrigin(db);
    const expense = await getLinkExpense(db, userId, input.transactionId);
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

  return { previewInstallmentPayment, previewInstallmentExpenseLink };
}

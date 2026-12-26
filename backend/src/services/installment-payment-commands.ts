import type { Db } from "../db/client";
import {
  batchExists, ensureSalary, getInstallmentPaymentWithOrigin, getUser,
  insertInstallmentPayment, listInstallmentPayments, listScheduledInstallments,
} from "../db/repo";
import { userCycle } from "@/db/income-plan";
import { normalizeMerchant } from "@masroof/domain/text";
import { paidByRow, unpaidPortion } from "@masroof/domain/installments";
import type { Piasters } from "@masroof/domain/types";
import {
  assertNonNegativeCycles, insertChannelAwareTxnsInTransaction, runChannelLedgerTransaction,
} from "./channel-ledger";
import { InstallmentNotFoundError, InstallmentConflictError, InstallmentValidationError } from "./installment-errors";
import { planAllocations, toInstallmentsState } from "./installment-state";
import { loadPlanState, validatePayment } from "./installment-payment";
import { type LinkInstallmentExpenseInput, getLinkExpense, requireLinkOrigin, ORIGIN_TABLE, ORIGIN_COLUMN } from "./installment-link-checks";
import type { PaymentDependencies } from "./installment-plan-checks";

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

export type LinkInstallmentExpenseResult = PayInstallmentResult;

/** Commands share the same serialized channel-ledger transaction boundary. */
export function createInstallmentPaymentCommands({ requireInstallmentPlan, expenseCategory, currentCancellation }: PaymentDependencies) {
  async function payInstallment(
    db: Db,
    userId: number,
    planId: number,
    input: PayInstallmentInput,
    today: string,
    review?: (tx: Db) => Promise<void>,
  ): Promise<PayInstallmentResult> {
    return runChannelLedgerTransaction(db, userId, async (tx) => {
      const plan = await requireInstallmentPlan(tx, userId, planId);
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

      // A retry can arrive after the first payment has already settled the row.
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

  async function linkInstallmentExpense(
    db: Db,
    userId: number,
    planId: number,
    input: LinkInstallmentExpenseInput,
    review?: (tx: Db) => Promise<void>,
  ): Promise<LinkInstallmentExpenseResult> {
    return runChannelLedgerTransaction(db, userId, async (tx) => {
      // A link records where its expense came from, so it needs the column that says it. Without
      // the column the link is refused: guessing would risk deleting the user's own expense later.
      await requireLinkOrigin(tx);
      await requireInstallmentPlan(tx, userId, planId);
      // A cancelled plan takes no new link until it is restored.
      if (await currentCancellation(tx, userId, planId)) {
        throw new InstallmentValidationError("this plan is cancelled; restore it before linking to it");
      }
      const rows = await listScheduledInstallments(tx, userId, planId);
      const row = rows.find((candidate) => candidate.id === input.rowId && candidate.voidedAt === null);
      if (!row) throw new InstallmentNotFoundError("the installment is not the plan's");
      // The expense: this user's own, an expense, and still there.
      const expense = await getLinkExpense(tx, userId, input.transactionId);
      // One expense pays one plan: an expense that already paid a plan off cannot pay another row.
      if (await tx.getInstallmentSettlementByTransaction(userId, input.transactionId)) {
        throw new InstallmentConflictError("this expense already paid an installment plan off");
      }
      // One expense pays one thing: an installment that already pays a debt cannot pay a row too.
      if (await tx.getPersonalDebtRepaymentByTransaction(userId, input.transactionId)) {
        throw new InstallmentConflictError("this expense already pays a debt");
      }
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

  async function unlinkInstallmentPayment(db: Db, userId: number, paymentId: number): Promise<boolean> {
    return runChannelLedgerTransaction(db, userId, async (tx) => {
      const payment = await tx.getInstallmentPayment(userId, paymentId);
      if (!payment) return false;
      await tx.deleteInstallmentPayment(userId, paymentId);
      return true;
    });
  }

  /** Only plan-created expenses are reversed. A linked expense stays in the ledger. */
  async function undoInstallmentPayment(db: Db, userId: number, paymentId: number, today: string): Promise<boolean> {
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

  return { payInstallment, linkInstallmentExpense, unlinkInstallmentPayment, undoInstallmentPayment };
}

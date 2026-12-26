import { getCategories } from "@/db/categories";
import type { Db } from "@/db/client";
import { getTxn, setMerchantMemory } from "@/db/repo";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Category, Txn } from "@masroof/domain/types";
import { updateChannelAwareTxnInTransaction, type ChannelAwareTxnPatch } from "./channel-ledger";
import { InstallmentValidationError, syncInstallmentPaymentAmount } from "./installments";
import { DebtValidationError, syncDebtRepaymentAmount } from "./debt-state";

export class EntryNotFound extends Error {}

type ExistingTxn = NonNullable<Awaited<ReturnType<typeof getTxn>>>;
type Edit = ChannelAwareTxnPatch & { categoryKey?: string; expectedRevision?: number };

export function resolveEntryCategory(categories: Category[], existing: Txn, edit: { type?: Txn["type"]; categoryKey?: string }): Category {
  const nextType = edit.type ?? existing.type;
  const category = edit.categoryKey !== undefined
    ? categories.find((c) => c.key === edit.categoryKey)
    : categories.find((c) => c.id === existing.categoryId);
  if (!category || category.kind !== nextType) {
    throw invalidEntry(edit.categoryKey === undefined ? "categoryKey required when changing type" : "invalid category for entry type");
  }
  return category;
}

type ApplyEntryEditRequest = {
  tx: Db;
  userId: number;
  id: number;
  existing: ExistingTxn;
  edit: Edit;
  /** Today, so a debt repayment cannot be moved into the future. */
  today: string;
};

export async function applyEntryEdit(request: ApplyEntryEditRequest): Promise<void> {
  const { tx, userId, id, existing, edit, today } = request;
  const categories = await getCategories(tx, userId);
  let nextCategoryId = existing.categoryId;
  // A payoff is one expense spread over several rows: its amount and its allocations are locked,
  // so the amount cannot change and the expense never becomes income.
  const settlement = await tx.getInstallmentSettlementByTransaction(userId, id);
  // A debt repayment is an expense: it reduces what the debt owes, so it never becomes income.
  const repayment = await tx.getPersonalDebtRepaymentByTransaction(userId, id);

  // An installment payment is an expense: it pays a row of a plan, so it never becomes income.
  if (
    edit.type === "income" &&
    (settlement || repayment || (await tx.getInstallmentPaymentByTransaction(userId, id)))
  ) {
    throw new InstallmentValidationError("a linked payment stays an expense");
  }

  // A debt repayment is money that was already spent: it cannot be moved into the future, or the
  // debt would stop owing what it owes today. An ordinary expense and an installment payment may
  // still be dated ahead.
  if (repayment && edit.date !== undefined && edit.date > today) {
    throw new DebtValidationError("a debt repayment cannot be dated in the future");
  }

  if (edit.categoryKey !== undefined || edit.type !== undefined) {
    nextCategoryId = resolveEntryCategory(categories, existing, edit).id;
  }

  const patch: ChannelAwareTxnPatch = {};
  if (edit.amount !== undefined) patch.amount = edit.amount;
  if (edit.type !== undefined) patch.type = edit.type;
  if (edit.categoryKey !== undefined) patch.categoryId = nextCategoryId;
  if (edit.spendingChannelId !== undefined) patch.spendingChannelId = edit.spendingChannelId;
  if (edit.date !== undefined) patch.date = edit.date;
  if (edit.merchantNorm !== undefined) patch.merchantNorm = normalizeMerchant(edit.merchantNorm);
  if (edit.note !== undefined) patch.note = edit.note;
  if (edit.expectedRevision !== undefined) patch.expectedRevision = edit.expectedRevision;

  // A linked installment payment follows its expense: the allocation moves with the amount, and an
  // edit that would exceed the row it pays is refused before the expense changes.
  if (patch.amount !== undefined) {
    // A payoff's amount is locked to the remainders it covers: changing it would break the rows.
    if (settlement && patch.amount !== existing.amount) {
      throw new InstallmentValidationError("a payoff amount cannot be changed");
    }
    await syncInstallmentPaymentAmount(tx, userId, id, patch.amount);
    // A debt repayment follows its expense too: the amount moves with it, and an edit that would
    // pay more than the debt was owed is refused before the expense changes.
    await syncDebtRepaymentAmount(tx, userId, id, patch.amount);
  }
  if (!(await updateChannelAwareTxnInTransaction(tx, userId, id, patch))) throw new EntryNotFound();

  const finalMerchant = patch.merchantNorm ?? existing.merchantNorm;
  if (finalMerchant && edit.categoryKey !== undefined && nextCategoryId !== existing.categoryId) {
    await setMerchantMemory(tx, userId, finalMerchant, nextCategoryId);
  }
}

function invalidEntry(message: string): Error & { invalidEntry: true } {
  return Object.assign(new Error(message), { invalidEntry: true as const });
}

export function isInvalidEntry(error: unknown): boolean {
  return error instanceof Error && "invalidEntry" in error;
}

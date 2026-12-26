import type { Db } from "../db/client";
import { getTxn } from "../db/repo";
import { InstallmentNotFoundError, InstallmentValidationError } from "./installment-errors";

/**
 * The column that says where a linked expense came from.
 *
 * It is added by hand (ADR 0015), so the paths that write or read it ask the catalog first. The
 * check runs inside the caller's transaction, so a migration landing in between cannot make one
 * path write a link another path cannot read.
 */
export const ORIGIN_TABLE = "installment_payments";
export const ORIGIN_COLUMN = "origin";

export type LinkInstallmentExpenseInput = { rowId: number; transactionId: number };

/** Linking requires the manually installed origin column to distinguish user expenses from plan expenses. */
export async function requireLinkOrigin(db: Db): Promise<void> {
  if (!(await db.columnExists(ORIGIN_TABLE, ORIGIN_COLUMN))) {
    throw new InstallmentValidationError("linking an expense is not available yet");
  }
}

/** Load an expense owned by this user for a link preview or write. */
export async function getLinkExpense(db: Db, userId: number, transactionId: number) {
  const expense = await getTxn(db, userId, transactionId);
  if (!expense || expense.type !== "expense") throw new InstallmentNotFoundError("the expense is not the user's");
  return expense;
}

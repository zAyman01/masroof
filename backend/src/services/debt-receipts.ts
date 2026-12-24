import type { Piasters } from "@masroof/domain/types";
import type { Db } from "../db/client";
import {
  findBorrowedMoneyReceiptByRequest,
  getBorrowedMoneyReceipt,
  getPersonalDebt,
  insertBorrowedMoneyReceipt,
  listBorrowedMoneyReceipts,
  setBorrowedMoneyReceiptDeleted,
  updateBorrowedMoneyReceipt,
  type BorrowedMoneyReceipt,
} from "../db/repo";
import { isRealDate } from "../lib/today";
import {
  assertChannelCanReceiveNewRecord,
  assertNonNegativeCycles,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { DebtConflictError, DebtNotFoundError, DebtValidationError, linkedExpenseIds } from "./debt-state";

/**
 * The optional Borrowed-Money Receipt of a Personal Debt.
 *
 * One whole receipt per debt: the money the user actually received, with its own amount, date,
 * Spending Channel and note. It is a distinct channel inflow, never an income and never an
 * expense: it raises the channel's recorded money once in the Pay Cycle of its date, and it never
 * changes the debt's original amount, its repayments or the budget.
 *
 * Every mutation asks the catalog for the table first (the migration is applied by hand), runs in
 * the serialized channel transaction and replays every affected Pay Cycle, so an edit that would
 * leave a channel short rolls back whole, an Undo included.
 */

/** The table the receipts added by hand, and the column that tells it is there. */
export const DEBT_RECEIPT_TABLE = "borrowed_money_receipts";
export const DEBT_RECEIPT_COLUMN = "amount";

/** The user's note about the receipt is free text, and blank means none. */
const MAX_NOTE = 500;

/** One receipt as the debt card and the Daftar show it. */
export type DebtReceiptView = {
  transactionId: number | null;
  id: number;
  debtId: number;
  amount: Piasters;
  date: string;
  channelId: number | null;
  /** The channel's name; null when the receipt is Unassigned (the user has no channels). */
  channelName: string | null;
  note: string | null;
  /** The receipt was soft-deleted: it stops counting until it is restored. */
  deleted: boolean;
  createdAt: number;
};

/** The receipt as the interface reads it, with its channel named. */
export function receiptView(receipt: BorrowedMoneyReceipt, channelName: string | null): DebtReceiptView {
  return {
    id: receipt.id,
    transactionId: receipt.transactionId ?? null,
    debtId: receipt.debtId,
    amount: receipt.amount,
    date: receipt.date,
    channelId: receipt.channelId,
    channelName,
    note: receipt.note,
    deleted: receipt.deletedAt !== null,
    createdAt: receipt.createdAt,
  };
}

export type RecordDebtReceiptInput = {
  /** The actual cash received, in piasters: it may differ from what the debt was for. */
  amount: Piasters;
  date: string;
  /** The channel; the default is used when it is left out or null. */
  spendingChannelId?: number | null;
  note?: string | null;
  /** The key that makes a retried Confirm safe: one request records one receipt. */
  requestId: string;
};

export type EditDebtReceiptInput = {
  amount?: Piasters;
  date?: string;
  spendingChannelId?: number | null;
  note?: string | null;
};

export type DebtReceiptResult = {
  receipt: DebtReceiptView;
  /** The request was already used, and this is the receipt it recorded. */
  replayed: boolean;
};

/** True when the table the receipts live in is there. */
async function receiptTableExists(db: Db): Promise<boolean> {
  return db.columnExists(DEBT_RECEIPT_TABLE, DEBT_RECEIPT_COLUMN);
}

function validateAmount(amount: Piasters): Piasters {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new DebtValidationError("the receipt amount must be positive");
  }
  return amount;
}

/** An actual date: the money was received already, so it cannot be in the future. */
function validateDate(date: string, today: string): string {
  if (!isRealDate(date)) throw new DebtValidationError("the receipt date must be a real date");
  if (date > today) throw new DebtValidationError("the receipt date cannot be in the future");
  return date;
}

function receiptNote(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_NOTE) throw new DebtValidationError("this note is too long");
  return trimmed;
}

/**
 * The channel the receipt lands in: the chosen one, or the existing default.
 *
 * Unassigned is only for a user with no channels at all: with a channel there, the receipt always
 * lands in one, the way every other Ledger record does.
 */
async function receiptChannel(
  tx: Db,
  userId: number,
  requested: number | null | undefined,
): Promise<number | null> {
  if (requested === undefined || requested === null) return resolveDefaultChannel(tx, userId);
  await assertChannelCanReceiveNewRecord(tx, userId, requested);
  return requested;
}

/** The receipt with the name of its channel. */
async function readReceiptView(tx: Db, userId: number, receipt: BorrowedMoneyReceipt): Promise<DebtReceiptView> {
  const channel = receipt.channelId === null ? null : await tx.findSpendingChannel(userId, receipt.channelId);
  return receiptView(receipt, channel?.kindName ?? null);
}

/** The live receipt of one debt, if it has one: a debt holds one at a time. */
async function liveReceipt(tx: Db, userId: number, debtId: number): Promise<BorrowedMoneyReceipt | null> {
  const rows = await listBorrowedMoneyReceipts(tx, userId, debtId);
  return rows.find((receipt) => receipt.deletedAt === null) ?? null;
}

export async function listDebtDeposits(db: Db, userId: number, today: string) {
  if (!(await db.columnExists(DEBT_RECEIPT_TABLE, "transaction_id"))) return [];
  const [linked, deposits, channels, categories] = await Promise.all([
    linkedExpenseIds(db, userId),
    db.listIncomeDeposits(userId, today),
    db.listSpendingChannels(userId, true),
    db.listCategories(userId),
  ]);
  const channelNames = new Map(channels.map((row) => [row.id, row.kindName]));
  const byId = new Map(categories.map((row) => [row.id, row]));
  return deposits.filter((row) => !linked.has(row.id)).map((row) => {
    const category = byId.get(row.categoryId);
    return {
      id: row.id,
      amount: row.amount,
      date: row.date,
      channelId: row.spendingChannelId ?? null,
      channelName: channelNames.get(row.spendingChannelId ?? -1) ?? null,
      category: category?.nameEn ?? "",
      categoryNameEn: category?.nameEn ?? "",
      categoryNameAr: category?.nameAr ?? "",
      note: row.note || null,
    };
  });
}

export async function linkDebtDeposit(
  db: Db,
  userId: number,
  debtId: number,
  input: { transactionId: number; requestId: string },
  today: string,
): Promise<DebtReceiptResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await tx.columnExists(DEBT_RECEIPT_TABLE, "transaction_id"))) {
      throw new DebtValidationError("deposit links are not available yet");
    }
    if (!(await getPersonalDebt(tx, userId, debtId))) throw new DebtNotFoundError();
    const requestId = input.requestId.trim();
    if (!requestId) throw new DebtValidationError("a request id is required");
    const replay = await findBorrowedMoneyReceiptByRequest(tx, userId, requestId);
    if (replay) {
      if (replay.debtId !== debtId || replay.transactionId !== input.transactionId || replay.convertedAt != null) {
        throw new DebtConflictError("this request was already used for another receipt");
      }
      return { receipt: await readReceiptView(tx, userId, replay), replayed: true };
    }
    if (await liveReceipt(tx, userId, debtId)) throw new DebtConflictError("this debt already has a receipt");
    const row = await tx.getTxn(userId, input.transactionId);
    if (!row || row.type !== "income" || row.source === "salary" || row.source === "seed" || (await linkedExpenseIds(tx, userId)).has(row.id)) {
      throw new DebtConflictError("this deposit is unavailable");
    }
    // Suspend the original income in every Ledger query while retaining its identity and evidence.
    await tx.softDeleteTxn(userId, row.id);
    const id = await insertBorrowedMoneyReceipt(tx, userId, {
      debtId,
      transactionId: row.id,
      amount: validateAmount(row.amount),
      date: validateDate(row.date, today),
      channelId: row.spendingChannelId ?? null,
      note: row.note || null,
      requestId,
    });
    await assertNonNegativeCycles(tx, userId, [row.date], today);
    const saved = await getBorrowedMoneyReceipt(tx, userId, id);
    if (!saved) throw new Error("the receipt was not saved");
    return { receipt: await readReceiptView(tx, userId, saved), replayed: false };
  });
}

/** Undo the link, keeping corrections and the original income category. */
export async function convertDebtReceipt(db: Db, userId: number, receiptId: number, today: string) {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const receipt = await getBorrowedMoneyReceipt(tx, userId, receiptId);
    if (!receipt) throw new DebtNotFoundError();
    const id = receipt.transactionId;
    if (id == null) throw new DebtValidationError("this receipt has no original income");
    if (receipt.convertedAt != null) return id;
    if (receipt.deletedAt !== null) throw new DebtConflictError("restore this receipt first");
    await tx.markReceiptConverted(userId, receiptId);
    await tx.restoreTxn(userId, id);
    const restored = await tx.updateTxn(userId, id, {
      amount: receipt.amount,
      date: receipt.date,
      spendingChannelId: receipt.channelId,
      note: receipt.note ?? "",
    });
    if (!restored) throw new DebtConflictError("the original deposit is unavailable");
    await assertNonNegativeCycles(tx, userId, [receipt.date], today);
    return id;
  });
}

/**
 * Records the receipt the user confirmed: the actual amount, date, channel and note.
 *
 * Nothing else moves: no income, no expense, no category total, no Safe-to-Spend, no Income Split
 * and no change to the debt. The channel's recorded money rises once, in the cycle of the date.
 */
export async function recordDebtReceipt(
  db: Db,
  userId: number,
  debtId: number,
  input: RecordDebtReceiptInput,
  today: string,
): Promise<DebtReceiptResult> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await receiptTableExists(tx))) {
      throw new DebtValidationError("borrowed-money receipts are not available yet");
    }
    const debt = await getPersonalDebt(tx, userId, debtId);
    if (!debt) throw new DebtNotFoundError();
    const amount = validateAmount(input.amount);
    const date = validateDate(input.date, today);
    const note = receiptNote(input.note);
    const requestId = input.requestId.trim();
    if (!requestId) throw new DebtValidationError("a request id is required");

    // The same Confirm again: the first call's receipt, and nothing written this time.
    const replay = await findBorrowedMoneyReceiptByRequest(tx, userId, requestId);
    if (replay) {
      if (replay.transactionId != null || replay.debtId !== debtId || replay.amount !== amount || replay.date !== date || replay.note !== note) {
        throw new DebtConflictError("this request was already used for another receipt");
      }
      // A request that names no channel is the same request; one that names a different channel
      // than the recorded receipt is not, and it never rewrites the first one.
      if (input.spendingChannelId != null && replay.channelId !== input.spendingChannelId) {
        throw new DebtConflictError("this request was already used for another receipt");
      }
      return { receipt: await readReceiptView(tx, userId, replay), replayed: true };
    }

    const live = await liveReceipt(tx, userId, debtId);
    if (live) throw new DebtConflictError("this debt already has a receipt");

    const channelId = await receiptChannel(tx, userId, input.spendingChannelId);
    const id = await insertBorrowedMoneyReceipt(tx, userId, {
      debtId,
      amount,
      date,
      channelId,
      note,
      requestId,
    });
    const saved = await getBorrowedMoneyReceipt(tx, userId, id);
    if (!saved) throw new Error("the receipt was not saved");
    // An inflow cannot make a channel short, but every channel mutation is checked the same way.
    await assertNonNegativeCycles(tx, userId, [date], today);
    return { receipt: await readReceiptView(tx, userId, saved), replayed: false };
  });
}

/**
 * Corrects the amount, date, channel or note of a live receipt.
 *
 * Both Pay Cycles replay: the old date loses the inflow and the new one gains it. If reducing or
 * moving it would leave any channel negative (the money was already spent), the whole edit is
 * refused and nothing changes.
 */
export async function editDebtReceipt(
  db: Db,
  userId: number,
  receiptId: number,
  input: EditDebtReceiptInput,
  today: string,
): Promise<DebtReceiptView> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await receiptTableExists(tx))) {
      throw new DebtValidationError("borrowed-money receipts are not available yet");
    }
    const receipt = await getBorrowedMoneyReceipt(tx, userId, receiptId);
    if (!receipt || receipt.deletedAt !== null) throw new DebtNotFoundError();

    const amount = input.amount === undefined ? receipt.amount : validateAmount(input.amount);
    const date = input.date === undefined ? receipt.date : validateDate(input.date, today);
    const note = input.note === undefined ? receipt.note : receiptNote(input.note);
    const channelId =
      input.spendingChannelId === undefined
        ? receipt.channelId
        : await receiptChannel(tx, userId, input.spendingChannelId);

    if (
      amount === receipt.amount &&
      date === receipt.date &&
      note === receipt.note &&
      channelId === receipt.channelId
    ) {
      return readReceiptView(tx, userId, receipt);
    }

    await updateBorrowedMoneyReceipt(tx, userId, receiptId, { amount, date, channelId, note });
    // The source and the destination cycle both replay, whichever of date or channel moved.
    await assertNonNegativeCycles(tx, userId, [receipt.date, date], today);
    const saved = await getBorrowedMoneyReceipt(tx, userId, receiptId);
    if (!saved) throw new Error("the receipt was not saved");
    return readReceiptView(tx, userId, saved);
  });
}

/**
 * Soft-deletes one receipt: it stops counting and the channel loses the inflow.
 *
 * Refused, with nothing changed, when the channel has already spent the money: the receipt stays
 * live, exactly like a Ledger entry whose removal would overdraw a channel.
 */
export async function deleteDebtReceipt(
  db: Db,
  userId: number,
  receiptId: number,
  today: string,
): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await receiptTableExists(tx))) {
      throw new DebtValidationError("borrowed-money receipts are not available yet");
    }
    const receipt = await getBorrowedMoneyReceipt(tx, userId, receiptId);
    if (!receipt) return false;
    // Already deleted: the same answer, and nothing written twice.
    if (receipt.deletedAt !== null) return true;
    await setBorrowedMoneyReceiptDeleted(tx, userId, receiptId, Math.floor(Date.now() / 1000));
    await assertNonNegativeCycles(tx, userId, [receipt.date], today);
    return true;
  });
}

/** Brings a soft-deleted receipt back: the channel is credited once again. */
export async function restoreDebtReceipt(
  db: Db,
  userId: number,
  receiptId: number,
  today: string,
): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    if (!(await receiptTableExists(tx))) {
      throw new DebtValidationError("borrowed-money receipts are not available yet");
    }
    const receipt = await getBorrowedMoneyReceipt(tx, userId, receiptId);
    if (!receipt || receipt.convertedAt != null) return false;
    if (receipt.deletedAt === null) return true;
    if (await liveReceipt(tx, userId, receipt.debtId)) {
      throw new DebtConflictError("this debt already has a receipt");
    }
    await setBorrowedMoneyReceiptDeleted(tx, userId, receiptId, null);
    await assertNonNegativeCycles(tx, userId, [receipt.date], today);
    return true;
  });
}

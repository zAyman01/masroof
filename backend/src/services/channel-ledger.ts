import { findNegativeChannelBalances, projectChannelCycle, type ChannelAllocationFlow, type ChannelBorrowedInflow, type ChannelConflict, type ChannelOpeningBalance } from "@masroof/domain/channel-ledger";
import { buildChannelAllocation, type ChannelSplitMode } from "@masroof/domain/channel-split";
import { effectiveIncomeProfile, previousCycles, userCycle } from "@/db/income-plan";
import { monthsBetween } from "@masroof/domain/cycle";
import { foldText } from "@masroof/domain/text";
import type { Db } from "../db/client";
import { batchExists, ensureSalary, getUser, insertTxns, listBorrowedMoneyReceipts, listFixedItems, listGoals, listTxns, pendingSalary, type NewTxn, type TxnPatch } from "../db/repo";
import type {
  BorrowedMoneyReceipt,
  ChannelAllocationRow,
  ChannelOpeningEntry,
  ChannelTransferPatch,
  NewChannelTransfer,
  RecurringChannelSplit,
  RecurringSplitDestination,
  RecurringSplitMode,
  SpendingChannel,
  User,
} from "../db/types";
import { todayCairo } from "../lib/today";
import { assertRestoredDebtRepaymentFits } from "./debt-state";
import { InstallmentValidationError, linkedRowRoom, settlementFitsRows } from "./installment-state";

export type ChannelConflictReason =
  | "insufficient_channel_funds"
  | "retroactive_channel_conflict"
  | "unknown_channel"
  | "archived_channel"
  | "stale_record";

export class ChannelLedgerConflict extends Error {
  constructor(
    readonly reason: ChannelConflictReason,
    message: string,
    readonly details: { payCycle?: string; conflicts?: ChannelConflict[]; channelId?: number } = {},
  ) {
    super(message);
    this.name = "ChannelLedgerConflict";
  }
}

export function isChannelLedgerConflict(error: unknown): error is ChannelLedgerConflict {
  return error instanceof ChannelLedgerConflict;
}

const userTransactions = new WeakMap<Db, Map<number, Promise<unknown>>>();

export function runChannelLedgerTransaction<T>(db: Db, userId: number, fn: (tx: Db) => Promise<T>): Promise<T> {
  const byUser = userTransactions.get(db) ?? new Map<number, Promise<unknown>>();
  userTransactions.set(db, byUser);
  const previous = byUser.get(userId) ?? Promise.resolve();
  const run = previous.then(() => db.transaction(async (tx) => {
    await tx.lockUserForChannelMutation(userId);
    return fn(tx);
  }));
  const settled = run.catch(() => {});
  byUser.set(userId, settled);
  void settled.then(() => {
    if (byUser.get(userId) === settled) byUser.delete(userId);
  });
  return run;
}

export async function insertChannelAwareTxns(db: Db, userId: number, batchId: string, rows: NewTxn[]): Promise<number[]> {
  return runChannelLedgerTransaction(db, userId, (tx) => insertChannelAwareTxnsInTransaction(tx, userId, batchId, rows));
}

export async function insertChannelAwareTxnsInTransaction(tx: Db, userId: number, batchId: string, rows: NewTxn[], today: string = todayCairo()): Promise<number[]> {
  if (rows.length === 0) return [];
  if (await batchExists(tx, userId, batchId)) return insertTxns(tx, userId, batchId, rows);

  let fallbackResolved = false;
  let fallback: number | null = null;
  const resolved: NewTxn[] = [];
  for (const row of rows) {
    const channelId = row.spendingChannelId ?? null;
    if (channelId !== null) {
      await assertChannelCanReceiveNewRecord(tx, userId, channelId);
      resolved.push(row);
      continue;
    }
    if (!fallbackResolved) {
      fallback = await resolveDefaultChannel(tx, userId);
      fallbackResolved = true;
    }
    resolved.push(fallback === null ? row : { ...row, spendingChannelId: fallback });
  }

  const saved = await insertTxns(tx, userId, batchId, resolved);
  const lastChannel = [...resolved].reverse().find((row) => row.spendingChannelId != null)?.spendingChannelId;
  if (lastChannel != null) await tx.updateUser(userId, { lastSpendingChannelId: lastChannel });
  await validateAffectedPayCycles(tx, userId, resolved.map((row) => row.date), "insufficient_channel_funds", today);
  return saved;
}

export type ChannelAwareTxnPatch = TxnPatch & { expectedRevision?: number };

export async function updateChannelAwareTxn(db: Db, userId: number, id: number, patch: ChannelAwareTxnPatch): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, (tx) => updateChannelAwareTxnInTransaction(tx, userId, id, patch));
}

async function protectSalaryEntry(tx: Db, userId: number, id: number) {
  const entry = await tx.getTxn(userId, id);
  if (entry?.source === "salary") {
    throw new ChannelLedgerConflict("stale_record", "Manage regular income in Channels");
  }
}

export async function updateChannelAwareTxnInTransaction(tx: Db, userId: number, id: number, patch: ChannelAwareTxnPatch): Promise<boolean> {
  const existing = await tx.getTxnChannelState(userId, id);
  if (!existing || existing.deletedAt !== null) return false;
  await protectSalaryEntry(tx, userId, id);
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== existing.revision) throw staleRecord(id);

  const affectedDates = [existing.date];
  if (patch.date !== undefined) affectedDates.push(patch.date);

  if (patch.spendingChannelId !== undefined) {
    if (patch.spendingChannelId === null) {
      const fallback = await resolveDefaultChannel(tx, userId);
      if (fallback !== null) patch = { ...patch, spendingChannelId: fallback };
    } else {
      await assertChannelCanReceiveNewRecord(tx, userId, patch.spendingChannelId);
    }
  }

  const { expectedRevision: _expectedRevision, ...transactionPatch } = patch;
  if (Object.keys(transactionPatch).length === 0) return true;
  const updated = await tx.updateTxn(userId, id, transactionPatch);
  if (!updated) return false;
  if (patch.spendingChannelId != null) await tx.updateUser(userId, { lastSpendingChannelId: patch.spendingChannelId });
  await validateAffectedPayCycles(tx, userId, affectedDates);
  return true;
}

export async function deleteChannelAwareTxn(db: Db, userId: number, id: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getTxnChannelState(userId, id);
    if (!existing) return false;
    if (existing.deletedAt !== null) return true;
    await protectSalaryEntry(tx, userId, id);
    await tx.softDeleteTxn(userId, id);
    await validateAffectedPayCycles(tx, userId, [existing.date]);
    return true;
  });
}

export async function deleteChannelAwareTxns(db: Db, userId: number, ids: number[]): Promise<number[]> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const affectedDates: string[] = [];
    const deletedIds: number[] = [];

    for (const id of [...new Set(ids)]) {
      const existing = await tx.getTxnChannelState(userId, id);
      if (!existing || existing.deletedAt !== null) continue;
      await protectSalaryEntry(tx, userId, id);
      await tx.softDeleteTxn(userId, id);
      affectedDates.push(existing.date);
      deletedIds.push(id);
    }

    await validateAffectedPayCycles(tx, userId, affectedDates);
    return deletedIds;
  });
}

export async function undoChannelAwareTxns(db: Db, userId: number, idsToDelete: number[], idsToRestore: number[]): Promise<void> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const affectedDates: string[] = [];
    const deleteIds = [...new Set(idsToDelete)];
    const restoreIds = [...new Set(idsToRestore)];

    for (const id of deleteIds) {
      const existing = await tx.getTxnChannelState(userId, id);
      if (!existing || existing.deletedAt !== null) continue;
      await protectSalaryEntry(tx, userId, id);
      await tx.softDeleteTxn(userId, id);
      affectedDates.push(existing.date);
    }
    for (const id of restoreIds) {
      const existing = await tx.getTxnChannelState(userId, id);
      if (!existing || existing.deletedAt === null) continue;
      await assertRestoredPaymentFits(tx, userId, id);
      await tx.restoreTxn(userId, id);
      affectedDates.push(existing.date);
    }

    await validateAffectedPayCycles(tx, userId, affectedDates);
  });
}

export async function restoreChannelAwareTxn(db: Db, userId: number, id: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getTxnChannelState(userId, id);
    if (!existing) return false;
    if (existing.deletedAt === null) return true;
    await assertRestoredPaymentFits(tx, userId, id);
    await tx.restoreTxn(userId, id);
    await validateAffectedPayCycles(tx, userId, [existing.date]);
    return true;
  });
}

/**
 * A restored payment counts again: it must fit the installment it pays or the debt it repays, or
 * the row would collect more than it plans, the debt more than it was owed, and the channel would
 * be debited a second time. The check runs inside the transaction, so a refused restore leaves the
 * expense deleted and the channel untouched.
 */
async function assertRestoredPaymentFits(tx: Db, userId: number, transactionId: number): Promise<void> {
  const receipts = await listBorrowedMoneyReceipts(tx, userId);
  if (receipts.some((receipt) => receipt.transactionId === transactionId)) {
    throw new ChannelLedgerConflict("stale_record", "convert the borrowed-money receipt back to income first");
  }
  // A payoff is one expense spread over several rows: every row it covers is checked before the
  // expense comes back, so the restore is all-or-none.
  if (!(await settlementFitsRows(tx, userId, transactionId))) {
    throw new InstallmentValidationError("this payment is more than the installment it pays");
  }
  await assertRestoredDebtRepaymentFits(tx, userId, transactionId);
  const room = await linkedRowRoom(tx, userId, transactionId);
  if (!room) return;
  if (room.paid + room.amount > room.plannedAmount) {
    throw new InstallmentValidationError("this payment is more than the installment it pays");
  }
}

export class ChannelTransferValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChannelTransferValidationError";
  }
}

export function isChannelTransferValidationError(error: unknown): error is ChannelTransferValidationError {
  return error instanceof ChannelTransferValidationError;
}

export async function findRecoverableIncome(db: Db, userId: number, today: string) {
  const user = await getUser(db, userId);
  const payCycle = userCycle(today, user);
  const transactions = await listTxns(db, userId, payCycle.start, payCycle.end);
  return transactions
    .filter((transaction) => transaction.type === "income" && (transaction.spendingChannelId ?? null) === null)
    .map((transaction) => ({ id: transaction.id, date: transaction.date, amount: transaction.amount, merchantNorm: transaction.merchantNorm, note: transaction.note }));
}

export async function recoverIncomeReceivingChannel(db: Db, userId: number, incomeId: number, sourceChannelId: number, today: string): Promise<void> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getTxnChannelState(userId, incomeId);
    if (!existing || existing.deletedAt !== null) throw new ChannelTransferValidationError("income record not found");
    if (existing.type !== "income") throw new ChannelTransferValidationError("record is not income");
    if (existing.spendingChannelId !== null) throw new ChannelTransferValidationError("income is already assigned");

    const user = await getUser(tx, userId);
    const payCycle = userCycle(today, user);
    if (existing.date < payCycle.start || existing.date > payCycle.end) throw new ChannelTransferValidationError("income is not in current Pay Cycle");

    await assertChannelCanReceiveNewRecord(tx, userId, sourceChannelId);
    const entry = await tx.getTxn(userId, incomeId);
    if (entry?.source === "salary") {
      await tx.updateTxn(userId, incomeId, { spendingChannelId: sourceChannelId });
      await tx.updateUser(userId, { incomeReceivingChannelId: sourceChannelId });
      await assertNonNegativeCycles(tx, userId, [today], today);
    } else {
      await updateChannelAwareTxnInTransaction(tx, userId, incomeId, { spendingChannelId: sourceChannelId });
    }
  });
}

export async function insertChannelTransfer(db: Db, userId: number, transfer: NewChannelTransfer): Promise<number> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.findChannelTransferByBatch(userId, transfer.batchId);
    if (existing) return existing.id;

    assertPositiveIntegerAmount(transfer.amount);
    if (transfer.fromChannelId === transfer.toChannelId) throw new ChannelTransferValidationError("from and to must differ");
    await assertChannelCanReceiveNewRecord(tx, userId, transfer.fromChannelId);
    await assertChannelCanReceiveNewRecord(tx, userId, transfer.toChannelId);

    const id = await tx.insertChannelTransfer(userId, transfer);
    await validateAffectedPayCycles(tx, userId, [transfer.date], "insufficient_channel_funds");
    return id;
  });
}

export async function updateChannelTransfer(db: Db, userId: number, id: number, patch: ChannelTransferPatch): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getChannelTransfer(userId, id);
    if (!existing || existing.deletedAt !== null) return false;
    if (patch.expectedRevision !== undefined && patch.expectedRevision !== existing.revision) throw staleRecord(id);

    const affectedDates = [existing.date];
    if (patch.date !== undefined) affectedDates.push(patch.date);
    const fromChannelId = patch.fromChannelId ?? existing.fromChannelId;
    const toChannelId = patch.toChannelId ?? existing.toChannelId;
    if (fromChannelId === toChannelId) throw new ChannelTransferValidationError("from and to must differ");
    if (patch.amount !== undefined) assertPositiveIntegerAmount(patch.amount);

    if (patch.fromChannelId !== undefined && patch.fromChannelId !== existing.fromChannelId) {
      await assertChannelCanReceiveNewRecord(tx, userId, patch.fromChannelId);
    }
    if (patch.toChannelId !== undefined && patch.toChannelId !== existing.toChannelId) {
      await assertChannelCanReceiveNewRecord(tx, userId, patch.toChannelId);
    }

    const { expectedRevision: _expectedRevision, ...transferPatch } = patch;
    if (Object.keys(transferPatch).length === 0) return true;
    if (!(await tx.updateChannelTransfer(userId, id, transferPatch))) return false;
    await validateAffectedPayCycles(tx, userId, affectedDates, "retroactive_channel_conflict");
    return true;
  });
}

export async function deleteChannelTransfer(db: Db, userId: number, id: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getChannelTransfer(userId, id);
    if (!existing) return false;
    if (existing.deletedAt !== null) return true;
    await tx.softDeleteChannelTransfer(userId, id);
    await validateAffectedPayCycles(tx, userId, [existing.date], "retroactive_channel_conflict");
    return true;
  });
}

export async function restoreChannelTransfer(db: Db, userId: number, id: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getChannelTransfer(userId, id);
    if (!existing) return false;
    if (existing.deletedAt === null) return true;
    await tx.restoreChannelTransfer(userId, id);
    await validateAffectedPayCycles(tx, userId, [existing.date], "retroactive_channel_conflict");
    return true;
  });
}

function staleRecord(id: number): ChannelLedgerConflict {
  return new ChannelLedgerConflict("stale_record", "record changed since it was read", { channelId: id });
}

function assertPositiveIntegerAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new ChannelTransferValidationError("amount must be positive integer piasters");
}

export type RecurringChannelSplitInput = {
  sourceChannelId: number;
  mode: RecurringSplitMode;
  destinations: RecurringSplitDestination[];
};

export async function saveRecurringChannelSplit(db: Db, userId: number, input: RecurringChannelSplitInput, today: string = todayCairo()): Promise<RecurringChannelSplit> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const saved = await validateAndSaveRecurringSplitInTransaction(tx, userId, input);
    await validateAffectedPayCycles(tx, userId, [today], "insufficient_channel_funds", today);
    return saved;
  });
}

export async function listRecurringChannelSplits(db: Db, userId: number): Promise<RecurringChannelSplit[]> {
  return db.listRecurringChannelSplits(userId);
}

export async function deleteRecurringChannelSplit(db: Db, userId: number, sourceChannelId: number, today: string = todayCairo()): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const removed = await tx.deleteRecurringChannelSplit(userId, sourceChannelId);
    await validateAffectedPayCycles(tx, userId, [today], "retroactive_channel_conflict", today);
    return removed;
  });
}

async function validateRecurringSplit(tx: Db, userId: number, input: RecurringChannelSplitInput): Promise<RecurringSplitDestination[]> {
  const user = await getUser(tx, userId);
  if (input.sourceChannelId === user.incomePlan?.pending?.channelId && input.sourceChannelId !== user.incomeReceivingChannelId) {
    throw new ChannelTransferValidationError("channel is scheduled to receive salary");
  }
  if (!Number.isInteger(input.sourceChannelId) || input.sourceChannelId <= 0) throw new ChannelTransferValidationError("invalid source channel");
  await assertChannelCanReceiveNewRecord(tx, userId, input.sourceChannelId);
  if (input.destinations.length === 0) throw new ChannelTransferValidationError("at least one destination is required");
  if (input.destinations.length > 50) throw new ChannelTransferValidationError("too many destinations");

  const seen = new Set<number>();
  for (const destination of input.destinations) {
    if (!Number.isInteger(destination.channelId) || destination.channelId <= 0) throw new ChannelTransferValidationError("invalid destination channel");
    if (destination.channelId === input.sourceChannelId) throw new ChannelTransferValidationError("source cannot also be destination");
    if (seen.has(destination.channelId)) throw new ChannelTransferValidationError("duplicate destination");
    seen.add(destination.channelId);
    await assertChannelCanReceiveNewRecord(tx, userId, destination.channelId);

    if (input.mode === "percentage") {
      if (destination.flatAmount !== undefined) throw new ChannelTransferValidationError("flat amount not allowed in percentage mode");
      if (!Number.isInteger(destination.shareBasisPoints) || (destination.shareBasisPoints ?? 0) <= 0 || (destination.shareBasisPoints ?? 0) > 10_000) {
        throw new ChannelTransferValidationError("invalid percentage share");
      }
    } else if (input.mode === "flat_amount") {
      if (destination.shareBasisPoints !== undefined) throw new ChannelTransferValidationError("percentage share not allowed in flat amount mode");
      if (!Number.isInteger(destination.flatAmount) || (destination.flatAmount ?? 0) <= 0) throw new ChannelTransferValidationError("invalid flat amount");
    } else {
      throw new ChannelTransferValidationError("invalid recurring split mode");
    }
  }

  if (input.mode === "percentage" && sumAmounts(input.destinations.map((destination) => destination.shareBasisPoints ?? 0)) > 10_000) {
    throw new ChannelTransferValidationError("percentage shares exceed 100%");
  }
  return input.destinations;
}

function sumAmounts(values: number[]): number {
  return values.reduce((total, amount) => total + amount, 0);
}

/** Renames one channel in place, so its transactions, transfers and split references keep pointing at it. */
export async function renameSpendingChannel(db: Db, userId: number, channelId: number, kindName: string): Promise<SpendingChannel> {
  const trimmed = kindName.trim();
  if (!trimmed) throw new ChannelTransferValidationError("channel name is required");
  const normalized = normalizedKindName(trimmed);
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const channel = await tx.findSpendingChannel(userId, channelId);
    if (!channel) throw new ChannelTransferValidationError("unknown channel");
    const sibling = (await tx.listSpendingChannels(userId, true)).find(
      (candidate) => candidate.id !== channelId && candidate.normalizedKindName === normalized,
    );
    if (sibling) throw new ChannelTransferValidationError("channel name already exists");
    if (!(await tx.renameSpendingChannel(userId, channelId, trimmed, normalized))) {
      throw new ChannelTransferValidationError("unknown channel");
    }
    return { ...channel, kindName: trimmed, normalizedKindName: normalized };
  });
}

export async function replaceSpendingChannels(db: Db, userId: number, kindNames: string[]): Promise<SpendingChannel[]> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const currentIncomeReceivingChannelId = (await getUser(tx, userId)).incomeReceivingChannelId;
    const currentReceivingChannel = currentIncomeReceivingChannelId === null ? null : await tx.findSpendingChannel(userId, currentIncomeReceivingChannelId);

    if (currentIncomeReceivingChannelId !== null && (!currentReceivingChannel || !hasKindName(kindNames, currentReceivingChannel.kindName))) {
      await tx.updateUser(userId, { incomeReceivingChannelId: null });
      await tx.deleteRecurringChannelSplit(userId, currentIncomeReceivingChannelId);
    }
    await pruneRecurringReferencesForKinds(tx, userId, kindNames);

    return replaceSpendingChannelsInTransaction(tx, userId, kindNames);
  });
}

async function pruneRecurringReferencesForKinds(tx: Db, userId: number, kindNames: string[]): Promise<void> {
  const [recurringSplits, channels] = await Promise.all([tx.listRecurringChannelSplits(userId), tx.listSpendingChannels(userId, true)]);
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));

  for (const split of recurringSplits) {
    const sourceChannel = channelById.get(split.sourceChannelId);
    let canKeep = sourceChannel !== undefined && hasKindName(kindNames, sourceChannel.kindName);
    if (canKeep) {
      for (const destination of split.destinations) {
        const destinationChannel = channelById.get(destination.channelId);
        if (!destinationChannel || !hasKindName(kindNames, destinationChannel.kindName)) {
          canKeep = false;
          break;
        }
      }
    }
    if (!canKeep) await tx.deleteRecurringChannelSplit(userId, split.sourceChannelId);
  }
}

async function replaceSpendingChannelsInTransaction(tx: Db, userId: number, kindNames: string[]): Promise<SpendingChannel[]> {
  const selected = new Map<string, string>();
  for (const rawName of kindNames) {
    const kindName = rawName.trim();
    if (!kindName) continue;
    selected.set(normalizedKindName(kindName), kindName);
  }

  const existing = await tx.listSpendingChannels(userId, true);
  const pendingSource = (await getUser(tx, userId)).incomePlan?.pending?.channelId;
  if (existing.some(channel => channel.id === pendingSource && !selected.has(channel.normalizedKindName))) {
    throw new ChannelTransferValidationError("channel is scheduled to receive salary");
  }
  const existingByKind = new Map(existing.map((channel) => [channel.normalizedKindName, channel]));

  for (const [normalizedName, kindName] of selected) {
    const current = existingByKind.get(normalizedName);
    if (current) await tx.setSpendingChannelArchived(userId, current.id, false);
    else await tx.createSpendingChannel(userId, kindName, normalizedName);
  }

  for (const channel of existing) {
    if (selected.has(channel.normalizedKindName) || channel.archived) continue;
    const references = await tx.spendingChannelReferences(userId, channel.id);
    if (references > 0) await tx.setSpendingChannelArchived(userId, channel.id, true);
    else await tx.removeSpendingChannel(userId, channel.id);
  }

  return tx.listSpendingChannels(userId);
}

export type ChannelSetupDestination = { kindName: string; shareBasisPoints?: number; flatAmount?: number };
export type ChannelSetupSplit = { mode: RecurringSplitMode; destinations: ChannelSetupDestination[] };
export type SaveChannelSetupInput = {
  kindNames: string[];
  incomeReceivingChannelKindName: string | null;
  incomeSplit: ChannelSetupSplit | null;
};

export async function saveChannelSetup(db: Db, userId: number, input: SaveChannelSetupInput, today: string = todayCairo()) {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const { incomeSplit } = input;
    const currentIncomeReceivingChannelId = (await getUser(tx, userId)).incomeReceivingChannelId;
    const receivingKindName = requireKindName(input.incomeReceivingChannelKindName, "income receiving channel");

    if (!hasKindName(input.kindNames, receivingKindName)) throw new ChannelTransferValidationError("income receiving channel is not selected");
    if (currentIncomeReceivingChannelId !== null) await tx.deleteRecurringChannelSplit(userId, currentIncomeReceivingChannelId);

    await tx.updateUser(userId, { incomeReceivingChannelId: null });
    await replaceSpendingChannelsInTransaction(tx, userId, input.kindNames);

    const channels = await tx.listSpendingChannels(userId, true);
    const source = findChannelByKindName(channels, receivingKindName);
    if (!source) throw new ChannelTransferValidationError("unknown income receiving channel");
    if (source.archived) throw new ChannelTransferValidationError("archived income receiving channel");

    await tx.updateUser(userId, { incomeReceivingChannelId: source.id, lastSpendingChannelId: source.id });
    await adoptCurrentCycleIncome(tx, userId, source.id, today);

    if (incomeSplit === null) {
      await tx.deleteRecurringChannelSplit(userId, source.id);
      await validateAffectedPayCycles(tx, userId, [today], "insufficient_channel_funds", today);
      return { spendingChannels: await tx.listSpendingChannels(userId), incomeReceivingChannelId: source.id, recurringChannelSplit: null };
    }
    if (incomeSplit.destinations.length === 0) throw new ChannelTransferValidationError("at least one destination is required");

    const destinationIds = incomeSplit.destinations.map((destination) => {
      const name = requireKindName(destination.kindName, "destination channel");
      const channel = findChannelByKindName(channels, name);
      if (!channel || channel.archived) throw new ChannelTransferValidationError("unknown destination channel");
      return channel.id;
    });

    const destinations =
      incomeSplit.mode === "percentage"
        ? incomeSplit.destinations.map((destination, index) => ({ channelId: destinationIds[index]!, shareBasisPoints: destination.shareBasisPoints }))
        : incomeSplit.destinations.map((destination, index) => ({ channelId: destinationIds[index]!, flatAmount: destination.flatAmount }));

    const recurringChannelSplit = await validateAndSaveRecurringSplitInTransaction(tx, userId, { sourceChannelId: source.id, mode: incomeSplit.mode, destinations });
    await validateAffectedPayCycles(tx, userId, [today], "insufficient_channel_funds", today);
    return { spendingChannels: await tx.listSpendingChannels(userId), incomeReceivingChannelId: source.id, recurringChannelSplit };
  });
}

/** Assigns this cycle's still-unassigned income to the chosen source, without touching past cycles. */
export async function ensureChannelSalary(tx: Db, user: User, cycle: ReturnType<typeof userCycle>) {
  await ensureSalary(tx, user.id, cycle, { user });
  if (user.incomeReceivingChannelId !== null) {
    await adoptCurrentCycleIncome(tx, user.id, user.incomeReceivingChannelId, cycle.start);
  }
}

async function adoptCurrentCycleIncome(tx: Db, userId: number, sourceChannelId: number, today: string): Promise<void> {
  const user = await getUser(tx, userId);
  const cycle = userCycle(today, user);
  const transactions = await listTxns(tx, userId, cycle.start, cycle.end);
  for (const transaction of transactions) {
    if (transaction.source !== "salary" || transaction.type !== "income" || transaction.spendingChannelId != null) continue;
    await tx.updateTxn(userId, transaction.id, { spendingChannelId: sourceChannelId });
  }
}

async function validateAndSaveRecurringSplitInTransaction(tx: Db, userId: number, input: RecurringChannelSplitInput) {
  const destinations = await validateRecurringSplit(tx, userId, input);
  return tx.upsertRecurringChannelSplit(userId, { ...input, destinations });
}

function requireKindName(kindName: string | null | undefined, label: string): string {
  const trimmed = kindName?.trim() ?? "";
  if (!trimmed) throw new ChannelTransferValidationError(`${label} is required`);
  return trimmed;
}

function hasKindName(kindNames: string[], kindName: string): boolean {
  const normalized = normalizedKindName(kindName);
  return kindNames.some((candidate) => candidate.trim() && normalizedKindName(candidate.trim()) === normalized);
}

function findChannelByKindName(channels: SpendingChannel[], kindName: string) {
  const normalized = normalizedKindName(kindName);
  return channels.find((channel) => channel.normalizedKindName === normalized);
}

export async function listSpendingChannels(db: Db, userId: number, includeArchived = false): Promise<SpendingChannel[]> {
  return db.listSpendingChannels(userId, includeArchived);
}

function normalizedKindName(kindName: string): string {
  return foldText(kindName);
}

export async function assertChannelCanReceiveNewRecord(tx: Db, userId: number, channelId: number): Promise<void> {
  if (!Number.isInteger(channelId) || channelId <= 0) throw channelConflict("unknown_channel", channelId);
  const channel = await tx.findSpendingChannel(userId, channelId);
  if (!channel) throw channelConflict("unknown_channel", channelId);
  if (channel.archived) throw channelConflict("archived_channel", channelId);
}

/** The channel a record falls back to when it names none: the last-used one, else the income source. */
export async function resolveDefaultChannel(tx: Db, userId: number): Promise<number | null> {
  const channels = await tx.listSpendingChannels(userId);
  if (channels.length === 0) return null;
  const user = await getUser(tx, userId);
  const preferred = [user.lastSpendingChannelId, user.incomeReceivingChannelId].find(
    (candidate): candidate is number => candidate !== null && channels.some((channel) => channel.id === candidate),
  );
  return preferred ?? channels[0]!.id;
}

function channelConflict(reason: "unknown_channel" | "archived_channel", channelId: number): ChannelLedgerConflict {
  return new ChannelLedgerConflict(reason, reason === "unknown_channel" ? "unknown spending channel" : "archived spending channel", {
    channelId,
  });
}

type CycleContext = {
  cycle: ReturnType<typeof userCycle>;
  transactions: Awaited<ReturnType<typeof listTxns>>;
  transfers: Awaited<ReturnType<Db["listChannelTransfers"]>>;
  channels: SpendingChannel[];
  openings: ChannelOpeningEntry[];
  /** Every receipt of the user; a deleted one no longer counts. */
  receipts: ChannelReceipt[];
};

export async function loadCycleContext(tx: Db, userId: number, cycle: ReturnType<typeof userCycle>): Promise<CycleContext> {
  const [transactions, transfers, channels, openings, receipts] = await Promise.all([
    listTxns(tx, userId, cycle.start, cycle.end),
    tx.listChannelTransfers(userId, cycle.start, cycle.end),
    tx.listSpendingChannels(userId, true),
    tx.listChannelOpenings(userId),
    channelReceipts(tx, userId),
  ]);
  return { cycle, transactions, transfers, channels, openings, receipts };
}

function transferFlows(transfers: CycleContext["transfers"]): { id: number; amount: number; fromChannelId: number; toChannelId: number }[] {
  return transfers.map((transfer) => ({ id: transfer.id, amount: transfer.amount, fromChannelId: transfer.fromChannelId, toChannelId: transfer.toChannelId }));
}

function allocationFlows(rows: ChannelAllocationRow[]): ChannelAllocationFlow[] {
  return rows.filter((row) => row.appliedAmount > 0).map((row) => ({ fromChannelId: row.sourceChannelId, channelId: row.channelId, amount: row.appliedAmount }));
}

function cycleOpenings(openings: ChannelOpeningEntry[], cycle: ReturnType<typeof userCycle>): ChannelOpeningBalance[] {
  return openings
    .filter((opening) => opening.date >= cycle.start && opening.date <= cycle.end)
    .map((opening) => ({ channelId: opening.channelId, amount: opening.amount }));
}

/**
 * The live receipts dated inside one window, as channel inflows.
 *
 * A receipt is recorded channel money, never income: the projection adds it to the channel's
 * remaining without touching its income, so the Income Split and Safe-to-Spend never see it.
 * A receipt with no channel (the user has no channels) has nothing to add.
 */
type ChannelReceipt = Pick<BorrowedMoneyReceipt, "id" | "channelId" | "date" | "amount" | "deletedAt"> & {
  kind?: ChannelBorrowedInflow["kind"];
};

export async function channelReceipts(tx: Db, userId: number): Promise<ChannelReceipt[]> {
  const [receipts, payouts] = await Promise.all([
    listBorrowedMoneyReceipts(tx, userId),
    tx.listGameyaPayouts(userId),
  ]);
  return [...receipts, ...payouts.map((p) => ({
    id: p.id, date: p.date, amount: p.amount, channelId: p.spendingChannelId, deletedAt: null, kind: "gameya" as const,
  }))];
}

export function borrowedInflows(receipts: ChannelReceipt[], window: { start: string; end: string }): ChannelBorrowedInflow[] {
  const inflows: ChannelBorrowedInflow[] = [];
  for (const receipt of receipts) {
    if (receipt.deletedAt !== null || receipt.channelId === null) continue;
    if (receipt.date < window.start || receipt.date > window.end) continue;
    inflows.push({ kind: receipt.kind, id: receipt.id, channelId: receipt.channelId, amount: receipt.amount });
  }
  return inflows;
}

function salaryEntries(context: CycleContext) {
  return context.transactions.filter(row => row.type === "income" && row.source === "salary");
}

function deriveAllocations(context: CycleContext, splits: RecurringChannelSplit[]) {
  const rows: ChannelAllocationRow[] = [];
  const seenDestinations = new Set<number>();

  for (const split of splits) {
    const income = salaryEntries(context).filter(row => row.spendingChannelId === split.sourceChannelId)
      .reduce((total, row) => total + row.amount, 0);
    const built = buildChannelAllocation({
      mode: split.mode,
      income,
      destinations: split.destinations.map((destination) => ({
        channelId: destination.channelId,
        ...(split.mode === "percentage" ? { shareBasisPoints: destination.shareBasisPoints ?? 0 } : { flatAmount: destination.flatAmount ?? 0 }),
      })),
    });
    for (const share of built.allocations) {
      if (share.channelId === split.sourceChannelId) throw new ChannelTransferValidationError("source cannot also be destination");
      if (seenDestinations.has(share.channelId)) throw new ChannelTransferValidationError("a channel is the destination of more than one split");
      seenDestinations.add(share.channelId);
      if (share.requested === 0 && share.applied === 0) continue;
      rows.push({
        sourceChannelId: split.sourceChannelId,
        channelId: share.channelId,
        mode: split.mode,
        requestedAmount: share.requested,
        appliedAmount: share.applied,
      });
    }
  }

  return rows;
}

function allocationConflicts(context: CycleContext, allocations: ChannelAllocationRow[]) {
  return findNegativeChannelBalances(
    context.channels.map(channel => channel.id), context.transactions, transferFlows(context.transfers),
    allocationFlows(allocations), cycleOpenings(context.openings, context.cycle),
    borrowedInflows(context.receipts, context.cycle),
  );
}

/** Resolve the same allocation as the manual workflow without persisting it. */
export async function readCycleAllocations(tx: Db, userId: number, context: CycleContext, today: string, splits?: RecurringChannelSplit[]) {
  const { cycle } = context;
  if (today < cycle.start || today > cycle.end) {
    return { rows: await tx.listChannelAllocations(userId, cycle.start), conflict: false };
  }
  const rows = deriveAllocations(context, splits ?? await tx.listRecurringChannelSplits(userId));
  if (allocationConflicts(context, rows).length) {
    return { rows: await tx.listChannelAllocations(userId, cycle.start), conflict: true };
  }
  return { rows, conflict: false };
}

export async function cycleAllocations(tx: Db, userId: number, context: CycleContext, today: string) {
  const result = await readCycleAllocations(tx, userId, context, today);
  if (today >= context.cycle.start && today <= context.cycle.end && !result.conflict) {
    await tx.replaceChannelAllocations(userId, context.cycle.start, result.rows);
  }
  return result;
}

function projectLoadedChannels(context: CycleContext, allocations: ChannelAllocationRow[]) {
  return projectChannelCycle(
    context.channels.map((channel) => channel.id), context.transactions,
    transferFlows(context.transfers), allocationFlows(allocations),
    cycleOpenings(context.openings, context.cycle), borrowedInflows(context.receipts, context.cycle),
  );
}

/** Read the profile and split rules as they would appear after due plan activation. */
export async function readEffectiveChannelProfile(db: Db, userId: number, today: string) {
  const stored = await db.getUser(userId);
  if (!stored) throw new Error("Profile unavailable");
  const user = effectiveIncomeProfile(stored, today);
  let splits = await db.listRecurringChannelSplits(userId);
  const oldSource = stored.incomeReceivingChannelId;
  const newSource = user.incomeReceivingChannelId;
  if (oldSource !== null && newSource !== null && oldSource !== newSource) {
    const oldSplit = splits.find((split) => split.sourceChannelId === oldSource);
    if (oldSplit) {
      const destinations = oldSplit.destinations.filter((part) => part.channelId !== newSource);
      splits = splits.filter((split) => split.sourceChannelId !== oldSource && (destinations.length === 0 || split.sourceChannelId !== newSource));
      if (destinations.length) splits.push({ ...oldSplit, sourceChannelId: newSource, destinations });
    }
  }
  return { user, splits };
}

/** Live cycle balances without the materialization performed by the overview page. */
export async function readChannelBalances(db: Db, userId: number, date: string, today: string) {
  const { user, splits } = await readEffectiveChannelProfile(db, userId, today);
  const context = await loadCycleContext(db, userId, userCycle(date, user));
  if (today >= context.cycle.start && today <= context.cycle.end) {
    // Mirror ensureChannelSalary in memory. A pending plan is activated separately
    // before salary materialization, so its future cycle must not be created here.
    const pending = user.incomePlan?.pending;
    if (!pending || context.cycle.start < pending.from) {
      const salary = await pendingSalary(db, userId, context.cycle, { user });
      if (salary) context.transactions.push({ ...salary.row, id: -1, nature: salary.nature, essential: salary.essential });
    }
    if (user.incomeReceivingChannelId !== null) {
      context.transactions = context.transactions.map((row) => row.type === "income" && row.source === "salary" && row.spendingChannelId == null
        ? { ...row, spendingChannelId: user.incomeReceivingChannelId } : row);
    }
  }
  const allocation = await readCycleAllocations(db, userId, context, today, splits);
  const salaryIncomeByChannel = new Map<number, number>();
  for (const row of salaryEntries(context)) {
    if (row.spendingChannelId == null) continue;
    salaryIncomeByChannel.set(row.spendingChannelId, (salaryIncomeByChannel.get(row.spendingChannelId) ?? 0) + row.amount);
  }
  return {
    cycle: context.cycle,
    channels: context.channels,
    projection: projectLoadedChannels(context, allocation.rows),
    allocation,
    salaryIncomeByChannel,
    incomeReceivingChannelId: user.incomeReceivingChannelId,
  };
}

async function validateAffectedPayCycles(
  tx: Db,
  userId: number,
  dates: string[],
  reason: "insufficient_channel_funds" | "retroactive_channel_conflict" = "retroactive_channel_conflict",
  today: string = todayCairo(),
): Promise<void> {
  if (dates.length === 0) return;
  const user = await getUser(tx, userId);
  const cycleStarts = [...new Set(dates.map((date) => userCycle(date, user).start))].sort();

  for (const payCycle of cycleStarts) {
    const cycle = userCycle(payCycle, user);
    const context = await loadCycleContext(tx, userId, cycle);
    const current = today >= cycle.start && today <= cycle.end;
    const allocations = current ? deriveAllocations(context, await tx.listRecurringChannelSplits(userId))
      : await tx.listChannelAllocations(userId, cycle.start);
    const conflicts = allocationConflicts(context, allocations);
    if (conflicts.length > 0) {
      throw new ChannelLedgerConflict(reason, "channel Pay Cycle would contain negative remaining", { payCycle, conflicts });
    }
    if (current) await tx.replaceChannelAllocations(userId, cycle.start, allocations);
  }
}

/** Re-runs the ledger check for the given dates; used by goal contributions after their transfer. */
export async function assertNonNegativeCycles(tx: Db, userId: number, dates: string[], today: string = todayCairo()): Promise<void> {
  await validateAffectedPayCycles(tx, userId, dates, "insufficient_channel_funds", today);
}

export type ChannelOverviewGoal = {
  id: number;
  name: string;
  target: number;
  saved: number;
  remaining: number;
  deadline: string | null;
  monthlyContribution: number;
  neededPerMonth: number;
  savingsChannelId: number | null;
  savingsChannelName: string | null;
  savingsChannelArchived: boolean;
};

export type ChannelOverview = {
  today: string;
  payCycle: ReturnType<typeof userCycle>;
  isCurrent: boolean;
  incomeReceivingChannelId: number | null;
  channels: Array<{
    channelId: number;
    kindName: string;
    archived: boolean;
    incomeReceived: number;
    openingBalance: number;
    transfersIn: number;
    transfersOut: number;
    /** Borrowed money received on this channel: recorded money, but not income. */
    borrowedIn: number;
    gameyaIn?: number;
    expenses: number;
    remaining: number;
    requested: number;
    applied: number;
    mode: ChannelSplitMode | null;
    goalClaims: number;
  }>;
  unassigned: { income: number; expenses: number; remaining: number };
  totals: { income: number; expenses: number; remaining: number; borrowedIn: number };
  allocation: { salary: number; delayed: boolean; allocated: number; requested: number; sourceRetained: number };
  transfers: Array<{ id: number; date: string; amount: number; fromChannelId: number; toChannelId: number; note: string }>;
  openingEntries: ChannelOpeningEntry[];
  /** Recorded income or spending in this cycle that still has no channel (legacy records). */
  unassignedRecords: Array<{ id: number; date: string; amount: number; type: "income" | "expense"; merchantNorm: string; note: string }>;
  /** The Income Split rule itself, so /channels can edit what /setup saved. */
  incomeSplit: { sourceChannelId: number; mode: ChannelSplitMode; destinations: Array<{ channelId: number; kindName: string; shareBasisPoints?: number; flatAmount?: number }> } | null;
  goals: ChannelOverviewGoal[];
  goalNeed: { totalMonthly: number; monthlyAvailable: number; warning: boolean };
  savings: { channelIds: number[]; actual: number; claimed: number; unattributed: number; spentThisCycle: number };
  cycles: Array<{ start: string; end: string }>;
};

const ALL_DATES = { from: "0000-01-01", to: "9999-12-31" } as const;

/**
 * Everything the /channels page needs for one Pay Cycle in a single call: the frozen allocation,
 * the projection, manual transfers, goal claims and the savings view.
 */
export async function channelOverview(db: Db, userId: number, date: string = todayCairo(), today: string = todayCairo()): Promise<ChannelOverview> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const user = await getUser(tx, userId);
    const cycle = userCycle(date, user);
    if (today >= cycle.start && today <= cycle.end) await ensureChannelSalary(tx, user, cycle);
    const context = await loadCycleContext(tx, userId, cycle);
    const salary = salaryEntries(context).reduce((total, row) => total + row.amount, 0);
    const { rows: allocations } = await cycleAllocations(tx, userId, context, today);
    const projection = projectLoadedChannels(context, allocations);

    let goals = await listGoals(tx, userId);
    if (goals.some((goal) => goal.savingsConvertedAt === null && goal.saved > 0 && goal.savingsChannelId !== null)) {
      await convertLegacyGoalSavings(tx, userId, goals, today);
      goals = await listGoals(tx, userId);
    }

    const [lifetimeTxns, lifetimeTransfers, lifetimeAllocations] = await Promise.all([
      listTxns(tx, userId, ALL_DATES.from, ALL_DATES.to),
      tx.listChannelTransfers(userId, ALL_DATES.from, ALL_DATES.to),
      tx.listAllChannelAllocations(userId),
    ]);
    const lifetime = projectChannelCycle(
      context.channels.map((channel) => channel.id),
      lifetimeTxns,
      transferFlows(lifetimeTransfers),
      allocationFlows(lifetimeAllocations),
      context.openings.map((opening) => ({ channelId: opening.channelId, amount: opening.amount })),
      borrowedInflows(context.receipts, { start: ALL_DATES.from, end: ALL_DATES.to }),
    );
    const lifetimeByChannel = new Map(lifetime.channels.map((channel) => [channel.channelId, channel]));

    const channelById = new Map(context.channels.map((channel) => [channel.id, channel]));
    const allocationByChannel = new Map(allocations.map((row) => [row.channelId, row]));
    const claimsByChannel = new Map<number, number>();
    for (const goal of goals) {
      if (goal.savingsChannelId === null) continue;
      claimsByChannel.set(goal.savingsChannelId, (claimsByChannel.get(goal.savingsChannelId) ?? 0) + goal.saved);
    }

    const projectionByChannel = new Map(projection.channels.map((channel) => [channel.channelId, channel]));
    const channels = context.channels
      .filter((channel) => !channel.archived || projectionByChannel.has(channel.id) || allocationByChannel.has(channel.id))
      .map((channel) => {
        const row = projectionByChannel.get(channel.id)!;
        const allocation = allocationByChannel.get(channel.id);
        return {
          channelId: channel.id,
          kindName: channel.kindName,
          archived: channel.archived,
          incomeReceived: row.incomeReceived,
          openingBalance: row.openingBalance,
          transfersIn: row.transfersIn,
          transfersOut: row.transfersOut,
          borrowedIn: row.borrowedIn,
          gameyaIn: row.gameyaIn,
          expenses: row.expenses,
          remaining: row.remaining,
          requested: allocation?.requestedAmount ?? 0,
          applied: allocation?.appliedAmount ?? 0,
          mode: allocation?.mode ?? null,
          goalClaims: claimsByChannel.get(channel.id) ?? 0,
        };
      });

    const fundingChannelIds = [...new Set(goals.map((goal) => goal.savingsChannelId).filter((id): id is number => id !== null))];
    const goalViews: ChannelOverviewGoal[] = goals.map((goal) => {
      const remaining = Math.max(0, goal.target - goal.saved);
      const channel = goal.savingsChannelId === null ? null : channelById.get(goal.savingsChannelId) ?? null;
      return {
        id: goal.id,
        name: goal.name,
        target: goal.target,
        saved: goal.saved,
        remaining,
        deadline: goal.deadline,
        monthlyContribution: goal.monthlyContribution,
        neededPerMonth: remaining === 0 ? 0 : goal.deadline === null ? goal.monthlyContribution : Math.ceil(remaining / monthsBetween(today, goal.deadline)),
        savingsChannelId: goal.savingsChannelId,
        savingsChannelName: channel?.kindName ?? null,
        savingsChannelArchived: channel?.archived ?? false,
      };
    });

    const fixedTotal = (await listFixedItems(tx, userId)).reduce((total, item) => total + item.expectedAmount, 0);
    const allocatedToNonGoal = allocations.reduce(
      (total, row) => total + (fundingChannelIds.includes(row.channelId) ? 0 : row.appliedAmount),
      0,
    );
    const totalMonthly = goalViews.reduce((total, goal) => total + goal.neededPerMonth, 0);
    const monthlyAvailable = Math.max(0, projection.totalIncome - fixedTotal - allocatedToNonGoal);

    let actual = 0;
    let unattributed = 0;
    for (const channelId of fundingChannelIds) {
      const money = lifetimeByChannel.get(channelId)?.remaining ?? 0;
      actual += money;
      unattributed += Math.max(0, money - (claimsByChannel.get(channelId) ?? 0));
    }
    const claimed = fundingChannelIds.reduce((total, channelId) => total + (claimsByChannel.get(channelId) ?? 0), 0);
    const spentThisCycle = projection.channels
      .filter((channel) => fundingChannelIds.includes(channel.channelId))
      .reduce((total, channel) => total + channel.expenses, 0);

    const current = userCycle(today, user);
    const cycles = [current, ...previousCycles(today, user, 11)].map((c) => ({ start: c.start, end: c.end }));

    const allocatedTotal = allocations.reduce((total, row) => total + row.appliedAmount, 0);
    const splits = await tx.listRecurringChannelSplits(userId);
    const splitView = splits
      .map((split) => ({
        sourceChannelId: split.sourceChannelId,
        mode: split.mode as ChannelSplitMode,
        destinations: split.destinations.map((destination) => ({
          channelId: destination.channelId,
          kindName: channelById.get(destination.channelId)?.kindName ?? `#${destination.channelId}`,
          ...(destination.shareBasisPoints === null ? {} : { shareBasisPoints: destination.shareBasisPoints }),
          ...(destination.flatAmount === null ? {} : { flatAmount: destination.flatAmount }),
        })),
      }))
      .find((split) => split.sourceChannelId === user.incomeReceivingChannelId) ?? null;

    return {
      today,
      payCycle: cycle,
      isCurrent: today >= cycle.start && today <= cycle.end,
      incomeReceivingChannelId: salaryEntries(context)[0]?.spendingChannelId ?? allocations[0]?.sourceChannelId ?? user.incomeReceivingChannelId,
      channels,
      unassigned: projection.unassigned,
      totals: {
        income: projection.totalIncome,
        expenses: projection.totalExpenses,
        remaining: projection.totalRemaining,
        borrowedIn: projection.channels.reduce((total, channel) => total + channel.borrowedIn, 0),
      },
      allocation: {
        allocated: allocatedTotal,
        requested: allocations.reduce((total, row) => total + row.requestedAmount, 0),
        salary,
        delayed: user.incomePlan?.delayed?.[cycle.start] !== undefined,
        sourceRetained: Math.max(0, salary - allocatedTotal),
      },
      transfers: context.transfers.map((transfer) => ({
        id: transfer.id,
        date: transfer.date,
        amount: transfer.amount,
        fromChannelId: transfer.fromChannelId,
        toChannelId: transfer.toChannelId,
        note: transfer.note,
      })),
      openingEntries: context.openings,
      unassignedRecords: context.transactions
        .filter((transaction) => (transaction.spendingChannelId ?? null) === null)
        .map((transaction) => ({
          id: transaction.id,
          date: transaction.date,
          amount: transaction.amount,
          type: transaction.type,
          merchantNorm: transaction.merchantNorm,
          note: transaction.note,
        })),
      incomeSplit: splitView,
      goals: goalViews,
      goalNeed: { totalMonthly, monthlyAvailable, warning: totalMonthly > monthlyAvailable },
      savings: { channelIds: fundingChannelIds, actual, claimed, unattributed, spentThisCycle },
      cycles,
    };
  });
}

/** Converts pre-contribution goal balances into labelled opening entries, once per goal. */
export async function convertLegacyGoalSavings(tx: Db, userId: number, goals: Awaited<ReturnType<typeof listGoals>>, today: string): Promise<void> {
  for (const goal of goals) {
    if (goal.savingsChannelId === null || goal.savingsConvertedAt !== null || goal.saved <= 0) continue;
    await tx.insertChannelOpeningEntry(userId, {
      channelId: goal.savingsChannelId,
      date: today,
      amount: goal.saved,
      label: `Converted goal savings · ${goal.name}`,
    });
    await tx.updateGoalSavings(userId, goal.id, { savingsConvertedAt: Math.floor(Date.now() / 1000) });
  }
  const user = await getUser(tx, userId);
  if (user.legacyGoalsConvertedAt === null) await tx.updateUser(userId, { legacyGoalsConvertedAt: Math.floor(Date.now() / 1000) });
}

export type { ChannelConflict };

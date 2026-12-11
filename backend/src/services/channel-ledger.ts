import { findNegativeChannelBalances, projectChannelCycle, type ChannelConflict } from "@masroof/domain/channel-ledger";
import { buildChannelSplitProposal } from "@masroof/domain/channel-split";
import { cycleFor } from "@masroof/domain/cycle";
import { foldText } from "@masroof/domain/text";
import type { Db } from "../db/client";
import { batchExists, getUser, insertTxns, listTxns, type NewTxn, type TxnPatch } from "../db/repo";
import type { ChannelTransferPatch, NewChannelTransfer, RecurringChannelSplit, RecurringSplitDestination, RecurringSplitMode, SpendingChannel } from "../db/types";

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

export async function insertChannelAwareTxnsInTransaction(tx: Db, userId: number, batchId: string, rows: NewTxn[]): Promise<number[]> {
  if (rows.length === 0) return [];
  if (await batchExists(tx, userId, batchId)) return insertTxns(tx, userId, batchId, rows);

  for (const row of rows) await assertChannelCanReceiveNewRecord(tx, userId, row.spendingChannelId ?? null);
  const saved = await insertTxns(tx, userId, batchId, rows);
  await validateAffectedPayCycles(tx, userId, rows.map((row) => row.date), "insufficient_channel_funds");
  return saved;
}

export type ChannelAwareTxnPatch = TxnPatch & { expectedRevision?: number };

export async function updateChannelAwareTxn(db: Db, userId: number, id: number, patch: ChannelAwareTxnPatch): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, (tx) => updateChannelAwareTxnInTransaction(tx, userId, id, patch));
}

export async function updateChannelAwareTxnInTransaction(tx: Db, userId: number, id: number, patch: ChannelAwareTxnPatch): Promise<boolean> {
  const existing = await tx.getTxnChannelState(userId, id);
  if (!existing || existing.deletedAt !== null) return false;
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== existing.revision) throw staleRecord(id);

  const affectedDates = [existing.date];
  if (patch.date !== undefined) affectedDates.push(patch.date);

  if (patch.spendingChannelId !== undefined && patch.spendingChannelId !== null && patch.spendingChannelId !== existing.spendingChannelId) {
    await assertChannelCanReceiveNewRecord(tx, userId, patch.spendingChannelId);
  }

  const { expectedRevision: _expectedRevision, ...transactionPatch } = patch;
  if (Object.keys(transactionPatch).length === 0) return true;
  const updated = await tx.updateTxn(userId, id, transactionPatch);
  if (!updated) return false;
  await validateAffectedPayCycles(tx, userId, affectedDates);
  return true;
}

export async function deleteChannelAwareTxn(db: Db, userId: number, id: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existing = await tx.getTxnChannelState(userId, id);
    if (!existing) return false;
    if (existing.deletedAt !== null) return true;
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
      await tx.softDeleteTxn(userId, id);
      affectedDates.push(existing.date);
    }
    for (const id of restoreIds) {
      const existing = await tx.getTxnChannelState(userId, id);
      if (!existing || existing.deletedAt === null) continue;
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
    await tx.restoreTxn(userId, id);
    await validateAffectedPayCycles(tx, userId, [existing.date]);
    return true;
  });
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
  const payCycle = cycleFor(today, user.payDay);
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
    const payCycle = cycleFor(today, user.payDay);
    if (existing.date < payCycle.start || existing.date > payCycle.end) throw new ChannelTransferValidationError("income is not in current Pay Cycle");

    await assertChannelCanReceiveNewRecord(tx, userId, sourceChannelId);
    await updateChannelAwareTxnInTransaction(tx, userId, incomeId, { spendingChannelId: sourceChannelId });
    await tx.updateUser(userId, { incomeReceivingChannelId: sourceChannelId });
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

export async function saveRecurringChannelSplit(db: Db, userId: number, input: RecurringChannelSplitInput): Promise<RecurringChannelSplit> {
  return runChannelLedgerTransaction(db, userId, (tx) => validateAndSaveRecurringSplitInTransaction(tx, userId, input));
}

export async function listRecurringChannelSplits(db: Db, userId: number): Promise<RecurringChannelSplit[]> {
  return db.listRecurringChannelSplits(userId);
}

export async function deleteRecurringChannelSplit(db: Db, userId: number, sourceChannelId: number): Promise<boolean> {
  return runChannelLedgerTransaction(db, userId, (tx) => tx.deleteRecurringChannelSplit(userId, sourceChannelId));
}

export async function recurringChannelSplitProposal(db: Db, userId: number, sourceChannelId: number, payCycleStart: string) {
  return runChannelLedgerTransaction(db, userId, (tx) => recurringChannelSplitProposalInTransaction(tx, userId, sourceChannelId, payCycleStart));
}

export type ConfirmRecurringChannelSplitInput = {
  sourceChannelId: number;
  payCycleStart: string;
  amounts?: { channelId: number; amount: number }[];
};

export async function confirmRecurringChannelSplit(db: Db, userId: number, input: ConfirmRecurringChannelSplitInput): Promise<number[]> {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const { sourceChannelId, payCycleStart, amounts } = input;
    const split = await requireRecurringSplit(tx, userId, sourceChannelId);
    const user = await getUser(tx, userId);
    const payCycle = cycleFor(payCycleStart, user.payDay);
    const keyFor = (channelId: number) => recurringTransferKey(split.id, payCycle.start, channelId);
    const savedFor = async (keys: string[]) => Promise.all(keys.map((key) => tx.findChannelTransferByRecurringKey(userId, key)));
    const proposal = await recurringChannelSplitProposalInTransaction(tx, userId, sourceChannelId, payCycle.start);
    const requestedAmounts = validatePerCycleAmounts(split, amounts ?? proposal.transfers);
    const requestedKeys = requestedAmounts.map((transfer) => keyFor(transfer.channelId));
    const existingRequested = await savedFor(requestedKeys);
    const alreadySaved = existingRequested.filter((transfer) => transfer !== null);
    const missingAmounts = requestedAmounts.filter((_, index) => existingRequested[index] === null);
    if (missingAmounts.length === 0) return sortedIds(alreadySaved.map((transfer) => transfer.id));

    await assertChannelCanReceiveNewRecord(tx, userId, sourceChannelId);
    for (const transfer of missingAmounts) await assertChannelCanReceiveNewRecord(tx, userId, transfer.channelId);
    const createdIds: number[] = [];

    for (const transfer of missingAmounts) {
      const key = keyFor(transfer.channelId);
      const id = await tx.insertChannelTransfer(userId, {
        date: payCycle.start,
        amount: transfer.amount,
        fromChannelId: sourceChannelId,
        toChannelId: transfer.channelId,
        note: "Recurring Channel Split",
        batchId: key,
        recurringKey: key,
      });
      createdIds.push(id);
    }

    await validateAffectedPayCycles(tx, userId, [payCycle.start], "insufficient_channel_funds");
    return sortedIds([...alreadySaved.map((transfer) => transfer.id), ...createdIds]);
  });
}

function sortedIds(ids: number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

async function recurringChannelSplitProposalInTransaction(tx: Db, userId: number, sourceChannelId: number, payCycleStart: string) {
  const split = await requireRecurringSplit(tx, userId, sourceChannelId);
  const user = await getUser(tx, userId);
  const payCycle = cycleFor(payCycleStart, user.payDay);
  const [transactions, transfers, channels] = await Promise.all([
    listTxns(tx, userId, payCycle.start, payCycle.end),
    tx.listChannelTransfers(userId, payCycle.start, payCycle.end),
    tx.listSpendingChannels(userId, true),
  ]);
  const projection = projectChannelCycle(
    channels.map((channel) => channel.id),
    transactions,
    transfers.map((transfer) => ({ id: transfer.id, amount: transfer.amount, fromChannelId: transfer.fromChannelId, toChannelId: transfer.toChannelId })),
  );
  const source = projection.channels.find((channel) => channel.channelId === sourceChannelId)!;
  const income = source.incomeReceived;
  const built = buildChannelSplitProposal({
    mode: split.mode,
    income,
    destinations: split.destinations.map((destination) => ({
      channelId: destination.channelId,
      ...(split.mode === "percentage" ? { shareBasisPoints: destination.shareBasisPoints ?? 0 } : { flatAmount: destination.flatAmount ?? 0 }),
    })),
  });
  const allocated = sumAmounts(built.transfers.map((transfer) => transfer.amount));
  const sourceRemaining = source.remaining;

  return {
    payCycle,
    mode: split.mode,
    income,
    transfers: built.transfers,
    sourceRetained: Math.max(0, sourceRemaining - allocated),
    shortfall: Math.max(0, allocated - sourceRemaining),
  };
}

async function requireRecurringSplit(tx: Db, userId: number, sourceChannelId: number) {
  const split = await tx.getRecurringChannelSplit(userId, sourceChannelId);
  if (!split) throw new ChannelTransferValidationError("recurring split not found");
  return split;
}

async function validateRecurringSplit(tx: Db, userId: number, input: RecurringChannelSplitInput): Promise<RecurringSplitDestination[]> {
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

function validatePerCycleAmounts(
  split: { destinations: RecurringSplitDestination[] },
  amounts: { channelId: number; amount: number }[],
): { channelId: number; amount: number }[] {
  const destinationIds = new Set(split.destinations.map((destination) => destination.channelId));
  const seen = new Set<number>();
  for (const transfer of amounts) {
    if (!destinationIds.has(transfer.channelId)) throw new ChannelTransferValidationError("unknown recurring destination");
    if (seen.has(transfer.channelId)) throw new ChannelTransferValidationError("duplicate recurring destination");
    if (!Number.isSafeInteger(transfer.amount) || transfer.amount <= 0) throw new ChannelTransferValidationError("invalid recurring amount");
    seen.add(transfer.channelId);
  }
  return [...amounts].sort((a, b) => a.channelId - b.channelId);
}

function recurringTransferKey(splitId: number, payCycleStart: string, channelId: number): string {
  return `recurring:${splitId}:${payCycleStart}:${channelId}`;
}

function sumAmounts(values: number[]): number {
  return values.reduce((total, amount) => total + amount, 0);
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

export async function saveChannelSetup(db: Db, userId: number, input: SaveChannelSetupInput) {
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const { incomeSplit } = input;
    const currentIncomeReceivingChannelId = (await getUser(tx, userId)).incomeReceivingChannelId;
    const receivingKindName = incomeSplit ? requireKindName(input.incomeReceivingChannelKindName, "income receiving channel") : optionalKindName(input.incomeReceivingChannelKindName);

    if (receivingKindName && !hasKindName(input.kindNames, receivingKindName)) throw new ChannelTransferValidationError("income receiving channel is not selected");
    if (incomeSplit === null && currentIncomeReceivingChannelId !== null) await tx.deleteRecurringChannelSplit(userId, currentIncomeReceivingChannelId);
    if (incomeSplit !== null && currentIncomeReceivingChannelId !== null) await tx.deleteRecurringChannelSplit(userId, currentIncomeReceivingChannelId);

    await tx.updateUser(userId, { incomeReceivingChannelId: null });
    await replaceSpendingChannelsInTransaction(tx, userId, input.kindNames);

    const channels = await tx.listSpendingChannels(userId, true);
    const source = receivingKindName ? findChannelByKindName(channels, receivingKindName) : null;
    if (receivingKindName && !source) throw new ChannelTransferValidationError("unknown income receiving channel");
    if (source?.archived) throw new ChannelTransferValidationError("archived income receiving channel");

    await tx.updateUser(userId, { incomeReceivingChannelId: source?.id ?? null });

    if (incomeSplit === null) {
      if (source) await tx.deleteRecurringChannelSplit(userId, source.id);
      return { spendingChannels: await tx.listSpendingChannels(userId), incomeReceivingChannelId: source?.id ?? null, recurringChannelSplit: null };
    }
    if (!source) throw new ChannelTransferValidationError("income receiving channel is required");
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
    return { spendingChannels: await tx.listSpendingChannels(userId), incomeReceivingChannelId: source.id, recurringChannelSplit };
  });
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

function optionalKindName(kindName: string | null | undefined): string | null {
  const trimmed = kindName?.trim() ?? "";
  return trimmed || null;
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

async function assertChannelCanReceiveNewRecord(tx: Db, userId: number, channelId: number | null): Promise<void> {
  if (channelId === null) return;
  if (!Number.isInteger(channelId) || channelId <= 0) throw channelConflict("unknown_channel", channelId);
  const channel = await tx.findSpendingChannel(userId, channelId);
  if (!channel) throw channelConflict("unknown_channel", channelId);
  if (channel.archived) throw channelConflict("archived_channel", channelId);
}

function channelConflict(reason: "unknown_channel" | "archived_channel", channelId: number): ChannelLedgerConflict {
  return new ChannelLedgerConflict(reason, reason === "unknown_channel" ? "unknown spending channel" : "archived spending channel", {
    channelId,
  });
}

async function validateAffectedPayCycles(
  tx: Db,
  userId: number,
  dates: string[],
  reason: "insufficient_channel_funds" | "retroactive_channel_conflict" = "retroactive_channel_conflict",
): Promise<void> {
  if (dates.length === 0) return;
  const user = await getUser(tx, userId);
  const cycleStarts = [...new Set(dates.map((date) => cycleFor(date, user.payDay).start))].sort();

  for (const payCycle of cycleStarts) {
    const cycle = cycleFor(payCycle, user.payDay);
    const [transactions, transfers, channels] = await Promise.all([
      listTxns(tx, userId, payCycle, cycle.end),
      tx.listChannelTransfers(userId, payCycle, cycle.end),
      tx.listSpendingChannels(userId, true),
    ]);
    const conflicts = findNegativeChannelBalances(
      channels.map((channel) => channel.id),
      transactions,
      transfers.map((transfer) => ({ id: transfer.id, amount: transfer.amount, fromChannelId: transfer.fromChannelId, toChannelId: transfer.toChannelId })),
    );
    if (conflicts.length > 0) {
      throw new ChannelLedgerConflict(reason, "channel Pay Cycle would contain negative remaining", { payCycle, conflicts });
    }
  }
}

export type { ChannelConflict };

import { createHash } from "node:crypto";
import type { Db } from "../db/client";
import { effectiveIncomeProfile, userCycle } from "../db/income-plan";
import { getUser } from "../db/repo";
import type { ChannelTransfer, ChannelTransferPatch } from "../db/types";
import { channelChangeInputSchema } from "./channel-change-schema";
import {
  ChannelLedgerConflict, ChannelTransferValidationError, deleteChannelTransfer, deleteRecurringChannelSplit,
  insertChannelTransfer, readChannelBalances, readEffectiveChannelProfile, renameSpendingChannel,
  replaceSpendingChannels, restoreChannelTransfer, runChannelLedgerTransaction, saveChannelSetup,
  saveRecurringChannelSplit, updateChannelTransfer, type RecurringChannelSplitInput, type SaveChannelSetupInput,
} from "./channel-ledger";

export type ChannelChangeInput =
  | { operation: "transfer"; date: string; amount: number; fromChannelId: number; toChannelId: number; note?: string }
  | { operation: "edit_transfer"; id: number; patch: ChannelTransferPatch }
  | { operation: "delete_transfer" | "restore_transfer"; id: number }
  | { operation: "rename"; id: number; kindName: string }
  | { operation: "replace"; kindNames: string[] }
  | { operation: "setup"; input: SaveChannelSetupInput }
  | { operation: "save_split"; input: RecurringChannelSplitInput }
  | { operation: "delete_split"; sourceChannelId: number };

type ChannelSnapshot = {
  channels: { name: string; archived: boolean; remaining: number }[];
  incomeReceivingChannel: string | null;
  splits: { source: string | null; sourceChannelId: number; mode: "percentage" | "flat_amount"; destinations: { name: string | null; channelId: number; shareBasisPoints?: number; flatAmount?: number }[];
    allocation?: { sourceIncome: number; sourceRetained: number; destinations: { name: string | null; requested: number; applied: number }[] } }[];
};
type TransferSnapshot = { date: string; amount: number; from: string; to: string; note: string; revision: number };
export type ChannelChangePreview = {
  date: string;
  before: ChannelSnapshot;
  after: ChannelSnapshot;
  transferBefore: TransferSnapshot | null;
  transferAfter: TransferSnapshot | null;
  otherCycles: { date: string; before: ChannelSnapshot; after: ChannelSnapshot }[];
};

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  }
  return value;
}

export function channelChangeToken(userId: number, input: ChannelChangeInput, preview: ChannelChangePreview): string {
  return createHash("sha256").update(JSON.stringify(canonical(["channel_change", userId, input, preview]))).digest("hex");
}

async function snapshot(db: Db, userId: number, date: string, today: string): Promise<ChannelSnapshot> {
  const [{ channels, projection, incomeReceivingChannelId, cycle, allocation, salaryIncomeByChannel }, { splits }] = await Promise.all([
    readChannelBalances(db, userId, date, today), readEffectiveChannelProfile(db, userId, today),
  ]);
  const names = new Map(channels.map((channel) => [channel.id, channel.kindName]));
  const balances = new Map(projection.channels.map((row) => [row.channelId, row.remaining]));
  return {
    channels: channels.map((channel) => ({ name: channel.kindName, archived: channel.archived, remaining: balances.get(channel.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    incomeReceivingChannel: incomeReceivingChannelId === null ? null : names.get(incomeReceivingChannelId) ?? null,
    splits: splits.map((split) => {
      const sourceIncome = salaryIncomeByChannel.get(split.sourceChannelId) ?? 0;
      const destinations = split.destinations.map(({ channelId, ...share }) => ({ name: names.get(channelId) ?? null, channelId, ...share }));
      const rule = { source: names.get(split.sourceChannelId) ?? null, sourceChannelId: split.sourceChannelId, mode: split.mode, destinations };
      if (today < cycle.start || today > cycle.end) return rule;
      const applied = split.destinations.map(({ channelId }) => {
        const row = allocation.rows.find((item) => item.sourceChannelId === split.sourceChannelId && item.channelId === channelId);
        return { name: names.get(channelId) ?? null, requested: row?.requestedAmount ?? 0, applied: row?.appliedAmount ?? 0 };
      });
      return { ...rule,
        allocation: { sourceIncome, sourceRetained: sourceIncome - applied.reduce((sum, item) => sum + item.applied, 0), destinations: applied } };
    }),
  };
}

async function transferSnapshot(db: Db, userId: number, transfer: ChannelTransfer | null): Promise<TransferSnapshot | null> {
  if (!transfer || transfer.deletedAt !== null) return null;
  const channels = await db.listSpendingChannels(userId, true);
  const name = (id: number) => channels.find((channel) => channel.id === id)?.kindName ?? "";
  return { date: transfer.date, amount: transfer.amount, from: name(transfer.fromChannelId), to: name(transfer.toChannelId),
    note: transfer.note, revision: transfer.revision };
}

// Manual operations accept a Db and start transactions themselves. Reuse the enclosing
// transaction so preview rollback and confirmation checks cover every write.
function inTransaction(db: Db): Db {
  const proxy: Db = new Proxy(db, {
    get(target, property) {
      if (property === "transaction") return (fn: (tx: Db) => unknown) => fn(proxy);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return proxy;
}

function missingTransfer(): never {
  throw new ChannelTransferValidationError("transfer not found");
}

async function apply(db: Db, userId: number, input: ChannelChangeInput, today: string, batchId: string): Promise<number | null> {
  switch (input.operation) {
    case "transfer": return insertChannelTransfer(db, userId, { ...input, batchId });
    case "edit_transfer":
      if (!(await updateChannelTransfer(db, userId, input.id, input.patch))) missingTransfer();
      return input.id;
    case "delete_transfer":
      if (!(await deleteChannelTransfer(db, userId, input.id))) missingTransfer();
      return input.id;
    case "restore_transfer":
      if (!(await restoreChannelTransfer(db, userId, input.id))) missingTransfer();
      return input.id;
    case "rename": await renameSpendingChannel(db, userId, input.id, input.kindName); return null;
    case "replace": await replaceSpendingChannels(db, userId, input.kindNames); return null;
    case "setup": await saveChannelSetup(db, userId, input.input, today); return null;
    case "save_split": await saveRecurringChannelSplit(db, userId, input.input, today); return null;
    case "delete_split":
      if (!(await deleteRecurringChannelSplit(db, userId, input.sourceChannelId, today))) {
        throw new ChannelTransferValidationError("split not found");
      }
      return null;
  }
}

async function buildPreview(db: Db, userId: number, input: ChannelChangeInput, today: string, batchId: string): Promise<ChannelChangePreview> {
  const original = "id" in input && input.operation !== "rename" ? await db.getChannelTransfer(userId, input.id) : null;
  if ("id" in input && input.operation !== "rename" && !original) missingTransfer();
  const date = input.operation === "transfer" ? input.date : input.operation === "edit_transfer" ? input.patch.date ?? original!.date : original?.date ?? today;
  const user = effectiveIncomeProfile(await getUser(db, userId), today);
  const dates = original && userCycle(original.date, user).start !== userCycle(date, user).start
    ? [date, original.date] : [date];
  const before = await Promise.all(dates.map((day) => snapshot(db, userId, day, today)));
  const transferBefore = await transferSnapshot(db, userId, original);
  const id = await apply(inTransaction(db), userId, input, today, batchId);
  const after = await Promise.all(dates.map((day) => snapshot(db, userId, day, today)));
  const transferAfter = id === null ? null : await transferSnapshot(db, userId, await db.getChannelTransfer(userId, id));
  return { date, before: before[0]!, after: after[0]!, transferBefore, transferAfter,
    otherCycles: dates.slice(1).map((day, index) => ({ date: day, before: before[index + 1]!, after: after[index + 1]! })) };
}

class PreviewRollback extends Error {
  constructor(readonly preview: ChannelChangePreview) { super("preview rollback"); }
}

/** Execute the same manual mutations inside a transaction that always rolls back. */
export async function previewChannelChange(db: Db, userId: number, input: ChannelChangeInput, today: string): Promise<ChannelChangePreview> {
  input = channelChangeInputSchema.parse(input);
  try {
    return await runChannelLedgerTransaction(db, userId, async (tx) => {
      throw new PreviewRollback(await buildPreview(tx, userId, input, today, `preview:${createHash("sha256").update(JSON.stringify(input)).digest("hex")}`));
    });
  } catch (error) {
    if (error instanceof PreviewRollback) return error.preview;
    throw error;
  }
}

/** Recheck the reviewed effects under the same lock as the mutation. */
export async function executeChannelChange(db: Db, userId: number, input: ChannelChangeInput, token: string, today: string, confirmationKey = token): Promise<void> {
  input = channelChangeInputSchema.parse(input);
  await runChannelLedgerTransaction(db, userId, async (tx) => {
    const key = `channel-change:${createHash("sha256").update(confirmationKey).digest("hex")}`;
    const digest = createHash("sha256").update(JSON.stringify(canonical([input, token]))).digest("hex");
    const previous = await tx.getAssistantConfirmation(userId, key);
    if (previous !== null) {
      if (previous !== digest) throw new ChannelTransferValidationError("confirmation key reused");
      return;
    }
    const preview = await buildPreview(tx, userId, input, today, key);
    if (channelChangeToken(userId, input, preview) !== token) {
      throw new ChannelLedgerConflict("stale_record", "channel effects changed. Review a new preview.");
    }
    await tx.insertAssistantConfirmation(userId, key, digest);
  });
}

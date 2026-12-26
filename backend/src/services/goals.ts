import type { Db } from "../db/client";
import { deleteGoal, getUser, listGoals, upsertGoal, type Goal } from "../db/repo";
import { goalPlan, type GoalPlan } from "@masroof/domain/formulas";
import type { Piasters } from "@masroof/domain/types";
import { projectChannelCycle } from "@masroof/domain/channel-ledger";
import { buildSnapshot } from "./ledger";
import { assertNonNegativeCycles, borrowedInflows, channelReceipts, convertLegacyGoalSavings, runChannelLedgerTransaction } from "./channel-ledger";

/** A goal plan's cut suggestion with the category's key and names, for display. */
export type GoalCut = { categoryId: number; categoryKey: string; nameAr: string; nameEn: string; amount: Piasters };
export type GoalPlanView = Omit<GoalPlan, "cutFrom"> & { cutFrom: GoalCut[] };
/** A goal plus its SPEC §8 plan. `plan` is null when the goal has no deadline. */
export type GoalView = Goal & { plan: GoalPlanView | null };

export type NewGoal = {
  name: string;
  target: Piasters;
  saved: Piasters;
  deadline: string;
  monthlyContribution: Piasters;
  savingsChannelId?: number | null;
};
export type UpdateGoal = Partial<{
  name: string;
  target: Piasters;
  saved: Piasters;
  deadline: string | null;
  monthlyContribution: Piasters;
  savingsChannelId: number | null;
}>;

/** Every goal of the user, oldest first, each with `goalPlan` at `today` using its own saved amount. */
export async function listGoalViews(db: Db, userId: number, today: string): Promise<GoalView[]> {
  const goals = await listGoals(db, userId);
  if (goals.length === 0) return [];
  const s = await buildSnapshot(db, userId, today);
  return goals.map((g) => {
    if (g.deadline === null) return { ...g, plan: null };
    const p = goalPlan(s, g.target, g.saved, g.deadline);
    const cutFrom = p.cutFrom.map((c) => {
      const cat = s.categories[c.categoryId];
      return { categoryId: c.categoryId, categoryKey: cat?.key ?? "", nameAr: cat?.nameAr ?? "", nameEn: cat?.nameEn ?? "", amount: c.amount };
    });
    return { ...g, plan: { ...p, cutFrom } };
  });
}

/** Inserts a goal and returns it with its plan. */
export async function createGoal(db: Db, userId: number, today: string, input: NewGoal, creationKey?: string): Promise<GoalView> {
  return runChannelLedgerTransaction(db, userId, (tx) => createGoalInTransaction(tx, userId, today, input, creationKey));
}

async function createGoalInTransaction(db: Db, userId: number, today: string, input: NewGoal, creationKey?: string): Promise<GoalView> {
  const savingsChannelId = await resolveSavingsChannel(db, userId, input.savingsChannelId);
  const id = await upsertGoal(db, userId, { ...input, savingsChannelId, creationKey });
  await convertGoalIfNeeded(db, userId, today, id, true);
  const view = (await listGoalViews(db, userId, today)).find((g) => g.id === id);
  if (!view) throw new Error("created goal not found");
  if (creationKey && (view.name !== input.name || view.target !== input.target || view.saved !== input.saved ||
    view.deadline !== input.deadline || view.monthlyContribution !== input.monthlyContribution ||
    view.savingsChannelId !== savingsChannelId)) throw new GoalValidationError("idempotency key already used for a different goal");
  return view;
}

export class GoalValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoalValidationError";
  }
}

/** Updates an existing goal owned by `userId` and returns its refreshed view, or null if not found. */
export async function updateGoal(db: Db, userId: number, today: string, id: number, patch: UpdateGoal): Promise<GoalView | null> {
  const existing = (await listGoals(db, userId)).find((g) => g.id === id);
  if (!existing) return null;
  const merged = {
    id,
    name: patch.name ?? existing.name,
    target: patch.target ?? existing.target,
    saved: patch.saved ?? existing.saved,
    deadline: patch.deadline !== undefined ? patch.deadline : existing.deadline,
    monthlyContribution: patch.monthlyContribution ?? existing.monthlyContribution,
    savingsChannelId:
      patch.savingsChannelId !== undefined
        ? await resolveSavingsChannel(db, userId, patch.savingsChannelId)
        : existing.savingsChannelId,
  };
  if (merged.target <= 0) throw new GoalValidationError("target must be positive");
  if (merged.saved > merged.target) throw new GoalValidationError("saved cannot exceed target");
  if (merged.deadline !== null && merged.deadline !== existing.deadline && merged.deadline <= today) {
    throw new GoalValidationError("deadline must be after today");
  }
  await upsertGoal(db, userId, merged);
  await convertGoalIfNeeded(db, userId, today, id);
  const view = (await listGoalViews(db, userId, today)).find((g) => g.id === id);
  if (!view) throw new Error("updated goal not found");
  return view;
}

async function resolveSavingsChannel(db: Db, userId: number, requested: number | null | undefined): Promise<number | null> {
  const channels = await db.listSpendingChannels(userId);
  if (requested !== undefined && requested !== null) {
    const channel = channels.find((candidate) => candidate.id === requested);
    if (!channel) throw new GoalValidationError("unknown savings channel");
    if (channel.archived) throw new GoalValidationError("savings channel is archived");
    return channel.id;
  }
  return channels.length === 1 ? channels[0]!.id : (requested ?? null);
}

/** Records an existing saved balance as a labelled opening entry the first time the goal names its channel. */
async function convertGoalIfNeeded(db: Db, userId: number, today: string, id: number, inTransaction = false): Promise<void> {
  const goal = (await listGoals(db, userId)).find((candidate) => candidate.id === id);
  if (!goal || goal.saved <= 0 || goal.savingsChannelId === null || goal.savingsConvertedAt !== null) return;
  const convert = async (tx: Db) => {
    const current = await listGoals(tx, userId);
    await convertLegacyGoalSavings(tx, userId, current, today);
  };
  if (inTransaction) await convert(db);
  else await runChannelLedgerTransaction(db, userId, convert);
}

export type GoalContribution = { claimed: Piasters; transferred: Piasters; replayed: boolean };

/**
 * Claims money already in the goal's Savings channel, then transfers only the shortfall from the
 * income source. One atomic transaction; the goal's `saved` never exceeds its target.
 */
export async function contributeToGoal(
  db: Db,
  userId: number,
  today: string,
  goalId: number,
  amount: Piasters,
  batchId: string,
): Promise<GoalContribution> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new GoalValidationError("amount must be positive");
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const existingBatch = await tx.findChannelTransferByBatch(userId, batchId);
    if (existingBatch) return { claimed: 0, transferred: existingBatch.amount, replayed: true };

    let goals = await listGoals(tx, userId);
    const goal = goals.find((candidate) => candidate.id === goalId);
    if (!goal) throw new GoalValidationError("goal not found");
    if (goal.saved + amount > goal.target) throw new GoalValidationError("contribution exceeds the goal target");
    if (goal.savingsChannelId === null) throw new GoalValidationError("choose a savings channel for this goal");

    const savingsChannel = await tx.findSpendingChannel(userId, goal.savingsChannelId);
    if (!savingsChannel) throw new GoalValidationError("unknown savings channel");
    if (savingsChannel.archived) throw new GoalValidationError("savings channel is archived; choose another");

    await convertLegacyGoalSavings(tx, userId, goals, today);
    goals = await listGoals(tx, userId);

    const [transfers, allocations, openings, channels, receipts] = await Promise.all([
      tx.listChannelTransfers(userId, "0000-01-01", "9999-12-31"),
      tx.listAllChannelAllocations(userId),
      tx.listChannelOpenings(userId),
      tx.listSpendingChannels(userId, true),
      channelReceipts(tx, userId),
    ]);
    const lifetimeTxns = await listAllTxns(tx, userId);
    const projection = projectChannelCycle(
      channels.map((channel) => channel.id),
      lifetimeTxns,
      transfers.map((transfer) => ({ id: transfer.id, amount: transfer.amount, fromChannelId: transfer.fromChannelId, toChannelId: transfer.toChannelId })),
      allocations.filter((row) => row.appliedAmount > 0).map((row) => ({ fromChannelId: row.sourceChannelId, channelId: row.channelId, amount: row.appliedAmount })),
      openings.map((opening) => ({ channelId: opening.channelId, amount: opening.amount })),
      // Borrowed money is recorded channel money: a goal can claim it, and it is never income.
      borrowedInflows(receipts, { start: "0000-01-01", end: "9999-12-31" }),
    );
    const money = projection.channels.find((channel) => channel.channelId === savingsChannel.id)?.remaining ?? 0;
    const claims = goals
      .filter((candidate) => candidate.savingsChannelId === savingsChannel.id && candidate.id !== goal.id)
      .reduce((total, candidate) => total + candidate.saved, 0);
    // This goal's own saved amount is already part of the claim; only unclaimed money can be used without a transfer.
    const unattributed = Math.max(0, money - claims - goal.saved);
    const claimed = Math.min(amount, unattributed);
    const shortfall = amount - claimed;

    const user = await getUser(tx, userId);
    if (shortfall > 0) {
      if (user.incomeReceivingChannelId === null) throw new GoalValidationError("choose where your income lands before contributing");
      if (user.incomeReceivingChannelId === savingsChannel.id) throw new GoalValidationError("not enough money in this savings channel");
      await tx.insertChannelTransfer(userId, {
        date: today,
        amount: shortfall,
        fromChannelId: user.incomeReceivingChannelId,
        toChannelId: savingsChannel.id,
        note: `Goal contribution · ${goal.name}`,
        batchId,
        recurringKey: null,
      });
    }

    if (!(await tx.updateGoalSavings(userId, goal.id, { saved: goal.saved + amount }))) throw new GoalValidationError("goal not found");
    await assertNonNegativeCycles(tx, userId, [today], today);
    return { claimed, transferred: shortfall, replayed: false };
  });
}

/** Every transaction, oldest first, for lifetime per-channel totals. */
async function listAllTxns(db: Db, userId: number) {
  return db.listTxns(userId, "0000-01-01", "9999-12-31");
}

/** Deletes a goal owned by `userId`. Returns true if deleted, false if not found. */
export function deleteGoalById(db: Db, userId: number, id: number): Promise<boolean> {
  return deleteGoal(db, userId, id);
}

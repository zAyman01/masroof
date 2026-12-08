import { z } from "zod";
import type { Db } from "@/db/client";
import { isRealDate, todayCairo } from "@/lib/today";
import { channelConflictResponse } from "@/routes/channel-conflict";
import {
  confirmRecurringChannelSplit,
  deleteRecurringChannelSplit,
  isChannelLedgerConflict,
  isChannelTransferValidationError,
  listRecurringChannelSplits,
  recurringChannelSplitProposal,
  saveRecurringChannelSplit,
} from "@/services/channel-ledger";

const destination = z.strictObject({
  channelId: z.number().int().positive(),
  shareBasisPoints: z.number().int().positive().max(10_000).optional(),
  flatAmount: z.number().int().positive().optional(),
});
const saveBody = z.strictObject({
  sourceChannelId: z.number().int().positive(),
  mode: z.enum(["percentage", "flat_amount"]),
  destinations: z.array(destination).min(1).max(50),
});
const confirmBody = z.strictObject({
  payCycle: z.string().refine(isRealDate, "invalid Pay Cycle date"),
  amounts: z.array(z.strictObject({ channelId: z.number().int().positive(), amount: z.number().int().positive() })).optional(),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function sourceChannelIdFrom(rawId: string): number | null {
  if (!/^\d{1,15}$/.test(rawId)) return null;
  return Number(rawId);
}

function failure(errorValue: unknown): Response {
  if (isChannelLedgerConflict(errorValue)) return channelConflictResponse(errorValue);
  if (isChannelTransferValidationError(errorValue)) return error(400, errorValue.message);
  console.error("recurring channel split failed", errorValue instanceof Error ? errorValue.name : typeof errorValue);
  return error(500, "could not update recurring channel split");
}

export async function handleListRecurringChannelSplits(userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  return Response.json({ recurringChannelSplits: await listRecurringChannelSplits(db, userId) });
}

export async function handleSaveRecurringChannelSplit(req: Request, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const parsed = saveBody.safeParse(await json(req));
  if (!parsed.success) return error(400, "invalid recurring channel split");
  try {
    const recurringChannelSplit = await saveRecurringChannelSplit(db, userId, parsed.data);
    return Response.json({ recurringChannelSplit });
  } catch (e) {
    return failure(e);
  }
}

export async function handleDeleteRecurringChannelSplit(rawSourceChannelId: string, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const sourceChannelId = sourceChannelIdFrom(rawSourceChannelId);
  if (sourceChannelId === null) return error(404, "not found");
  try {
    if (!(await deleteRecurringChannelSplit(db, userId, sourceChannelId))) return error(404, "not found");
    return Response.json({ sourceChannelId });
  } catch (e) {
    return failure(e);
  }
}

export async function handleRecurringChannelSplitProposal(rawSourceChannelId: string, payCycle: string | undefined, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const sourceChannelId = sourceChannelIdFrom(rawSourceChannelId);
  if (sourceChannelId === null) return error(404, "not found");
  const payCycleStart = payCycle ?? todayCairo();
  if (!isRealDate(payCycleStart)) return error(400, "invalid Pay Cycle date");
  try {
    return Response.json(await recurringChannelSplitProposal(db, userId, sourceChannelId, payCycleStart));
  } catch (e) {
    return failure(e);
  }
}

export async function handleConfirmRecurringChannelSplit(req: Request, rawSourceChannelId: string, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const sourceChannelId = sourceChannelIdFrom(rawSourceChannelId);
  if (sourceChannelId === null) return error(404, "not found");
  const parsed = confirmBody.safeParse(await json(req));
  if (!parsed.success) return error(400, "invalid recurring channel split confirmation");
  try {
    const ids = await confirmRecurringChannelSplit(db, userId, { sourceChannelId, payCycleStart: parsed.data.payCycle, amounts: parsed.data.amounts });
    return Response.json({ ids });
  } catch (e) {
    return failure(e);
  }
}

async function json(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

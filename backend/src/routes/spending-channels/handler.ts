import { projectChannelCycle } from "@masroof/domain/channel-ledger";
import { cycleFor } from "@masroof/domain/cycle";
import { z } from "zod";
import type { Db } from "@/db/client";
import { getUser, listTxns } from "@/db/repo";
import { isRealDate, todayCairo } from "@/lib/today";
import {
  findRecoverableIncome,
  isChannelLedgerConflict,
  isChannelTransferValidationError,
  listSpendingChannels,
  recoverIncomeReceivingChannel,
  replaceSpendingChannels,
  saveChannelSetup,
} from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";

const kindName = z.string().trim().min(1).max(60);
const replaceBody = z.strictObject({ kindNames: z.array(kindName).max(50) });
const splitDestination = z.strictObject({
  kindName,
  shareBasisPoints: z.number().int().positive().max(10_000).optional(),
  flatAmount: z.number().int().positive().optional(),
});
const setupBody = z.strictObject({
  kindNames: z.array(kindName).max(50),
  incomeReceivingChannelKindName: kindName.nullable(),
  incomeSplit: z
    .strictObject({ mode: z.enum(["percentage", "flat_amount"]), destinations: z.array(splitDestination).min(1).max(50) })
    .nullable(),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export async function handleListSpendingChannels(userId: number | null, db: Db, includeArchived = false): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const profile = await getUser(db, userId);
  return Response.json({ spendingChannels: await listSpendingChannels(db, userId, includeArchived), incomeReceivingChannelId: profile.incomeReceivingChannelId });
}

export async function handleListRecoverableIncome(userId: number | null, db: Db, date = todayCairo()): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  if (!isRealDate(date)) return error(400, "invalid date");
  return Response.json({ income: await findRecoverableIncome(db, userId, date) });
}

export async function handleRecoverIncomeReceivingChannel(req: Request, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  let requestBody: unknown;
  try {
    requestBody = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = z.strictObject({ incomeId: z.number().int().positive(), sourceChannelId: z.number().int().positive(), payCycle: z.string().refine(isRealDate).optional() }).safeParse(requestBody);
  if (!parsed.success) return error(400, "invalid income recovery");
  try {
    await recoverIncomeReceivingChannel(db, userId, parsed.data.incomeId, parsed.data.sourceChannelId, parsed.data.payCycle ?? todayCairo());
    return Response.json({ incomeId: parsed.data.incomeId, sourceChannelId: parsed.data.sourceChannelId });
  } catch (e) {
    if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
    if (isChannelTransferValidationError(e)) return error(400, e.message);
    console.error("income recovery failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not recover income source");
  }
}

export async function handleSaveChannelSetup(req: Request, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  let requestBody: unknown;
  try {
    requestBody = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = setupBody.safeParse(requestBody);
  if (!parsed.success) return error(400, "invalid channel setup");
  try {
    return Response.json(await saveChannelSetup(db, userId, parsed.data));
  } catch (e) {
    if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
    if (isChannelTransferValidationError(e)) return error(400, e.message);
    console.error("channel setup failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save channel setup");
  }
}

export async function handleChannelCycle(userId: number | null, db: Db, date = todayCairo()): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  if (!isRealDate(date)) return error(400, "invalid date");
  const user = await getUser(db, userId);
  const payCycle = cycleFor(date, user.payDay);
  const [transactions, transfers, channels] = await Promise.all([
    listTxns(db, userId, payCycle.start, payCycle.end),
    db.listChannelTransfers(userId, payCycle.start, payCycle.end),
    db.listSpendingChannels(userId, true),
  ]);
  const kindByChannel = new Map(channels.map((channel) => [channel.id, channel.kindName]));
  const projection = projectChannelCycle(
    channels.map((channel) => channel.id),
    transactions,
    transfers.map((transfer) => ({
      id: transfer.id,
      amount: transfer.amount,
      fromChannelId: transfer.fromChannelId,
      toChannelId: transfer.toChannelId,
    })),
  );

  return Response.json({
    payCycle,
    channels: projection.channels.map((channel) => ({ ...channel, kindName: kindByChannel.get(channel.channelId) ?? "" })),
    unassigned: projection.unassigned,
    totals: { income: projection.totalIncome, expenses: projection.totalExpenses, remaining: projection.totalRemaining },
  });
}

export async function handleReplaceSpendingChannels(req: Request, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  let requestBody: unknown;
  try {
    requestBody = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = replaceBody.safeParse(requestBody);
  if (!parsed.success) return error(400, "invalid spending channels");
  try {
    const spendingChannels = await replaceSpendingChannels(db, userId, parsed.data.kindNames);
    return Response.json({ spendingChannels });
  } catch (e) {
    console.error("spending channels update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update spending channels");
  }
}

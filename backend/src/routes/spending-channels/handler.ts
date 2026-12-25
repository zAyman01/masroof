import { z } from "zod";
import type { Db } from "@/db/client";
import { getUser } from "@/db/repo";
import { isRealDate, todayCairo } from "@/lib/today";
import {
  channelOverview,
  findRecoverableIncome,
  isChannelLedgerConflict,
  isChannelTransferValidationError,
  listSpendingChannels,
  recoverIncomeReceivingChannel,
  renameSpendingChannel,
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
  incomeReceivingChannelKindName: kindName,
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
  return Response.json({
    spendingChannels: await listSpendingChannels(db, userId, includeArchived),
    incomeReceivingChannelId: profile.incomeReceivingChannelId,
    lastUsedChannelId: profile.lastSpendingChannelId,
  });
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
  const overview = await channelOverview(db, userId, date);
  return Response.json({
    payCycle: overview.payCycle,
    channels: overview.channels,
    unassigned: overview.unassigned,
    totals: overview.totals,
    allocation: overview.allocation,
  });
}

/** GET /api/spending-channels/overview?date= -> everything /channels renders, in one response. */
export async function handleChannelOverview(userId: number | null, db: Db, date = todayCairo()): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  if (!isRealDate(date)) return error(400, "invalid date");
  try {
    return Response.json(await channelOverview(db, userId, date));
  } catch (e) {
    if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
    console.error("channel overview failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not read channels");
  }
}

/** PATCH /api/spending-channels/:id `{ kindName }` -> `{ spendingChannel }`. Renames in place. */
export async function handleRenameSpendingChannel(req: Request, rawId: string, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  let requestBody: unknown;
  try {
    requestBody = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = z.strictObject({ kindName }).safeParse(requestBody);
  if (!parsed.success) return error(400, "invalid channel name");
  try {
    const spendingChannel = await renameSpendingChannel(db, userId, Number(rawId), parsed.data.kindName);
    return Response.json({ spendingChannel });
  } catch (e) {
    if (isChannelTransferValidationError(e)) return error(400, e.message);
    console.error("channel rename failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not rename channel");
  }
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
    if (isChannelTransferValidationError(e)) return error(409, e.message);
    console.error("spending channels update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update spending channels");
  }
}

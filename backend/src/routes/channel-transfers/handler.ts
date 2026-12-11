import { z } from "zod";
import { cycleFor } from "@masroof/domain/cycle";
import type { Db } from "@/db/client";
import { getUser } from "@/db/repo";
import { isRealDate, todayCairo } from "@/lib/today";
import { channelConflictResponse } from "@/routes/channel-conflict";
import {
  deleteChannelTransfer,
  insertChannelTransfer,
  isChannelLedgerConflict,
  isChannelTransferValidationError,
  restoreChannelTransfer,
  updateChannelTransfer,
} from "@/services/channel-ledger";

const MAX_BATCH_ID = 100;
const MAX_NOTE = 200;

const createBody = z.strictObject({
  date: z.string().refine(isRealDate, "invalid date"),
  amount: z.number().int().positive(),
  fromChannelId: z.number().int().positive(),
  toChannelId: z.number().int().positive(),
  note: z.string().trim().max(MAX_NOTE).optional(),
  batchId: z.string().min(1).max(MAX_BATCH_ID),
});

const patchBody = z
  .strictObject({
    date: z.string().refine(isRealDate, "invalid date").optional(),
    amount: z.number().int().positive().optional(),
    fromChannelId: z.number().int().positive().optional(),
    toChannelId: z.number().int().positive().optional(),
    note: z.string().trim().max(MAX_NOTE).optional(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), "at least one field required");

const restoreBody = z.strictObject({ restore: z.literal(true) });

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function idFrom(rawId: string): number | null {
  if (!/^\d{1,15}$/.test(rawId)) return null;
  return Number(rawId);
}

function failure(errorValue: unknown): Response {
  if (isChannelLedgerConflict(errorValue)) return channelConflictResponse(errorValue);
  if (isChannelTransferValidationError(errorValue)) return error(400, errorValue.message);
  console.error("channel transfer failed", errorValue instanceof Error ? errorValue.name : typeof errorValue);
  return error(500, "could not update channel transfer");
}

export async function handleListChannelTransfers(userId: number | null, db: Db, date = todayCairo()): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  if (!isRealDate(date)) return error(400, "invalid date");
  const user = await getUser(db, userId);
  const payCycle = cycleFor(date, user.payDay);
  const transfers = await db.listChannelTransfers(userId, payCycle.start, payCycle.end);
  return Response.json({ transfers, payCycle });
}

export async function handleCreateChannelTransfer(req: Request, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const parsed = createBody.safeParse(await json(req));
  if (!parsed.success) return error(400, "invalid channel transfer");
  try {
    const id = await insertChannelTransfer(db, userId, { ...parsed.data, note: parsed.data.note ?? "" });
    return Response.json({ id });
  } catch (e) {
    return failure(e);
  }
}

export async function handlePatchChannelTransfer(req: Request, rawId: string, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const id = idFrom(rawId);
  if (id === null) return error(404, "not found");
  const requestBody = await json(req);

  if (restoreBody.safeParse(requestBody).success) {
    try {
      if (!(await restoreChannelTransfer(db, userId, id))) return error(404, "not found");
      return Response.json({ id });
    } catch (e) {
      return failure(e);
    }
  }

  const parsed = patchBody.safeParse(requestBody);
  if (!parsed.success) return error(400, "invalid channel transfer patch");
  try {
    if (!(await updateChannelTransfer(db, userId, id, parsed.data))) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e);
  }
}

export async function handleDeleteChannelTransfer(rawId: string, userId: number | null, db: Db): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const id = idFrom(rawId);
  if (id === null) return error(404, "not found");
  try {
    if (!(await deleteChannelTransfer(db, userId, id))) return error(404, "not found");
    return Response.json({ id });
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

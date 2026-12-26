import { applyEntryEdit, EntryNotFound, isInvalidEntry } from "@/services/entry-edit";
import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { getTxn } from "@/db/repo";
import { toPiasters } from "@masroof/domain/money";
import { isRealDate, todayCairo } from "@/lib/today";
import {
  deleteChannelAwareTxn,
  deleteChannelAwareTxns,
  isChannelLedgerConflict,
  restoreChannelAwareTxn,
  runChannelLedgerTransaction,
} from "@/services/channel-ledger";
import { InstallmentValidationError } from "@/services/installments";
import { DebtValidationError } from "@/services/debt-state";
import { channelConflictResponse } from "@/routes/channel-conflict";

export type EntryDeps = { getDb: () => Db | Promise<Db>; today?: () => string };

export const defaultDeps: EntryDeps = { getDb: () => getDb(), today: () => todayCairo() };

const positiveEgp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    const p = toPiasters(v);
    if (p > 0) return p;
  } catch {
    // falls through
  }
  ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
  return z.NEVER;
});

const restoreBody = z.strictObject({ restore: z.literal(true) });
const editBody = z
  .strictObject({
    amount: positiveEgp.optional(),
    type: z.enum(["expense", "income"]).optional(),
    categoryKey: z.string().min(1).max(60).optional(),
    expectedRevision: z.number().int().positive().optional(),
    spendingChannelId: z.number().int().positive().nullable().optional(),
    date: z.string().refine(isRealDate, "invalid date").optional(),
    merchantNorm: z.string().trim().max(60).optional(),
    note: z.string().trim().max(200).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "at least one field required");

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function invalidId(rawId: string): boolean {
  return !/^\d{1,15}$/.test(rawId);
}

/** DELETE /api/entries/[id]: soft delete (Undo). Idempotent. 404 if not the user's transaction. */
export async function handleDeleteEntry(rawId: string, userId: number | null, deps: EntryDeps = defaultDeps): Promise<Response> {
  if (invalidId(rawId)) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const id = Number(rawId);
  try {
    const db = await deps.getDb();
    if (!(await db.txnExists(userId, id))) return error(404, "not found");
    if (!(await deleteChannelAwareTxn(db, userId, id))) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return entryFailure(e, "delete");
  }
}

/** PATCH /api/entries/[id]: restores `{ restore: true }` or edits transaction + Spending Channel fields. */
export async function handlePatchEntry(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: EntryDeps = defaultDeps,
): Promise<Response> {
  if (invalidId(rawId)) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const id = Number(rawId);

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }

  if (restoreBody.safeParse(json).success) {
    try {
      const db = await deps.getDb();
      if (!(await db.txnExists(userId, id))) return error(404, "not found");
      if (!(await restoreChannelAwareTxn(db, userId, id))) return error(404, "not found");
      return Response.json({ id });
    } catch (e) {
      return entryFailure(e, "restore");
    }
  }

  const parsed = editBody.safeParse(json);
  if (!parsed.success) return error(400, "invalid entry patch");
  const edit = parsed.data;

  try {
    const db = await deps.getDb();
    await runChannelLedgerTransaction(db, userId, async (tx) => {
      const existing = await getTxn(tx, userId, id);
      if (!existing) throw new EntryNotFound();
      await applyEntryEdit({ tx, userId, id, existing, edit, today: deps.today?.() ?? todayCairo() });
    });
    return Response.json({ id });
  } catch (e) {
    if (e instanceof EntryNotFound) return error(404, "not found");
    return entryFailure(e, "update");
  }
}

export async function handleUndoEntries(req: Request, userId: number | null, deps: EntryDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  let requestBody: unknown;
  try {
    requestBody = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = z.strictObject({ ids: z.array(z.number().int().positive()).min(1).max(20) }).safeParse(requestBody);
  if (!parsed.success) return error(400, "invalid undo batch");
  try {
    const db = await deps.getDb();
    const ids = await deleteChannelAwareTxns(db, userId, parsed.data.ids);
    return Response.json({ ids });
  } catch (e) {
    return entryFailure(e, "undo batch");
  }
}

function entryFailure(error: unknown, operation: string): Response {
  if (isChannelLedgerConflict(error)) return channelConflictResponse(error);
  if (error instanceof InstallmentValidationError) return error400(error);
  if (error instanceof DebtValidationError) return error400(error);
  if (isInvalidEntry(error)) return error400(error);
  console.error("entry update failed", operation, error instanceof Error ? error.name : typeof error);
  return error500();
}

function error400(errorValue: unknown): Response {
  return error(400, errorValue instanceof Error ? errorValue.message : "invalid entry patch");
}

function error500(): Response {
  return error(500, "could not update entry");
}

import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { getTxn, listTxns, setMerchantMemory } from "@/db/repo";
import { toPiasters } from "@masroof/domain/money";
import { normalizeMerchant } from "@masroof/domain/text";
import { isRealDate } from "@/lib/today";
import {
  deleteChannelAwareTxn,
  deleteChannelAwareTxns,
  isChannelLedgerConflict,
  restoreChannelAwareTxn,
  runChannelLedgerTransaction,
  updateChannelAwareTxnInTransaction,
  type ChannelAwareTxnPatch,
} from "@/services/channel-ledger";
import { InstallmentValidationError, syncInstallmentPaymentAmount } from "@/services/installments";
import { channelConflictResponse } from "@/routes/channel-conflict";

export type EntryDeps = { getDb: () => Db | Promise<Db> };

export const defaultDeps: EntryDeps = { getDb: () => getDb() };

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
      const existing = await findOwnedTxn(tx, userId, id);
      if (!existing) throw new EntryNotFound();
      await applyEntryEdit({ tx, userId, id, existing, edit });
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

class EntryNotFound extends Error {}

type ExistingTxn = Awaited<ReturnType<typeof listTxns>>[number];
type Edit = z.infer<typeof editBody>;

async function findOwnedTxn(tx: Db, userId: number, id: number): Promise<ExistingTxn | null> {
  // A single row, fetched by id. This used to read the user's whole transaction table and search
  // it in JavaScript, so one edit cost a full scan of their history.
  return getTxn(tx, userId, id);
}

type ApplyEntryEditRequest = { tx: Db; userId: number; id: number; existing: ExistingTxn; edit: Edit };

async function applyEntryEdit(request: ApplyEntryEditRequest): Promise<void> {
  const { tx, userId, id, existing, edit } = request;
  const categories = await getCategories(tx, userId);
  const nextType = edit.type ?? existing.type;
  let nextCategoryId = existing.categoryId;
  // A payoff is one expense spread over several rows: its amount and its allocations are locked,
  // so the amount cannot change and the expense never becomes income.
  const settlement = await tx.getInstallmentSettlementByTransaction(userId, id);

  // An installment payment is an expense: it pays a row of a plan, so it never becomes income.
  if (edit.type === "income" && (settlement || (await tx.getInstallmentPaymentByTransaction(userId, id)))) {
    throw new InstallmentValidationError("an installment payment stays an expense");
  }

  if (edit.categoryKey !== undefined) {
    const cat = categories.find((c) => c.key === edit.categoryKey);
    if (!cat || cat.kind !== nextType) throw invalidEntry("invalid category for entry type");
    nextCategoryId = cat.id;
  } else if (edit.type !== undefined) {
    const curCat = categories.find((c) => c.id === existing.categoryId);
    if (!curCat || curCat.kind !== nextType) throw invalidEntry("categoryKey required when changing type");
  }

  const patch: ChannelAwareTxnPatch = {};
  if (edit.amount !== undefined) patch.amount = edit.amount;
  if (edit.type !== undefined) patch.type = edit.type;
  if (edit.categoryKey !== undefined) patch.categoryId = nextCategoryId;
  if (edit.spendingChannelId !== undefined) patch.spendingChannelId = edit.spendingChannelId;
  if (edit.date !== undefined) patch.date = edit.date;
  if (edit.merchantNorm !== undefined) patch.merchantNorm = normalizeMerchant(edit.merchantNorm);
  if (edit.note !== undefined) patch.note = edit.note;
  if (edit.expectedRevision !== undefined) patch.expectedRevision = edit.expectedRevision;

  // A linked installment payment follows its expense: the allocation moves with the amount, and an
  // edit that would exceed the row it pays is refused before the expense changes.
  if (patch.amount !== undefined) {
    // A payoff's amount is locked to the remainders it covers: changing it would break the rows.
    if (settlement && patch.amount !== existing.amount) {
      throw new InstallmentValidationError("a payoff amount cannot be changed");
    }
    await syncInstallmentPaymentAmount(tx, userId, id, patch.amount);
  }
  if (!(await updateChannelAwareTxnInTransaction(tx, userId, id, patch))) throw new EntryNotFound();

  const finalMerchant = patch.merchantNorm ?? existing.merchantNorm;
  if (finalMerchant && edit.categoryKey !== undefined && nextCategoryId !== existing.categoryId) {
    await setMerchantMemory(tx, userId, finalMerchant, nextCategoryId);
  }
}

function invalidEntry(message: string): Error & { invalidEntry: true } {
  return Object.assign(new Error(message), { invalidEntry: true as const });
}

function isInvalidEntry(error: unknown): boolean {
  return error instanceof Error && "invalidEntry" in error;
}

function entryFailure(error: unknown, operation: string): Response {
  if (isChannelLedgerConflict(error)) return channelConflictResponse(error);
  if (error instanceof InstallmentValidationError) return error400(error);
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

import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { listTxns, restoreTxn, setMerchantMemory, softDeleteTxn, txnExists, updateTxn, type TxnPatch } from "@/db/repo";
import { toPiasters } from "@masroof/domain/money";
import { normalizeMerchant } from "@masroof/domain/text";
import { isRealDate } from "@/lib/today";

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
    date: z.string().refine(isRealDate, "invalid date").optional(),
    merchantNorm: z.string().trim().max(60).optional(),
    note: z.string().trim().max(200).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "at least one field required");

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Runs `act` on the user's own transaction. 404 for a bad id or one that is not the user's, 409 no profile. */
async function withOwnedTxn(
  rawId: string,
  userId: number | null,
  deps: EntryDeps,
  act: (db: Db, userId: number, id: number) => Promise<void>,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    if (!(await txnExists(db, userId, id))) return error(404, "not found");
    await act(db, userId, id);
    return Response.json({ id });
  } catch (e) {
    console.error("entry update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update entry");
  }
}

/** DELETE /api/entries/[id]: soft delete (Undo). Idempotent. 404 if not the user's transaction. */
export async function handleDeleteEntry(rawId: string, userId: number | null, deps: EntryDeps = defaultDeps): Promise<Response> {
  return await withOwnedTxn(rawId, userId, deps, softDeleteTxn);
}

/** PATCH /api/entries/[id]: restores `{ restore: true }` or edits amount/type/categoryKey/date/merchantNorm/note. */
export async function handlePatchEntry(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: EntryDeps = defaultDeps,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (userId === null) return error(409, "no profile");

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  if (restoreBody.safeParse(json).success) {
    return await withOwnedTxn(rawId, userId, deps, restoreTxn);
  }
  const parsed = editBody.safeParse(json);
  if (!parsed.success) return error(400, "invalid entry patch");
  const edit = parsed.data;

  try {
    const db = await deps.getDb();
    const existing = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).find((t) => t.id === id);
    if (!existing) return error(404, "not found");

    const categories = await getCategories(db);
    const nextType = edit.type ?? existing.type;
    let nextCategoryId = existing.categoryId;
    if (edit.categoryKey !== undefined) {
      const cat = categories.find((c) => c.key === edit.categoryKey);
      if (!cat || cat.kind !== nextType) return error(400, "invalid category for entry type");
      nextCategoryId = cat.id;
    } else if (edit.type !== undefined) {
      const curCat = categories.find((c) => c.id === existing.categoryId);
      if (!curCat || curCat.kind !== nextType) return error(400, "categoryKey required when changing type");
    }

    const patch: TxnPatch = {};
    if (edit.amount !== undefined) patch.amount = edit.amount;
    if (edit.type !== undefined) patch.type = edit.type;
    if (edit.categoryKey !== undefined) patch.categoryId = nextCategoryId;
    if (edit.date !== undefined) patch.date = edit.date;
    if (edit.merchantNorm !== undefined) patch.merchantNorm = normalizeMerchant(edit.merchantNorm);
    if (edit.note !== undefined) patch.note = edit.note;

    const ok = await updateTxn(db, userId, id, patch);
    if (!ok) return error(404, "not found");

    const finalMerchant = patch.merchantNorm ?? existing.merchantNorm;
    if (finalMerchant && edit.categoryKey !== undefined && nextCategoryId !== existing.categoryId) {
      await setMerchantMemory(db, userId, finalMerchant, nextCategoryId);
    }
    return Response.json({ id });
  } catch (e) {
    console.error("entry update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update entry");
  }
}

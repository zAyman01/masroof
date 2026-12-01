import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { restoreTxn, softDeleteTxn, txnExists } from "@/db/repo";
import { currentUserId, NoProfileError } from "@/lib/session";

export type EntryDeps = { getDb: () => Db | Promise<Db> };

const defaultDeps: EntryDeps = { getDb: () => getDb() };

const restoreBody = z.strictObject({ restore: z.literal(true) });

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Runs `act` on the user's own transaction. 404 for a bad id or one that is not the user's, 409 no profile. */
async function withOwnedTxn(
  rawId: string,
  deps: EntryDeps,
  act: (db: Db, userId: number, id: number) => Promise<void>,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  try {
    const db = await deps.getDb();
    const userId = await currentUserId(db);
    if (!(await txnExists(db, userId, id))) return error(404, "not found");
    await act(db, userId, id);
    return Response.json({ id });
  } catch (e) {
    if (e instanceof NoProfileError) return error(409, "no profile");
    console.error("entry update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update entry");
  }
}

/** DELETE /api/entries/[id]: soft delete (Undo). Idempotent. 404 if not the user's transaction. */
export async function handleDeleteEntry(rawId: string, deps: EntryDeps = defaultDeps): Promise<Response> {
  return await withOwnedTxn(rawId, deps, softDeleteTxn);
}

/** PATCH /api/entries/[id] `{ restore: true }`: undoes a soft delete. 400 for any other body, 404 as DELETE. */
export async function handlePatchEntry(req: Request, rawId: string, deps: EntryDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  if (!restoreBody.safeParse(json).success) return error(400, "body must be { restore: true }");
  return await withOwnedTxn(rawId, deps, restoreTxn);
}

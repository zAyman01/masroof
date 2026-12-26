import { getDb, type Db } from "@/db/client";
import { enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import { isChannelLedgerConflict } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";
import { EntryBatchError, SalaryAlreadyRecorded, saveEntryBatch } from "@/services/entry-drafts";

export type EntriesDeps = { getDb: () => Db | Promise<Db>; now: () => Date };
export const defaultDeps: EntriesDeps = { getDb: () => getDb(), now: () => new Date() };

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** POST /api/entries saves a confirmed batch. */
export async function handleEntries(req: Request, userId: number | null, deps: EntriesDeps = defaultDeps): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    const now = deps.now();
    const decision = await enforceRateLimit(db, `user:${userId}`, "entries", now);
    if (!decision.allowed) return rateLimitResponse(decision);
    const ids = await saveEntryBatch(db, userId, body, now);
    return Response.json({ ids });
  } catch (e) {
    if (e instanceof EntryBatchError) return error(400, e.message);
    if (e instanceof SalaryAlreadyRecorded) {
      return Response.json({ code: e.message, amount: e.amount, date: e.date }, { status: 409 });
    }
    if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
    console.error("entries failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save entries");
  }
}
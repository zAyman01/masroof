import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { attachEvidence, batchExists, getEvidence, setMerchantMemory, type NewTxn } from "@/db/repo";
import { enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import { isRealDate } from "@/lib/today";
import { CONFIG } from "@masroof/domain/config";
import { normalizeMerchant } from "@masroof/domain/text";
import { insertChannelAwareTxnsInTransaction, isChannelLedgerConflict, runChannelLedgerTransaction } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";

export type EntriesDeps = { getDb: () => Db | Promise<Db>; now: () => Date };

export const defaultDeps: EntriesDeps = { getDb: () => getDb(), now: () => new Date() };

const MAX_ENTRIES = 20;
const MAX_BATCH_ID = 100;
const MAX_NOTE = 200;
const MAX_MERCHANT = 60;

// Only the fields the server trusts are read; draftId, confidence and flags are stripped.
const entrySchema = z.object({
  amount: z.number().int().positive(),
  type: z.enum(["income", "expense"]),
  categoryKey: z.string().min(1).max(60),
  spendingChannelId: z.number().int().positive().nullable().optional(),
  merchantNorm: z.string().max(MAX_MERCHANT),
  note: z.string().max(MAX_NOTE),
  date: z.string().refine(isRealDate, "date must be a real YYYY-MM-DD date"),
});

const bodySchema = z.object({
  batchId: z.string().min(1).max(MAX_BATCH_ID),
  source: z.enum(["voice", "text", "form"]).default("form"),
  entries: z.array(entrySchema).min(1).max(MAX_ENTRIES),
  corrected: z
    .array(z.object({ merchantNorm: z.string().max(200), categoryKey: z.string().max(60) }))
    .max(MAX_ENTRIES)
    .default([]),
  /** Pending receipt photos uploaded before Confirm. */
  evidenceIds: z.array(z.number().int().positive()).max(CONFIG.capture.maxImagesPerMessage).default([]),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * POST /api/entries. `{ batchId, source?, entries: Draft[], corrected?, evidenceIds? }` -> `{ ids }`.
 * The only place drafts become saved transactions. Re-validates everything (flags are not trusted)
 * and attaches each pending receipt photo to every record in the batch. Rate-limited per user.
 * Idempotent per batchId: a replay returns the first call's ids and inserts nothing.
 * `corrected` entries with a non-empty merchant and a known category go to merchant memory.
 * Errors: 400 invalid body; 409 no profile; 429 rate limited; 500 save failed.
 * Channel Ledger conflicts return 409 `code=insufficient_channel_funds | unknown_channel | archived_channel`
 * with optional `payCycle`, `conflicts`, `channelId`. `conflicts` identifies `channelId`, `shortfall`,
 * `transactionIds`, `transferIds`. (`stale_record` applies to revisioned PATCH; `retroactive_channel_conflict`
 * applies to validation failures on changes to existing records.)
 */
export async function handleEntries(req: Request, userId: number | null, deps: EntriesDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid entries body");
  const body = parsed.data;

  try {
    if (userId === null) return error(409, "no profile");
    const db = await deps.getDb();
    const decision = await enforceRateLimit(db, `user:${userId}`, "entries", deps.now());
    if (!decision.allowed) return rateLimitResponse(decision);

    const categories = new Map((await getCategories(db, userId)).map((c) => [c.key, c]));

    const rows: NewTxn[] = [];
    for (const e of body.entries) {
      const category = categories.get(e.categoryKey);
      if (!category || category.kind !== e.type) return error(400, "category does not match entry type");
      rows.push({
        date: e.date,
        amount: e.amount,
        type: e.type,
        categoryId: category.id,
        spendingChannelId: e.spendingChannelId ?? null,
        merchantNorm: normalizeMerchant(e.merchantNorm),
        note: e.note,
        source: body.source,
      });
    }

    const evidenceIds = [...new Set(body.evidenceIds)];
    // A replayed Confirm's pending rows were already attached and deleted, so only a first save
    // validates that every evidence id exists and belongs to this user.
    if (evidenceIds.length > 0 && !(await batchExists(db, userId, body.batchId))) {
      const found = await getEvidence(db, userId, evidenceIds);
      if (found.length !== evidenceIds.length) return error(400, "unknown evidence");
    }

    const ids = await runChannelLedgerTransaction(db, userId, async (tx) => {
      const saved = await insertChannelAwareTxnsInTransaction(tx, userId, body.batchId, rows);
      if (evidenceIds.length > 0) await attachEvidence(tx, userId, saved, evidenceIds);
      for (const c of body.corrected) {
        const merchantNorm = normalizeMerchant(c.merchantNorm);
        const category = categories.get(c.categoryKey);
        if (merchantNorm && category) await setMerchantMemory(tx, userId, merchantNorm, category.id);
      }
      return saved;
    });

    return Response.json({ ids });
  } catch (e) {
    if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
    console.error("entries failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save entries");
  }
}

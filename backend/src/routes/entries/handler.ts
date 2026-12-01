import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { insertTxns, setMerchantMemory, type NewTxn } from "@/db/repo";
import { normalizeMerchant } from "@masroof/domain/text";
import { currentUserId, NoProfileError } from "@/lib/session";

export type EntriesDeps = { getDb: () => Db | Promise<Db> };

const defaultDeps: EntriesDeps = { getDb: () => getDb() };

const MAX_ENTRIES = 20;
const MAX_BATCH_ID = 100;
const MAX_NOTE = 200;
const MAX_MERCHANT = 60;

/** `YYYY-MM-DD` that is a real calendar date (rejects 2026-02-30). */
function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === s;
}

// Only the fields the server trusts are read; draftId, confidence and flags are stripped.
const entrySchema = z.object({
  amount: z.number().int().positive(),
  type: z.enum(["income", "expense"]),
  categoryKey: z.string().min(1).max(60),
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
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * POST /api/entries. `{ batchId, source?, entries: Draft[], corrected? }` -> `{ ids }`.
 * The only place drafts become saved transactions. Re-validates everything (flags are not trusted).
 * Idempotent per batchId: a replay returns the first call's ids and inserts nothing.
 * `corrected` entries with a non-empty merchant and a known category go to merchant memory.
 * Errors: 400 invalid body, 409 no profile.
 */
export async function handleEntries(req: Request, deps: EntriesDeps = defaultDeps): Promise<Response> {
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
    const db = await deps.getDb();
    const userId = await currentUserId(db);
    const categories = new Map((await getCategories(db)).map((c) => [c.key, c]));

    const rows: NewTxn[] = [];
    for (const e of body.entries) {
      const category = categories.get(e.categoryKey);
      if (!category || category.kind !== e.type) return error(400, "category does not match entry type");
      rows.push({
        date: e.date,
        amount: e.amount,
        type: e.type,
        categoryId: category.id,
        merchantNorm: normalizeMerchant(e.merchantNorm),
        note: e.note,
        source: body.source,
      });
    }

    const ids = await insertTxns(db, userId, body.batchId, rows);

    for (const c of body.corrected) {
      const merchantNorm = normalizeMerchant(c.merchantNorm);
      const category = categories.get(c.categoryKey);
      if (merchantNorm && category) await setMerchantMemory(db, userId, merchantNorm, category.id);
    }

    return Response.json({ ids });
  } catch (e) {
    if (e instanceof NoProfileError) return error(409, "no profile");
    console.error("entries failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save entries");
  }
}

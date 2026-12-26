import { z } from "zod";
import { normalizeMerchant } from "@masroof/domain/text";
import { CONFIG } from "@masroof/domain/config";
import { getCategories } from "@/db/categories";
import type { Db } from "@/db/client";
import { attachEvidence, batchExists, getEvidence, getUser, listTxns, setMerchantMemory, type NewTxn } from "@/db/repo";
import { userCycle } from "@/db/income-plan";
import { isRealDate, todayCairo } from "@/lib/today";
import { insertChannelAwareTxnsInTransaction, runChannelLedgerTransaction } from "./channel-ledger";

const entrySchema = z.object({
  amount: z.number().int().positive(),
  type: z.enum(["income", "expense"]),
  categoryKey: z.string().min(1).max(60),
  spendingChannelId: z.number().int().positive().nullable().optional(),
  merchantNorm: z.string().max(60),
  note: z.string().max(200),
  date: z.string().refine(isRealDate, "date must be a real YYYY-MM-DD date"),
});

export const entryBatchSchema = z.object({
  batchId: z.string().min(1).max(100),
  source: z.enum(["voice", "text", "form"]).default("form"),
  entries: z.array(entrySchema).min(1).max(20),
  corrected: z.array(z.object({ merchantNorm: z.string().max(200), categoryKey: z.string().max(60) })).max(20).default([]),
  evidenceIds: z.array(z.number().int().positive()).max(CONFIG.capture.maxImagesPerMessage).default([]),
});

export class EntryBatchError extends Error {}

export class SalaryAlreadyRecorded extends Error {
  constructor(readonly amount: number, readonly date: string) {
    super("salary_already_recorded");
  }
}

async function checkSalary(tx: Db, userId: number, dates: string[], today: string) {
  if (!dates.length) return;
  const user = await getUser(tx, userId);
  const cycle = userCycle(today, user);
  const matching = dates.find(date => date >= cycle.start && date <= cycle.end);
  if (!matching) return;
  const entries = await listTxns(tx, userId, cycle.start, cycle.end);
  const salary = entries.find(row => row.source === "salary" && row.type === "income");
  if (salary || user.salary > 0) throw new SalaryAlreadyRecorded(salary?.amount ?? user.salary, matching);
}

/** Save a confirmed batch using the same validation and ledger transaction in every channel. */
export async function saveEntryBatch(db: Db, userId: number, input: unknown, now: Date): Promise<number[]> {
  const parsed = entryBatchSchema.safeParse(input);
  if (!parsed.success) throw new EntryBatchError("invalid entries body");
  const body = parsed.data;
  return runChannelLedgerTransaction(db, userId, async (tx) => {
    const categories = new Map((await getCategories(tx, userId)).map((c) => [c.key, c]));
    const rows: NewTxn[] = [];
    for (const e of body.entries) {
      const category = categories.get(e.categoryKey);
      if (!category || category.kind !== e.type) throw new EntryBatchError("category does not match entry type");
      rows.push({
        date: e.date, amount: e.amount, type: e.type, categoryId: category.id,
        spendingChannelId: e.spendingChannelId ?? null, merchantNorm: normalizeMerchant(e.merchantNorm),
        note: e.note, source: body.source,
      });
    }
    const evidenceIds = [...new Set(body.evidenceIds)];
    const exists = await batchExists(tx, userId, body.batchId);
    if (evidenceIds.length && !exists && (await getEvidence(tx, userId, evidenceIds)).length !== evidenceIds.length) {
      throw new EntryBatchError("unknown evidence");
    }
    if (!exists) {
      const salaryDates = body.entries.filter(entry => entry.categoryKey === "salary").map(entry => entry.date);
      await checkSalary(tx, userId, salaryDates, todayCairo(now));
    }
    const saved = await insertChannelAwareTxnsInTransaction(tx, userId, body.batchId, rows, todayCairo(now));
    if (!exists) {
      if (evidenceIds.length) await attachEvidence(tx, userId, saved, evidenceIds);
      for (const c of body.corrected) {
        const merchantNorm = normalizeMerchant(c.merchantNorm);
        const category = categories.get(c.categoryKey);
        if (merchantNorm && category) await setMerchantMemory(tx, userId, merchantNorm, category.id);
      }
    }
    return saved;
  });
}

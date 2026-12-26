import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { isRealDate } from "../../lib/today";
import { executeReviewedAction } from "../../services/actions";
import { DebtConflictError, DebtNotFoundError, DebtValidationError } from "../../services/debts";
import { isChannelLedgerConflict } from "../../services/channel-ledger";

const date = z.string().refine(isRealDate);
const amount = z.number().int().positive().max(2147483647);
const id = z.number().int().positive().max(2147483647);
const effect = z.strictObject({ available: z.number().int().safe(), safePerDay: z.number().int().safe() });
const actionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create_debt"), name: z.string().trim().min(1).max(60), originalAmount: amount,
    notes: z.string().max(500).nullable(), repayByDate: date.nullable() }),
  z.strictObject({ kind: z.literal("pay_debt"), debtId: id, debtName: z.string().min(1).max(60), amount, date,
    categoryId: id, spendingChannelId: id.nullable(), remainingBefore: amount, previewToken: z.string().regex(/^[a-f0-9]{64}$/), safeToSpendBefore: effect, safeToSpendAfter: effect, categoryNameAr: z.string().optional(), categoryNameEn: z.string().optional(), channelName: z.string().nullable().optional() }),
]);

export const assistantActionsRoute = new Hono<AppEnv>();
assistantActionsRoute.post("/confirm", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  const key = z.uuid().safeParse(c.req.header("Idempotency-Key"));
  const parsed = actionSchema.safeParse(await c.req.json().catch(() => null));
  if (!key.success || !parsed.success) return c.json({ error: "invalid confirmation" }, 400);
  try {
    await executeReviewedAction(c.var.db, c.var.userId, parsed.data, new Date(), `web:${key.data}`);
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof DebtConflictError || error instanceof DebtNotFoundError || error instanceof DebtValidationError ||
      isChannelLedgerConflict(error) || error instanceof Error && /Confirmation idempotency key already used/.test(error.message)) {
      return c.json({ error: "The reviewed action changed or is unavailable. Request a new preview." }, 409);
    }
    throw error;
  }
});

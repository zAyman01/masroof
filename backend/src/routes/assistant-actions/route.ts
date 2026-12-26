import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { executeReviewedAction } from "../../services/actions";
import { DebtConflictError, DebtNotFoundError, DebtValidationError } from "../../services/debts";
import { isChannelLedgerConflict, isChannelTransferValidationError } from "../../services/channel-ledger";
import { InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError } from "../../services/installments";
import { reviewedActionSchema } from "../../services/reviewed-action-schema";
import { EntryNotFound, isInvalidEntry } from "../../services/entry-edit";
import { BusinessError } from "../../services/plan-business";
import { GoalValidationError } from "../../services/goals";
import { FindingNotFoundError, MissingTargetError } from "../../services/coach";

export const assistantActionsRoute = new Hono<AppEnv>();
assistantActionsRoute.post("/confirm", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  const key = z.uuid().safeParse(c.req.header("Idempotency-Key"));
  const parsed = reviewedActionSchema.safeParse(await c.req.json().catch(() => null));
  if (!key.success || !parsed.success) return c.json({ error: "invalid confirmation" }, 400);
  try {
    await executeReviewedAction(c.var.db, c.var.userId, parsed.data, new Date(), `web:${key.data}`);
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return c.json({ error: "invalid confirmation" }, 400);
    if (error instanceof BusinessError) return c.json({ error: error.message }, error.status);
    if (error instanceof GoalValidationError) return c.json({ error: error.message }, 400);
    if (error instanceof FindingNotFoundError || error instanceof MissingTargetError) return c.json({ error: "The reviewed action changed or is unavailable. Request a new preview." }, 409);
    if (error instanceof DebtConflictError || error instanceof DebtNotFoundError || error instanceof DebtValidationError ||
      error instanceof InstallmentConflictError || error instanceof InstallmentNotFoundError || error instanceof InstallmentValidationError ||
      error instanceof EntryNotFound || isInvalidEntry(error) ||
      isChannelLedgerConflict(error) || isChannelTransferValidationError(error) || error instanceof Error && /Confirmation idempotency key already used/.test(error.message)) {
      return c.json({ error: "The reviewed action changed or is unavailable. Request a new preview." }, 409);
    }
    throw error;
  }
});

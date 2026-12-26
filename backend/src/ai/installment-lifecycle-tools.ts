import { z } from "zod";
import { isRealDate } from "../lib/today";
import { assertChannelCanReceiveNewRecord, ChannelLedgerConflict } from "../services/channel-ledger";
import { installmentPlanLifecycleToken } from "../services/assistant-installment-preview";
import {
  InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError,
  previewInstallmentSettlement, previewInstallmentCancellation, previewInstallmentRestore,
} from "../services/installments";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const id = z.number().int().positive();
const date = z.string().refine(isRealDate);

function tool<S extends z.ZodType>(
  name: string, description: string, schema: S, properties: Record<string, unknown>, required: string[],
  run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>,
): AgentTool {
  return {
    name, description, schema, parameters: { type: "object", properties, required },
    async run(ctx, args) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return { error: `Invalid arguments for ${name}.`, evidenceIds: [] };
      try { return await run(ctx, parsed.data); }
      catch (error) {
        if (error instanceof InstallmentNotFoundError) return { error: "Plan unavailable. List Daftar first.", evidenceIds: [] };
        if (error instanceof InstallmentValidationError || error instanceof InstallmentConflictError || error instanceof ChannelLedgerConflict) {
          return { error: error.message, evidenceIds: [] };
        }
        throw error;
      }
    },
  };
}

export const installmentLifecycleTools: readonly AgentTool[] = [
  tool("propose_installment_settlement", "Preview paying off all remaining installments in one expense. Read list_daftar first. Supply the payment date (YYYY-MM-DD, no later than today). The amount is calculated from unpaid rows.",
    z.strictObject({ planId: id, date, categoryId: id.optional(), spendingChannelId: id.optional() }),
    { planId: { type: "integer" }, date: { type: "string" }, categoryId: { type: "integer" }, spendingChannelId: { type: "integer" } },
    ["planId", "date"], async (ctx, args) => {
      if (args.date > ctx.today) return { error: "Payment date cannot be in the future.", evidenceIds: [] };
      const preview = await previewInstallmentSettlement(ctx.db, ctx.userId, args.planId, args, ctx.today);
      if (preview.amount > 2_147_483_647) return { error: "The payoff exceeds the maximum expense amount.", evidenceIds: [] };
      const input = { date: args.date, amount: preview.amount, categoryId: args.categoryId ?? preview.defaultCategoryId,
        spendingChannelId: args.spendingChannelId ?? preview.defaultChannelId };
      if (input.spendingChannelId !== null) await assertChannelCanReceiveNewRecord(ctx.db, ctx.userId, input.spendingChannelId);
      const kind = "settle_installment_plan";
      ctx.onAction?.({ kind, planId: args.planId, input, preview,
        previewToken: installmentPlanLifecycleToken(ctx.userId, kind, args.planId, input, preview) });
      return { proposed: true, planName: preview.planName, amount: { amount: preview.amount },
        reserveBefore: { amount: preview.reserveBefore }, reserveAfter: { amount: preview.reserveAfter }, evidenceIds: [] };
    }),
  tool("propose_installment_cancellation", "Preview cancelling an ordinary installment plan. Unpaid amounts are voided and existing payments stay. Read list_daftar first. An optional reason can be recorded.",
    z.strictObject({ planId: id, reason: z.string().trim().max(300).nullable().optional() }),
    { planId: { type: "integer" }, reason: { type: "string" } }, ["planId"], async (ctx, args) => {
      const preview = await previewInstallmentCancellation(ctx.db, ctx.userId, args.planId, ctx.today);
      if (preview.blocked) return { error: "A linked expense is dated in the future. Correct it before cancelling.", evidenceIds: [] };
      const reason = args.reason == null ? null : (ctx.restore?.(args.reason) ?? args.reason).trim();
      if (reason !== null && reason.length > 300) return { error: "Cancellation reason must be at most 300 characters.", evidenceIds: [] };
      const input = { reason: reason || null };
      const kind = "cancel_installment_plan";
      ctx.onAction?.({ kind, planId: args.planId, input, preview,
        previewToken: installmentPlanLifecycleToken(ctx.userId, kind, args.planId, input, preview) });
      return { proposed: true, planName: preview.planName, unpaidAmount: { amount: preview.unpaidAmount }, evidenceIds: [] };
    }),
  tool("propose_installment_restoration", "Preview restoring a cancelled installment plan, including overdue unpaid portions. Read list_daftar first.",
    z.strictObject({ planId: id }), { planId: { type: "integer" } }, ["planId"], async (ctx, args) => {
      const preview = await previewInstallmentRestore(ctx.db, ctx.userId, args.planId, ctx.today);
      const kind = "restore_installment_plan";
      ctx.onAction?.({ kind, planId: args.planId, preview,
        previewToken: installmentPlanLifecycleToken(ctx.userId, kind, args.planId, null, preview) });
      return { proposed: true, planName: preview.planName, unpaidAmount: { amount: preview.unpaidAmount },
        overdueAmount: { amount: preview.overdueAmount }, evidenceIds: [] };
    }),
];

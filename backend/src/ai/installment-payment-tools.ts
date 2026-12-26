import { z } from "zod";
import { toPiasters } from "@masroof/domain/money";
import { getCategories } from "../db/categories";
import { isRealDate } from "../lib/today";
import { assertChannelCanReceiveNewRecord, ChannelLedgerConflict } from "../services/channel-ledger";
import { InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError, previewInstallmentExpenseLink, previewInstallmentPayment } from "../services/installments";
import { installmentPaymentToken } from "../services/assistant-installment-preview";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const id = z.number().int().positive();
const date = z.string().refine(isRealDate);
const amount = z.union([z.number(), z.string()]).transform((value, ctx) => {
  try {
    const result = toPiasters(value);
    if (result > 0 && result <= 2_147_483_647) return result;
  } catch { /* Invalid EGP amount. */ }
  ctx.addIssue({ code: "custom", message: "Enter a positive EGP amount." });
  return z.NEVER;
});

function tool<S extends z.ZodType>(name: string, description: string, schema: S, properties: Record<string, unknown>, required: string[], run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>): AgentTool {
  return {
    name, description, schema, parameters: { type: "object", properties, required },
    async run(ctx, args) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return { error: `Invalid arguments for ${name}.`, evidenceIds: [] };
      try { return await run(ctx, parsed.data); }
      catch (error) {
        if (error instanceof InstallmentNotFoundError) return { error: "Plan, row or expense unavailable. Read Daftar and search_records first.", evidenceIds: [] };
        if (error instanceof InstallmentValidationError || error instanceof InstallmentConflictError || error instanceof ChannelLedgerConflict) {
          return { error: error.message, evidenceIds: [] };
        }
        throw error;
      }
    },
  };
}

async function labels(ctx: ToolContext, categoryId: number, channelId: number | null) {
  const [categories, channels] = await Promise.all([getCategories(ctx.db, ctx.userId), ctx.db.listSpendingChannels(ctx.userId, true)]);
  const category = categories.find((item) => item.id === categoryId);
  return { categoryNameAr: category?.nameAr, categoryNameEn: category?.nameEn, channelName: channels.find((item) => item.id === channelId)?.kindName ?? null };
}

function summary(preview: Awaited<ReturnType<typeof previewInstallmentPayment>>) {
  return { proposed: true, planName: preview.planName, rowId: preview.rowId, date: preview.date,
    amount: { amount: preview.amount }, unpaidBefore: { amount: preview.unpaidBefore }, unpaidAfter: { amount: preview.unpaidAfter },
    remainingAfter: { amount: preview.remainingAmountAfter }, safeToSpendBefore: { available: { amount: preview.safeToSpendBefore.available } },
    safeToSpendAfter: { available: { amount: preview.safeToSpendAfter.available } }, evidenceIds: [] };
}

export const installmentPaymentTools: readonly AgentTool[] = [
  tool("propose_installment_payment", "Preview an installment payment for confirmation. Read list_daftar and get_daftar_schedule for plan and row ids. Omit rowId or amount to pay the next unpaid row in full. Amount is EGP. Date cannot be future.",
    z.strictObject({ planId: id, rowId: id.optional(), amount: amount.optional(), date, categoryId: id.optional(), spendingChannelId: id.optional() }),
    { planId: { type: "integer" }, rowId: { type: "integer" }, amount: { type: "number", description: "Amount in EGP." }, date: { type: "string", description: "YYYY-MM-DD" }, categoryId: { type: "integer" }, spendingChannelId: { type: "integer" } },
    ["planId", "date"], async (ctx, args) => {
      const preview = await previewInstallmentPayment(ctx.db, ctx.userId, args.planId, args, ctx.today);
      const input = { rowId: preview.rowId, amount: preview.amount, date: preview.date,
        categoryId: args.categoryId ?? preview.defaultCategoryId, spendingChannelId: args.spendingChannelId ?? preview.defaultChannelId };
      if (input.spendingChannelId !== null) await assertChannelCanReceiveNewRecord(ctx.db, ctx.userId, input.spendingChannelId);
      ctx.onAction?.({ kind: "pay_installment", planId: args.planId, input, preview,
        previewToken: installmentPaymentToken(ctx.userId, preview, input), ...await labels(ctx, input.categoryId, input.spendingChannelId) });
      return summary(preview);
    }),
  tool("propose_installment_expense_link", "Preview linking an existing expense to an installment for confirmation. Read get_daftar_schedule for the row id and search_records for the expense id. The expense remains unchanged and is not charged again.",
    z.strictObject({ planId: id, rowId: id, transactionId: id }),
    { planId: { type: "integer" }, rowId: { type: "integer" }, transactionId: { type: "integer" } },
    ["planId", "rowId", "transactionId"], async (ctx, args) => {
      const input = { rowId: args.rowId, transactionId: args.transactionId };
      const preview = await previewInstallmentExpenseLink(ctx.db, ctx.userId, args.planId, input, ctx.today);
      ctx.onAction?.({ kind: "link_installment_expense", planId: args.planId, input, preview,
        previewToken: installmentPaymentToken(ctx.userId, preview, input), ...await labels(ctx, preview.defaultCategoryId, preview.defaultChannelId) });
      return summary(preview);
    }),
];

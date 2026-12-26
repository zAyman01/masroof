import { randomUUID } from "node:crypto";
import { z } from "zod";
import { toPiasters } from "@masroof/domain/money";
import { getCategories } from "../db/categories";
import { isRealDate } from "../lib/today";
import { ChannelLedgerConflict, assertChannelCanReceiveNewRecord } from "../services/channel-ledger";
import { installmentPaymentToken } from "../services/assistant-installment-preview";
import { gameyaToken, previewGameyaCompletion, previewGameyaCreation, previewGameyaPayout } from "../services/gameya-preview";
import { InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError, listDaftar, previewInstallmentPayment } from "../services/installments";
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
        if (error instanceof InstallmentNotFoundError) return { error: "Gameya unavailable. List Daftar first.", evidenceIds: [] };
        if (error instanceof InstallmentValidationError || error instanceof InstallmentConflictError || error instanceof ChannelLedgerConflict) {
          return { error: error.message, evidenceIds: [] };
        }
        throw error;
      }
    },
  };
}

async function requireGameya(ctx: ToolContext, planId: number) {
  const plan = (await listDaftar(ctx.db, ctx.userId, ctx.today)).plans.find((item) => item.id === planId && item.gameya);
  if (!plan?.gameya) throw new InstallmentNotFoundError();
  return plan;
}

export const gameyaTools: readonly AgentTool[] = [
  tool("propose_gameya", "Prepare a savings circle (Gameya) for confirmation. Ask for the contribution frequency, amount, first due date and remaining count. Expected payout and turn date may be unknown. Amounts are EGP.",
    z.strictObject({ name: z.string().trim().min(1).max(60), categoryId: id.optional(), frequency: z.enum(["monthly", "weekly"]),
      regularAmount: amount, nextDueDate: date, remainingCount: z.number().int().min(1).max(600),
      expectedGross: amount.nullish(), turnDate: date.nullish() }),
    { name: { type: "string" }, categoryId: { type: "integer" }, frequency: { type: "string", enum: ["monthly", "weekly"] },
      regularAmount: { type: "number" }, nextDueDate: { type: "string" }, remainingCount: { type: "integer" },
      expectedGross: { type: "number" }, turnDate: { type: "string" } },
    ["name", "frequency", "regularAmount", "nextDueDate", "remainingCount"], async (ctx, args) => {
      const input = { ...args, name: (ctx.restore?.(args.name) ?? args.name).trim(),
        expectedGross: args.expectedGross ?? null, turnDate: args.turnDate ?? null, requestId: randomUUID() };
      const preview = await previewGameyaCreation(ctx.db, ctx.userId, input);
      input.categoryId = preview.after.categoryId;
      const kind = "create_gameya";
      ctx.onAction?.({ kind, input, preview, previewToken: gameyaToken(ctx.userId, kind, null, input, preview) });
      return { proposed: true, name: preview.after.name, frequency: input.frequency, regularAmount: { amount: input.regularAmount },
        nextDueDate: input.nextDueDate, remainingCount: input.remainingCount, evidenceIds: [] };
    }),
  tool("propose_gameya_contribution", "Preview a Gameya contribution as a linked expense. Read list_daftar and get_daftar_schedule first. Omit rowId or amount to pay the next unpaid row in full. Date cannot be future.",
    z.strictObject({ planId: id, rowId: id.optional(), amount: amount.optional(), date, categoryId: id.optional(), spendingChannelId: id.optional() }),
    { planId: { type: "integer" }, rowId: { type: "integer" }, amount: { type: "number" }, date: { type: "string" },
      categoryId: { type: "integer" }, spendingChannelId: { type: "integer" } }, ["planId", "date"], async (ctx, args) => {
      await requireGameya(ctx, args.planId);
      const preview = await previewInstallmentPayment(ctx.db, ctx.userId, args.planId, args, ctx.today);
      const input = { rowId: preview.rowId, amount: preview.amount, date: preview.date,
        categoryId: args.categoryId ?? preview.defaultCategoryId, spendingChannelId: args.spendingChannelId ?? preview.defaultChannelId };
      if (input.spendingChannelId !== null) await assertChannelCanReceiveNewRecord(ctx.db, ctx.userId, input.spendingChannelId);
      const [categories, channels] = await Promise.all([getCategories(ctx.db, ctx.userId), ctx.db.listSpendingChannels(ctx.userId, true)]);
      const category = categories.find((item) => item.id === input.categoryId);
      const channelName = channels.find((item) => item.id === input.spendingChannelId)?.kindName ?? null;
      const kind = "pay_installment";
      // The regular payment confirmation uses the same preview and token.
      ctx.onAction?.({ kind, planId: args.planId, input, preview, previewToken: installmentPaymentToken(ctx.userId, preview, input),
        categoryNameAr: category?.nameAr, categoryNameEn: category?.nameEn, channelName });
      return { proposed: true, planName: preview.planName, rowId: preview.rowId, date: preview.date, amount: { amount: preview.amount },
        unpaidAfter: { amount: preview.unpaidAfter }, evidenceIds: [] };
    }),
  tool("propose_gameya_payout", "Preview money received from a Gameya. Read its Daftar schedule first. If a contribution was withheld from the payout, supply its rowId; the unpaid amount is calculated automatically. Amount is cash actually received in EGP. Date cannot be future.",
    z.strictObject({ planId: id, date, amount, spendingChannelId: id.nullish(), withheldRowId: id.nullish() }),
    { planId: { type: "integer" }, date: { type: "string" }, amount: { type: "number" },
      spendingChannelId: { type: "integer" }, withheldRowId: { type: "integer" } }, ["planId", "date", "amount"], async (ctx, args) => {
      const plan = await requireGameya(ctx, args.planId);
      const row = args.withheldRowId == null ? undefined : plan.rows.find((item) => item.id === args.withheldRowId && !item.voided);
      if (args.withheldRowId != null && !row) return { error: "Withheld contribution unavailable.", evidenceIds: [] };
      const input = { date: args.date, amount: args.amount, spendingChannelId: args.spendingChannelId ?? null,
        withheldRowId: args.withheldRowId ?? null, withheldAmount: row ? row.plannedAmount - row.paidAmount : 0, requestId: randomUUID() };
      const preview = await previewGameyaPayout(ctx.db, ctx.userId, args.planId, input, ctx.today);
      const kind = "record_gameya_payout";
      ctx.onAction?.({ kind, planId: args.planId, input, preview, previewToken: gameyaToken(ctx.userId, kind, args.planId, input, preview) });
      return { proposed: true, planName: preview.planName, amount: { amount: preview.amount },
        grossAfter: { amount: preview.grossAfter }, receivedAfter: preview.receivedAfter, evidenceIds: [] };
    }),
  tool("propose_gameya_payout_completion", "Preview confirming a Gameya's recorded payout, completing it when the expected amount is unknown, or correcting its expected gross payout. Read Daftar first. Correct requires the new expected gross in EGP.",
    z.strictObject({ planId: id, action: z.enum(["accept", "complete", "correct"]), expectedGross: amount.optional() }),
    { planId: { type: "integer" }, action: { type: "string", enum: ["accept", "complete", "correct"] }, expectedGross: { type: "number" } },
    ["planId", "action"], async (ctx, args) => {
      if ((args.action === "correct") !== (args.expectedGross !== undefined)) {
        return { error: "Supply expectedGross only when correcting the payout.", evidenceIds: [] };
      }
      const input = args.action === "correct" ? { action: args.action, expectedGross: args.expectedGross! } : { action: args.action };
      const preview = await previewGameyaCompletion(ctx.db, ctx.userId, args.planId, input, ctx.today);
      const kind = "complete_gameya_payout";
      ctx.onAction?.({ kind, planId: args.planId, input, preview, previewToken: gameyaToken(ctx.userId, kind, args.planId, input, preview) });
      return { proposed: true, planName: preview.planName, receivedAfter: preview.receivedAfter, evidenceIds: [] };
    }),
];

import { z } from "zod";
import { toPiasters } from "@masroof/domain/money";
import { foldText } from "@masroof/domain/text";
import { getCategories } from "../db/categories";
import { isRealDate } from "../lib/today";
import { assertChannelCanReceiveNewRecord } from "../services/channel-ledger";
import { DebtNotFoundError, DebtValidationError, listDebts, previewDebtRepayment } from "../services/debts";
import { ChannelLedgerConflict } from "../services/channel-ledger";
import { debtPaymentToken } from "../services/assistant-preview";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const amount = z.union([z.number(), z.string()]).transform((value, ctx) => {
  try {
    const result = toPiasters(value);
    if (result > 0 && result <= 2_147_483_647) return result;
  } catch {
    // Report the same validation error for invalid and nonpositive amounts.
  }
  ctx.addIssue({ code: "custom", message: "Enter a positive EGP amount within the supported range." });
  return z.NEVER;
});
const date = z.string().refine(isRealDate, "Enter a real date in YYYY-MM-DD format.");
const id = z.number().int().positive();

function tool<S extends z.ZodType>(
  name: string, description: string, schema: S, properties: Record<string, unknown>,
  required: string[], run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>,
): AgentTool {
  return {
    name, description, schema, parameters: { type: "object", properties, required },
    async run(ctx, args) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return { error: `Invalid arguments for ${name}.`, evidenceIds: [] };
      try {
        return await run(ctx, parsed.data);
      } catch (error) {
        if (error instanceof DebtNotFoundError) return { error: "Debt not found or unavailable. List Daftar first.", evidenceIds: [] };
        if (error instanceof DebtValidationError || error instanceof ChannelLedgerConflict) {
          return { error: error.message, evidenceIds: [] };
        }
        throw error;
      }
    },
  };
}

export const debtTools: readonly AgentTool[] = [
  tool("propose_debt", "Prepare a new personal debt for confirmation. Creating a debt records no income, expense or channel movement.",
    z.strictObject({
      name: z.string().trim().min(1).max(60), originalAmount: amount,
      notes: z.string().trim().max(500).nullable().optional(), repayByDate: date.nullable().optional(),
    }), {
      name: { type: "string", description: "Person owed or reason for the debt." },
      originalAmount: { type: "number", description: "Original amount owed in EGP." },
      notes: { type: "string", description: "Optional user-supplied note." },
      repayByDate: { type: "string", description: "Optional informational date YYYY-MM-DD." },
    }, ["name", "originalAmount"], async (ctx, args) => {
      const notes = (args.notes && (ctx.restore?.(args.notes) ?? args.notes).trim()) || null;
      if (notes && notes.length > 500) return { error: "The note is too long.", evidenceIds: [] };
      const name = (ctx.restore?.(args.name) ?? args.name).trim();
      if (!name || name.length > 60) return { error: "The name must contain 1 to 60 characters.", evidenceIds: [] };
      const action = { kind: "create_debt" as const, name, originalAmount: args.originalAmount, notes, repayByDate: args.repayByDate ?? null };
      ctx.onAction?.(action);
      return { proposed: true, name, originalAmount: { amount: args.originalAmount }, repayByDate: action.repayByDate, evidenceIds: [] };
    }),
  tool("propose_debt_repayment", "Preview and propose a personal debt repayment for confirmation. Supply the exact name when the user names the person. Duplicate names require clarification. Use debtId only when the user has identified the specific record. The date cannot be in the future. Amounts are in EGP.",
    z.strictObject({
      debtId: id.optional(), name: z.string().trim().min(1).max(60).optional(), amount, date, categoryId: id.optional(), spendingChannelId: id.optional(),
    }), {
      debtId: { type: "integer", description: "Debt id from list_daftar." },
      name: { type: "string", description: "Exact person or debt name when specified by the user." },
      amount: { type: "number", description: "Amount repaid in EGP." },
      date: { type: "string", description: "Date paid YYYY-MM-DD." },
      categoryId: { type: "integer", description: "Expense category id. Defaults to the manual repayment category." },
      spendingChannelId: { type: "integer", description: "Spending channel id. Defaults to the user's usual channel." },
    }, ["amount", "date"], async (ctx, args) => {
      if ((args.debtId === undefined) === (args.name === undefined)) {
        return { error: "Supply exactly one debt id or name.", evidenceIds: [] };
      }
      let debtId = args.debtId;
      if (args.name !== undefined) {
        const name = foldText(args.name);
        const matches = (await listDebts(ctx.db, ctx.userId, ctx.today)).debts.filter((debt) => foldText(debt.name) === name);
        if (matches.length > 1) return { error: "Several debts have that name. Ask the user to choose.", evidenceIds: [] };
        debtId = matches[0]?.id;
      }
      if (debtId === undefined) throw new DebtNotFoundError();
      const preview = await previewDebtRepayment(ctx.db, ctx.userId, debtId, {
        amount: args.amount, date: args.date, categoryId: args.categoryId,
      }, ctx.today);
      const channelId = args.spendingChannelId ?? preview.defaultChannelId;
      if (channelId !== null) await assertChannelCanReceiveNewRecord(ctx.db, ctx.userId, channelId);
      const [categories, channels] = await Promise.all([
        getCategories(ctx.db, ctx.userId),
        ctx.db.listSpendingChannels(ctx.userId, true),
      ]);
      const category = categories.find((item) => item.id === preview.defaultCategoryId);
      if (!category) return { error: "The expense category is unavailable.", evidenceIds: [] };
      const channel = channels.find((item) => item.id === channelId);
      ctx.onAction?.({
        kind: "pay_debt", debtId: preview.debtId, debtName: preview.debtName,
        amount: preview.amount, date: preview.date, categoryId: preview.defaultCategoryId,
        spendingChannelId: channelId, remainingBefore: preview.remainingBefore,
        previewToken: debtPaymentToken(ctx.userId, preview, channelId),
        categoryNameAr: category.nameAr, categoryNameEn: category.nameEn, channelName: channel?.kindName ?? null,
        safeToSpendBefore: preview.safeToSpendBefore, safeToSpendAfter: preview.safeToSpendAfter,
      });
      return {
        proposed: true, debtId: preview.debtId, debtName: preview.debtName, date: preview.date,
        amount: { amount: preview.amount }, remainingBefore: { amount: preview.remainingBefore },
        remainingAfter: { amount: preview.remainingAfter }, cycle: { date: preview.cycle.start, end: preview.cycle.end },
        safeToSpendBefore: { available: { amount: preview.safeToSpendBefore.available }, safePerDay: { amount: preview.safeToSpendBefore.safePerDay } },
        safeToSpendAfter: { available: { amount: preview.safeToSpendAfter.available }, safePerDay: { amount: preview.safeToSpendAfter.safePerDay } },
        evidenceIds: [],
      };
    }),
];

import { z } from "zod";
import { toPiasters } from "@masroof/domain/money";
import { isRealDate } from "../lib/today";
import { InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError, type UpdateInstallmentPlanInput } from "../services/installments";
import { installmentPlanToken, previewInstallmentPlanCreation, previewInstallmentPlanUpdate } from "../services/installment-plan-preview";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const amount = z.union([z.number(), z.string()]).transform((value, ctx) => {
  try {
    const result = toPiasters(value);
    if (result >= 0 && result <= 2_147_483_647) return result;
  } catch { /* Invalid EGP amount. */ }
  ctx.addIssue({ code: "custom", message: "Invalid EGP amount." });
  return z.NEVER;
});
const positive = amount.refine((value) => value > 0);
const date = z.string().refine(isRealDate);
const id = z.number().int().positive();
const facts = {
  name: z.string().trim().min(1).max(60).optional(),
  categoryId: id.optional(),
  monthlyAmount: positive.optional(),
  provider: z.string().trim().max(120).nullable().optional(),
  purchaseDate: date.nullable().optional(),
  cashPrice: amount.nullable().optional(),
  financedAmount: amount.nullable().optional(),
  downPaymentAmount: amount.nullable().optional(),
  downPaymentDate: date.nullable().optional(),
  priorCount: z.number().int().min(0).nullable().optional(),
  priorAmount: amount.nullable().optional(),
  priorLastPaidDate: date.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
};
const create = z.strictObject({
  ...facts, name: z.string().trim().min(1).max(60), monthlyAmount: positive,
  nextDueDate: date, paymentsRemaining: z.number().int().min(1).max(600).optional(),
  schedule: z.array(z.strictObject({ dueDate: date, plannedAmount: positive })).min(1).max(600).optional(),
});
const update = z.strictObject({
  ...facts, planId: id, anchorDay: z.number().int().min(1).max(31).optional(),
  schedule: z.array(z.strictObject({ id: id.optional(), dueDate: date, plannedAmount: positive })).min(1).max(600).optional(),
});
const properties: Record<string, unknown> = {
  name: { type: "string", description: "Plan name." },
  categoryId: { type: "integer", description: "Expense category id, if known." },
  monthlyAmount: { type: "number", description: "Regular monthly payment in EGP." },
  provider: { type: "string" }, purchaseDate: { type: "string" },
  cashPrice: { type: "number" }, financedAmount: { type: "number" },
  downPaymentAmount: { type: "number" }, downPaymentDate: { type: "string" },
  priorCount: { type: "integer" }, priorAmount: { type: "number" },
  priorLastPaidDate: { type: "string" }, notes: { type: "string" },
};
const scheduleProperty = {
  type: "array", description: "Complete schedule of unpaid rows, with dates and amounts in EGP. For edits include existing unpaid row ids; omit ids for new rows. Paid rows are preserved automatically.",
  items: { type: "object", properties: { id: { type: "integer" }, dueDate: { type: "string" }, plannedAmount: { type: "number" } }, required: ["dueDate", "plannedAmount"] },
};
function tool<S extends z.ZodType>(name: string, description: string, schema: S, props: Record<string, unknown>, required: string[], run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>): AgentTool {
  return {
    name, description, schema, parameters: { type: "object", properties: props, required },
    async run(ctx, args) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return { error: `Invalid arguments for ${name}.`, evidenceIds: [] };
      try { return await run(ctx, parsed.data); }
      catch (error) {
        if (error instanceof InstallmentNotFoundError) return { error: "Installment plan unavailable. List Daftar first.", evidenceIds: [] };
        if (error instanceof InstallmentValidationError || error instanceof InstallmentConflictError) return { error: error.message, evidenceIds: [] };
        throw error;
      }
    },
  };
}
function restoreText(ctx: ToolContext, input: { name?: string; notes?: string | null; provider?: string | null }) {
  const result = { ...input };
  for (const key of ["name", "notes", "provider"] as const) {
    const value = result[key];
    if (typeof value === "string") result[key] = (ctx.restore?.(value) ?? value).trim();
  }
  return result;
}
export const installmentPlanTools: readonly AgentTool[] = [
  tool("propose_installment_plan", "Prepare a new installment plan for confirmation. Supply name, monthly amount, next due date and remaining payment count or a complete dated schedule. Amounts are EGP. This does not record an expense.",
    create, { ...properties, nextDueDate: { type: "string" }, paymentsRemaining: { type: "integer" }, schedule: scheduleProperty },
    ["name", "monthlyAmount", "nextDueDate"], async (ctx, args) => {
      const input = { ...args, ...restoreText(ctx, args) };
      const preview = await previewInstallmentPlanCreation(ctx.db, ctx.userId, input);
      input.categoryId = preview.after.categoryId;
      ctx.onAction?.({ kind: "create_installment_plan", input, preview });
      return { proposed: true, name: preview.after.name, monthlyAmount: { amount: preview.after.monthlyAmount },
        nextDueDate: preview.after.nextDueDate, paymentCount: preview.after.paymentCount,
        totalAmount: { amount: preview.after.totalAmount }, evidenceIds: [] };
    }),
  tool("propose_installment_plan_edit", "Prepare an edit to an ordinary installment plan for confirmation. Identify planId from list_daftar. Only unpaid rows may change. When supplying schedule, include all unpaid rows to keep and use row ids from get_daftar_schedule. Omitted fields stay unchanged.",
    update, { ...properties, planId: { type: "integer" }, anchorDay: { type: "integer" }, schedule: scheduleProperty },
    ["planId"], async (ctx, { planId, ...args }) => {
      const input: UpdateInstallmentPlanInput = { ...args, ...restoreText(ctx, args) };
      const first = await previewInstallmentPlanUpdate(ctx.db, ctx.userId, planId, input, ctx.today);
      // Match the manual editor: regular unpaid rows follow the new monthly
      // amount, while individually overridden amounts remain unchanged.
      if (input.monthlyAmount !== undefined && input.monthlyAmount !== first.before?.monthlyAmount && input.schedule === undefined && first.before?.rows.some((row) => row.paidAmount === 0)) {
        const monthlyAmount = input.monthlyAmount;
        const oldMonthlyAmount = first.before.monthlyAmount;
        input.schedule = first.before.rows.filter((row) => row.paidAmount === 0).map((row) => ({
          id: row.id, dueDate: row.dueDate,
          plannedAmount: row.plannedAmount === oldMonthlyAmount ? monthlyAmount : row.plannedAmount,
        }));
      }
      input.paidRowIds = (first.before?.rows ?? []).filter((row) => row.paidAmount > 0).map((row) => row.id!);
      const preview = await previewInstallmentPlanUpdate(ctx.db, ctx.userId, planId, input, ctx.today);
      ctx.onAction?.({ kind: "update_installment_plan", planId, input, preview, previewToken: installmentPlanToken(ctx.userId, planId, input, preview) });
      return { proposed: true, name: preview.after.name, monthlyAmount: { amount: preview.after.monthlyAmount },
        nextDueDate: preview.after.nextDueDate, paymentCount: preview.after.paymentCount,
        totalAmount: { amount: preview.after.totalAmount }, evidenceIds: [] };
    }),
];

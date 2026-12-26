import { z } from "zod";
import { planActionSchemas } from "./plan-action-schema";
import { isRealDate } from "../lib/today";
import { channelChangeInputSchema, channelChangePreviewSchema } from "./channel-change-schema";

// Reviewed actions carry integer piasters, unlike the web form's EGP strings.
const date = z.string().refine(isRealDate);
const amount = z.number().int().positive().max(2147483647);
const nonnegative = z.number().int().nonnegative().max(2147483647);
const aggregate = z.number().int().nonnegative().safe();
const id = z.number().int().positive().max(2147483647);
const count = z.number().int().min(0).max(2147483647);
const effect = z.strictObject({ available: z.number().int().safe(), safePerDay: z.number().int().safe() });
const facts = {
  provider: z.string().max(120).nullable().optional(),
  purchaseDate: date.nullable().optional(),
  cashPrice: nonnegative.nullable().optional(),
  financedAmount: nonnegative.nullable().optional(),
  downPaymentAmount: nonnegative.nullable().optional(),
  downPaymentDate: date.nullable().optional(),
  priorCount: count.nullable().optional(),
  priorAmount: nonnegative.nullable().optional(),
  priorLastPaidDate: date.nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
};
const name = z.string().trim().min(1).max(60);
const scheduleRow = { dueDate: date, plannedAmount: amount };
export const reviewedPlanCreateInput = z.strictObject({
  name, categoryId: id.optional(), monthlyAmount: amount, nextDueDate: date,
  paymentsRemaining: z.number().int().min(1).max(600).optional(),
  schedule: z.array(z.strictObject(scheduleRow)).min(1).max(600).optional(), ...facts,
});
export const reviewedPlanUpdateInput = z.strictObject({
  name: name.optional(), categoryId: id.optional(), monthlyAmount: amount.optional(),
  anchorDay: z.number().int().min(1).max(31).optional(),
  schedule: z.array(z.strictObject({ id: id.optional(), ...scheduleRow })).min(1).max(600).optional(),
  paidRowIds: z.array(id).max(600).optional(), ...facts,
});
const snapshot = z.strictObject({
  name, categoryId: id, categoryNameAr: z.string().max(120), categoryNameEn: z.string().max(120),
  monthlyAmount: amount, anchorDay: z.number().int().min(1).max(31), nextDueDate: date, paymentCount: count, totalAmount: z.number().int().positive().safe(),
  // An edit can preserve paid rows alongside up to 600 submitted unpaid rows.
  rows: z.array(z.strictObject({ id: id.optional(), dueDate: date, plannedAmount: amount, paidAmount: nonnegative })),
  provider: z.string().max(120).nullable(), purchaseDate: date.nullable(), cashPrice: nonnegative.nullable(),
  financedAmount: nonnegative.nullable(), downPaymentAmount: nonnegative.nullable(), downPaymentDate: date.nullable(),
  priorCount: count.nullable(), priorAmount: nonnegative.nullable(), priorLastPaidDate: date.nullable(), notes: z.string().max(500).nullable(),
});
const preview = z.strictObject({ before: snapshot.nullable(), after: snapshot });
const paymentEffect = z.strictObject({ available: z.number().int().safe(), safePerDay: z.number().int().safe(), installment: z.number().int().safe() });
const paymentPreview = z.strictObject({
  planId: id, planName: z.string().max(120), rowId: id, dueDate: date, date,
  cycle: z.strictObject({ start: date, end: date, lengthDays: z.number().int().positive() }), inCurrentCycle: z.boolean(),
  amount, unpaidBefore: amount, unpaidAfter: nonnegative,
  rowStatusAfter: z.enum(["unpaid", "partially_paid", "settled"]),
  remainingAmountBefore: aggregate, remainingAmountAfter: aggregate, reserveBefore: aggregate, reserveAfter: aggregate,
  safeToSpendBefore: paymentEffect, safeToSpendAfter: paymentEffect, defaultCategoryId: id, defaultChannelId: id.nullable(),
});
const linkPreview = paymentPreview.extend({ transactionId: id, expense: z.strictObject({
  categoryId: id, spendingChannelId: id.nullable(), merchantNorm: z.string(), note: z.string(),
}) });
const token = z.string().regex(/^[a-f0-9]{64}$/);
const cycle = z.strictObject({ start: date, end: date, lengthDays: z.number().int().positive() });
const planRow = z.strictObject({
  rowId: id, sequence: count, dueDate: date, plannedAmount: amount, paidAmount: aggregate, unpaid: aggregate,
});
const lifecycle = {
  planId: id, planName: z.string().max(120), today: date, cycle,
  reserveBefore: aggregate, reserveAfter: aggregate,
  safeToSpendBefore: paymentEffect, safeToSpendAfter: paymentEffect,
};
const settlementPreview = z.strictObject({
  ...lifecycle, date, amount: aggregate, allocations: z.array(planRow),
  defaultCategoryId: id, defaultChannelId: id.nullable(),
});
const cancellationPreview = z.strictObject({
  ...lifecycle, unpaidAmount: aggregate, paidAmount: aggregate, linkedPaymentCount: count,
  blocked: z.strictObject({ transactionId: id, date, amount, merchantNorm: z.string() }).nullable(),
  rows: z.array(planRow),
});
const restorePreview = z.strictObject({
  ...lifecycle, unpaidAmount: aggregate, overdueAmount: aggregate, becomesCompleted: z.boolean(), rows: z.array(planRow),
});
const requestId = z.string().trim().min(1).max(100);
const gameyaInput = z.strictObject({ name, categoryId: id.optional(), frequency: z.enum(["monthly", "weekly"]),
  regularAmount: amount, nextDueDate: date, remainingCount: z.number().int().min(1).max(600),
  expectedGross: amount.nullable(), turnDate: date.nullable(), requestId });
const gameyaPreview = z.strictObject({ before: z.null(), after: snapshot.extend({
  frequency: z.enum(["monthly", "weekly"]), expectedGross: amount.nullable(), turnDate: date.nullable(),
}) });
const payoutInput = z.strictObject({ date, amount, requestId, spendingChannelId: id.nullable(),
  withheldRowId: id.nullable(), withheldAmount: nonnegative });
const payoutPreview = z.strictObject({ planId: id, planName: z.string().max(120), date, amount,
  withheldRowId: id.nullable(), withheldAmount: nonnegative, spendingChannelId: id.nullable(),
  expectedGross: amount.nullable(), grossBefore: aggregate, grossAfter: aggregate, receivedAfter: z.boolean(),
  channelName: z.string().nullable(), withheldDueDate: date.nullable() });
const completionInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("accept") }), z.strictObject({ action: z.literal("complete") }),
  z.strictObject({ action: z.literal("correct"), expectedGross: amount }),
]);
const completionPreview = z.strictObject({ planId: id, planName: z.string().max(120), expectedGross: amount.nullable(),
  grossReceived: aggregate, received: z.boolean(), action: z.enum(["accept", "complete", "correct"]),
  expectedGrossAfter: amount.nullable(), receivedAfter: z.boolean() });

// Add each reviewed action here as its confirmation contract becomes available.
export const reviewedActionSchema = z.discriminatedUnion("kind", [
  ...planActionSchemas,
  z.strictObject({ kind: z.literal("edit_entry"), entryId: id, expectedRevision: id, date, amount,
    type: z.enum(["expense", "income"]), categoryKey: z.string().min(1).max(60),
    merchantNorm: z.string().max(60), note: z.string().max(200),
    previous: z.strictObject({ date, amount, type: z.enum(["expense", "income"]),
      categoryKey: z.string().min(1).max(60), merchantNorm: z.string().max(60), note: z.string().max(200) }) }),
  z.strictObject({ kind: z.literal("delete_entry"), entryId: id, expectedRevision: id, date, amount,
    merchantNorm: z.string().max(60), note: z.string().max(200), categoryKey: z.string().max(60).nullable() }),
  z.strictObject({ kind: z.literal("change_spending_channels"), input: channelChangeInputSchema,
    preview: channelChangePreviewSchema, previewToken: token }),
  z.strictObject({ kind: z.literal("create_gameya"), input: gameyaInput, preview: gameyaPreview, previewToken: token }),
  z.strictObject({ kind: z.literal("record_gameya_payout"), planId: id, input: payoutInput, preview: payoutPreview, previewToken: token }),
  z.strictObject({ kind: z.literal("complete_gameya_payout"), planId: id, input: completionInput, preview: completionPreview, previewToken: token }),
  z.strictObject({ kind: z.literal("settle_installment_plan"), planId: id,
    input: z.strictObject({ date, amount, categoryId: id, spendingChannelId: id.nullable() }),
    preview: settlementPreview, previewToken: token }),
  z.strictObject({ kind: z.literal("cancel_installment_plan"), planId: id,
    input: z.strictObject({ reason: z.string().max(300).nullable() }),
    preview: cancellationPreview, previewToken: token }),
  z.strictObject({ kind: z.literal("restore_installment_plan"), planId: id, preview: restorePreview, previewToken: token }),
  z.strictObject({ kind: z.literal("pay_installment"), planId: id,
    input: z.strictObject({ rowId: id, amount, date, categoryId: id, spendingChannelId: id.nullable() }),
    preview: paymentPreview, previewToken: token, categoryNameAr: z.string().optional(), categoryNameEn: z.string().optional(), channelName: z.string().nullable().optional() }),
  z.strictObject({ kind: z.literal("link_installment_expense"), planId: id,
    input: z.strictObject({ rowId: id, transactionId: id }), preview: linkPreview, previewToken: token,
    categoryNameAr: z.string().optional(), categoryNameEn: z.string().optional(), channelName: z.string().nullable().optional() }),
  z.strictObject({ kind: z.literal("create_debt"), name, originalAmount: amount,
    notes: z.string().max(500).nullable(), repayByDate: date.nullable() }),
  z.strictObject({ kind: z.literal("pay_debt"), debtId: id, debtName: name, amount, date,
    categoryId: id, spendingChannelId: id.nullable(), remainingBefore: amount, previewToken: z.string().regex(/^[a-f0-9]{64}$/),
    safeToSpendBefore: effect, safeToSpendAfter: effect, categoryNameAr: z.string().optional(), categoryNameEn: z.string().optional(), channelName: z.string().nullable().optional() }),
  z.strictObject({ kind: z.literal("create_installment_plan"), input: reviewedPlanCreateInput, preview }),
  z.strictObject({ kind: z.literal("update_installment_plan"), planId: id, input: reviewedPlanUpdateInput, preview,
    previewToken: z.string().regex(/^[a-f0-9]{64}$/) }),
]);

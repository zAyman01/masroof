import { z } from "zod";
import { isRealDate } from "../lib/today";

// Reviewed actions carry integer piasters, unlike the web form's EGP strings.
const date = z.string().refine(isRealDate);
const amount = z.number().int().positive().max(2147483647);
const nonnegative = z.number().int().nonnegative().max(2147483647);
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

// Add each reviewed action here as its confirmation contract becomes available.
export const reviewedActionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create_debt"), name, originalAmount: amount,
    notes: z.string().max(500).nullable(), repayByDate: date.nullable() }),
  z.strictObject({ kind: z.literal("pay_debt"), debtId: id, debtName: name, amount, date,
    categoryId: id, spendingChannelId: id.nullable(), remainingBefore: amount, previewToken: z.string().regex(/^[a-f0-9]{64}$/),
    safeToSpendBefore: effect, safeToSpendAfter: effect, categoryNameAr: z.string().optional(), categoryNameEn: z.string().optional(), channelName: z.string().nullable().optional() }),
  z.strictObject({ kind: z.literal("create_installment_plan"), input: reviewedPlanCreateInput, preview }),
  z.strictObject({ kind: z.literal("update_installment_plan"), planId: id, input: reviewedPlanUpdateInput, preview,
    previewToken: z.string().regex(/^[a-f0-9]{64}$/) }),
]);

import { z } from "zod";
import { isRealDate } from "../lib/today";

const id = z.number().int().positive().max(2147483647);
const amount = z.number().int().nonnegative().max(2147483647);
const name = z.string().trim().min(1).max(60);
const date = z.string().refine(isRealDate);
const token = z.string().regex(/^[a-f0-9]{64}$/);
const key = z.string().min(1).max(60);
const kind = z.enum(["weekly_allowance", "category_cap", "goal_boost", "bill_review"]);
const goal = z.strictObject({ id, name, target: amount, saved: amount, deadline: date.nullable(),
  monthlyContribution: amount, savingsChannelId: id.nullable(), savingsConvertedAt: z.number().int().nullable() });
const fixed = z.strictObject({ id, name, categoryId: id, expectedAmount: amount });
const target = z.strictObject({ id, findingKey: z.string().max(300), kind, categoryId: id.nullable(),
  amount: amount.nullable(), fromCycle: date, createdOn: date.nullable() });

export const planActionSchemas = [
  z.strictObject({ kind: z.literal("create_goal"), name, target: amount, saved: amount, deadline: date,
    monthlyContribution: amount, previewToken: token }),
  z.strictObject({ kind: z.literal("update_goal"), goalId: id, name, target: amount, saved: amount,
    deadline: date.nullable(), monthlyContribution: amount, previous: goal, previewToken: token }),
  z.strictObject({ kind: z.literal("delete_goal"), goalId: id, name, target: amount, saved: amount,
    previous: goal, previewToken: token }),
  z.strictObject({ kind: z.literal("upsert_fixed_item"), fixedItemId: id.optional(), name, categoryKey: key,
    expected: amount, previous: fixed.nullable(), previewToken: token }),
  z.strictObject({ kind: z.literal("delete_fixed_item"), fixedItemId: id, name, categoryKey: key.nullable(),
    expected: amount, previous: fixed, previewToken: token }),
  z.strictObject({ kind: z.literal("create_target"), targetKind: kind, categoryKey: key.nullable(),
    amount: amount.nullable(), previewToken: token }),
  z.strictObject({ kind: z.literal("delete_target"), targetId: id, targetKind: kind, categoryKey: key.nullable(),
    amount: amount.nullable(), previous: target, previewToken: token }),
  z.strictObject({ kind: z.literal("finding_action"), findingKey: z.string().min(1).max(200),
    action: z.enum(["accept", "dismiss", "snooze", "not_helpful"]), findingType: z.string().min(1).max(100),
    subject: z.string().max(60), targetKind: kind.optional(), categoryId: id.optional(), categoryKey: key.nullable().optional(),
    amount: amount.nullable().optional(), previewToken: token }),
] as const;
export const planActionSchema = z.discriminatedUnion("kind", planActionSchemas);
export type PlanAction = z.infer<typeof planActionSchema>;

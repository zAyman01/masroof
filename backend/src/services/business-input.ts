import { z } from "zod";
import { toPiasters } from "@masroof/domain/money";
import { MAX_NAME, egp, isRealDate } from "./goal-input";

export const goalPatchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(MAX_NAME).optional(),
    target: egp.refine((p) => p > 0, "target must be positive").optional(),
    saved: egp.optional(),
    deadline: z.union([z.string().refine(isRealDate, "deadline must be a real YYYY-MM-DD date"), z.null()]).optional(),
    monthlyContribution: egp.optional(),
    savingsChannelId: z.number().int().positive().nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "at least one field required");

export const fixedItemSchema = z.strictObject({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(60),
  categoryKey: z.string().min(1).max(60),
  expected: egp.refine((p) => p > 0, "expected must be positive"),
});

export const profilePatchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    salary: egp.optional(),
    payDay: z.number().int().min(1).max(31).optional(),
    language: z.enum(["ar", "en"]).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "at least one field required");

const positiveEgp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    const p = toPiasters(v);
    if (p > 0) return p;
  } catch {
    // falls through
  }
  ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
  return z.NEVER;
});

export const targetBodySchema = z
  .strictObject({
    kind: z.enum(["weekly_allowance", "category_cap", "goal_boost", "bill_review"]),
    categoryKey: z.string().min(1).max(60).optional(),
    amount: positiveEgp.optional(),
  })
  .superRefine((t, ctx) => {
    const needsAmount = t.kind !== "bill_review";
    const needsCategory = t.kind === "category_cap";
    if (needsAmount && t.amount === undefined) ctx.addIssue({ code: "custom", path: ["amount"], message: "amount required" });
    if (needsCategory && t.categoryKey === undefined) ctx.addIssue({ code: "custom", path: ["categoryKey"], message: "categoryKey required" });
  });

const MAX_KEY = 200;

/** EGP as a number or string ("1,250", "١٢٥٠") -> positive piasters. */
const targetSchema = z
  .object({
    kind: z.enum(["weekly_allowance", "category_cap", "goal_boost", "bill_review"]),
    categoryId: z.number().int().positive().optional(),
    amount: positiveEgp.optional(),
  })
  .superRefine((t, ctx) => {
    const needsAmount = t.kind !== "bill_review";
    const needsCategory = t.kind === "category_cap";
    if (needsAmount && t.amount === undefined) ctx.addIssue({ code: "custom", path: ["amount"], message: "amount required" });
    if (needsCategory && t.categoryId === undefined) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "categoryId required" });
  });

export const findingBodySchema = z
  .object({
    key: z.string().min(1).max(MAX_KEY),
    action: z.enum(["accept", "dismiss", "snooze", "not_helpful"]),
    target: targetSchema.optional(),
  })
  .superRefine((b, ctx) => {
    if (b.action === "accept" && !b.target) ctx.addIssue({ code: "custom", path: ["target"], message: "target required" });
  });

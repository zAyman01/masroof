import { z } from "zod";
import { toPiasters } from "@masroof/domain/money";

export const MAX_NAME = 60;

/** EGP as a number or string ("1,250.50", "١٢٥٠") -> piasters (>= 0). */
export const egp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    return toPiasters(v);
  } catch {
    ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
    return z.NEVER;
  }
});

/** `YYYY-MM-DD` that is a real calendar date (rejects 2027-02-30). */
export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === s;
}

const bodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(MAX_NAME),
    target: egp.refine((p) => p > 0, "target must be positive"),
    saved: egp.default(0),
    deadline: z.string().refine(isRealDate, "deadline must be a real YYYY-MM-DD date"),
    monthlyContribution: egp.default(0),
    savingsChannelId: z.number().int().positive().nullable().optional(),
  })
  .refine((b) => b.saved <= b.target, { path: ["saved"], message: "saved cannot exceed target" });

export function parseNewGoal(body: unknown, today: string) {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { error: "invalid goal body" } as const;
  if (parsed.data.deadline <= today) return { error: "deadline must be after today" } as const;
  return { data: parsed.data } as const;
}

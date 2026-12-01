import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { toPiasters } from "@/domain/money";
import { currentUserId, NoProfileError } from "@/lib/session";
import { todayCairo } from "@/lib/today";
import { applyFindingAction, FindingNotFoundError, type AcceptTarget } from "@/services/coach";

export type FindingsDeps = { getDb: () => Db | Promise<Db> | Promise<Db>; today: () => string };

const defaultDeps: FindingsDeps = { getDb: () => getDb(), today: () => todayCairo() };

const MAX_KEY = 200;

/** EGP as a number or string ("1,250", "١٢٥٠") -> positive piasters. */
const positiveEgp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    const p = toPiasters(v);
    if (p > 0) return p;
  } catch {
    // falls through to the issue below
  }
  ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
  return z.NEVER;
});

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

const bodySchema = z
  .object({
    key: z.string().min(1).max(MAX_KEY),
    action: z.enum(["accept", "dismiss", "snooze", "not_helpful"]),
    target: targetSchema.optional(),
  })
  .superRefine((b, ctx) => {
    if (b.action === "accept" && !b.target) ctx.addIssue({ code: "custom", path: ["target"], message: "target required" });
  });

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * POST /api/findings `{ key, action: 'accept'|'dismiss'|'snooze'|'not_helpful', target? }`
 * -> the updated coach payload `{ suppressed, findings, targets }` (see `getFindings`).
 * `target` = `{ kind, categoryId?, amount? }` with `amount` in EGP (converted to piasters here);
 * required for `accept` (`category_cap` needs categoryId + amount, `weekly_allowance` and
 * `goal_boost` need amount, `bill_review` needs neither). Ignored for other actions.
 * Errors: 400 invalid body or category, 404 `key` is not a finding currently shown, 409 no profile.
 */
export async function handleFindings(req: Request, deps: FindingsDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid findings body");
  const { key, action, target } = parsed.data;

  try {
    const db = await deps.getDb();
    const userId = await currentUserId(db);
    let acceptTarget: AcceptTarget | undefined;
    if (action === "accept" && target) {
      if (target.categoryId !== undefined) {
        const category = (await getCategories(db)).find((c) => c.id === target.categoryId);
        if (!category || category.kind !== "expense") return error(400, "unknown expense category");
      }
      acceptTarget = { kind: target.kind, categoryId: target.categoryId ?? null, amount: target.amount ?? null };
    }
    return Response.json(await applyFindingAction(db, userId, deps.today(), { key, action, target: acceptTarget }));
  } catch (e) {
    if (e instanceof NoProfileError) return error(409, "no profile");
    if (e instanceof FindingNotFoundError) return error(404, "finding not found");
    console.error("findings failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not apply action");
  }
}

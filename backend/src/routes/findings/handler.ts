import { findingBodySchema as bodySchema } from "@/services/business-input";
import { getDb, type Db } from "@/db/client";
import { todayCairo } from "@/lib/today";
import { FindingNotFoundError, type AcceptTarget } from "@/services/coach";
import { applyValidatedFinding, BusinessError } from "@/services/plan-business";

export type FindingsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: FindingsDeps = { getDb: () => getDb(), today: () => todayCairo() };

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
export async function handleFindings(req: Request, userId: number | null, deps: FindingsDeps = defaultDeps): Promise<Response> {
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
    if (userId === null) return error(409, "no profile");
    const db = await deps.getDb();
    let acceptTarget: AcceptTarget | undefined;
    if (action === "accept" && target) {
      acceptTarget = { kind: target.kind, categoryId: target.categoryId ?? null, amount: target.amount ?? null };
    }
    return Response.json(await applyValidatedFinding(db, userId, deps.today(), { key, action, target: acceptTarget }));
  } catch (e) {
    if (e instanceof BusinessError) return error(e.status, e.message);
    if (e instanceof FindingNotFoundError) return error(404, "finding not found");
    console.error("findings failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not apply action");
  }
}

import { targetBodySchema as bodySchema } from "@/services/business-input";
import { getDb, type Db } from "@/db/client";
import { todayCairo } from "@/lib/today";
import { BusinessError, createTarget, removeTarget } from "@/services/plan-business";

export type TargetsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: TargetsDeps = { getDb: () => getDb(), today: () => todayCairo() };

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * POST /api/targets `{ kind, categoryKey?, amount? (EGP) }` -> 201 `{ id, target }`.
 * Adds a standalone budget target (weekly allowance, category cap, goal boost, or bill review)
 * directly from the assistant without needing an existing finding.
 */
export async function handlePostTarget(req: Request, userId: number | null, deps: TargetsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid target body");
  try {
    const db = await deps.getDb();
    return Response.json(await createTarget(db, userId, deps.today(), parsed.data), { status: 201 });
  } catch (e) {
    if (e instanceof BusinessError) return error(e.status, e.message);
    console.error("targets create failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not create target");
  }
}

/** DELETE /api/targets/:id -> `{ id }`. */
export async function handleDeleteTarget(
  rawId: string,
  userId: number | null,
  deps: TargetsDeps = defaultDeps,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    return Response.json(await removeTarget(db, userId, id));
  } catch (e) {
    if (e instanceof BusinessError) return error(e.status, e.message);
    console.error("targets delete failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not delete target");
  }
}

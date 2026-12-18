import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { deleteTarget, getUser, insertTarget } from "@/db/repo";
import { cycleFor } from "@masroof/domain/cycle";
import { toPiasters } from "@masroof/domain/money";
import { todayCairo } from "@/lib/today";

export type TargetsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: TargetsDeps = { getDb: () => getDb(), today: () => todayCairo() };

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

const bodySchema = z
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
  const { kind, categoryKey, amount } = parsed.data;

  try {
    const db = await deps.getDb();
    let categoryId: number | null = null;
    if (categoryKey !== undefined) {
      const cat = (await getCategories(db, userId)).find((c) => c.key === categoryKey);
      if (!cat || cat.kind !== "expense") return error(400, "unknown expense category");
      categoryId = cat.id;
    }
    const today = deps.today();
    const user = await getUser(db, userId);
    const fromCycle = cycleFor(today, user.payDay).start;
    const findingKey = `assistant:${kind}:${categoryKey ?? "all"}:${today}`;
    const id = await insertTarget(db, userId, {
      findingKey,
      kind,
      categoryId,
      amount: kind === "bill_review" ? null : (amount ?? null),
      fromCycle,
      createdOn: today,
    });
    return Response.json(
      {
        id,
        target: {
          id,
          findingKey,
          kind,
          categoryId,
          amount: kind === "bill_review" ? null : (amount ?? null),
          fromCycle,
          createdOn: today,
        },
      },
      { status: 201 },
    );
  } catch (e) {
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
    const ok = await deleteTarget(db, userId, id);
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    console.error("targets delete failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not delete target");
  }
}

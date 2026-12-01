import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { toPiasters } from "@/domain/money";
import { currentUserId, NoProfileError } from "@/lib/session";
import { todayCairo } from "@/lib/today";
import { createGoal, listGoalViews } from "@/services/goals";

export type GoalsDeps = { getDb: () => Db | Promise<Db> | Promise<Db>; today: () => string };

const defaultDeps: GoalsDeps = { getDb: () => getDb(), today: () => todayCairo() };

const MAX_NAME = 60;

/** EGP as a number or string ("1,250.50", "١٢٥٠") -> piasters (>= 0). */
const egp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    return toPiasters(v);
  } catch {
    ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
    return z.NEVER;
  }
});

/** `YYYY-MM-DD` that is a real calendar date (rejects 2027-02-30). */
function isRealDate(s: string): boolean {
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
  })
  .refine((b) => b.saved <= b.target, { path: ["saved"], message: "saved cannot exceed target" });

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function failure(e: unknown, what: string): Response {
  if (e instanceof NoProfileError) return error(409, "no profile");
  console.error(`goals ${what} failed`, e instanceof Error ? e.name : typeof e);
  return error(500, `could not ${what} goals`);
}

/** GET /api/goals -> `{ goals: GoalView[] }` (money in piasters; `plan` null without a deadline). 409 no profile. */
export async function handleGetGoals(deps: GoalsDeps = defaultDeps): Promise<Response> {
  try {
    const db = await deps.getDb();
    return Response.json({ goals: await listGoalViews(db, await currentUserId(db), deps.today()) });
  } catch (e) {
    return failure(e, "read");
  }
}

/**
 * POST /api/goals `{ name, target (EGP), saved? (EGP, default 0, <= target), deadline (YYYY-MM-DD,
 * after today), monthlyContribution? (EGP, default 0) }` -> 201 `{ id, goal: GoalView }`.
 * Errors: 400 invalid body, 409 no profile.
 */
export async function handlePostGoals(req: Request, deps: GoalsDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid goal body");
  const today = deps.today();
  if (parsed.data.deadline <= today) return error(400, "deadline must be after today");

  try {
    const db = await deps.getDb();
    const goal = await createGoal(db, await currentUserId(db), today, parsed.data);
    return Response.json({ id: goal.id, goal }, { status: 201 });
  } catch (e) {
    return failure(e, "save");
  }
}

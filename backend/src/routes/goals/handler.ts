import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { MAX_NAME, egp, isRealDate, parseNewGoal } from "@/services/goal-input";
import { todayCairo } from "@/lib/today";
import { contributeToGoal, createGoal, deleteGoalById, GoalValidationError, listGoalViews, updateGoal } from "@/services/goals";
import { isChannelLedgerConflict } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";

export type GoalsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: GoalsDeps = { getDb: () => getDb(), today: () => todayCairo() };

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function failure(e: unknown, what: string): Response {
  console.error(`goals ${what} failed`, e instanceof Error ? e.name : typeof e);
  return error(500, `could not ${what} goals`);
}

/** GET /api/goals -> `{ goals: GoalView[] }` (money in piasters; `plan` null without a deadline). 409 no profile. */
export async function handleGetGoals(userId: number | null, deps: GoalsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    return Response.json({ goals: await listGoalViews(db, userId, deps.today()) });
  } catch (e) {
    return failure(e, "read");
  }
}

/**
 * POST /api/goals `{ name, target (EGP), saved? (EGP, default 0, <= target), deadline (YYYY-MM-DD,
 * after today), monthlyContribution? (EGP, default 0) }` -> 201 `{ id, goal: GoalView }`.
 * Errors: 400 invalid body, 409 no profile.
 */
export async function handlePostGoals(req: Request, userId: number | null, deps: GoalsDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const key = req.headers.get("idempotency-key");
  if (key !== null && !/^[A-Za-z0-9:_-]{1,160}$/.test(key)) return error(400, "invalid idempotency key");
  const today = deps.today();
  const parsed = parseNewGoal(json, today);
  if (parsed.error) return error(400, parsed.error);

  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    const goal = await createGoal(db, userId, today, parsed.data, key ?? undefined);
    return Response.json({ id: goal.id, goal }, { status: 201 });
  } catch (e) {
    if (e instanceof GoalValidationError) return error(400, e.message);
    return failure(e, "save");
  }
}

const patchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(MAX_NAME).optional(),
    target: egp.refine((p) => p > 0, "target must be positive").optional(),
    saved: egp.optional(),
    deadline: z.union([z.string().refine(isRealDate, "deadline must be a real YYYY-MM-DD date"), z.null()]).optional(),
    monthlyContribution: egp.optional(),
    savingsChannelId: z.number().int().positive().nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "at least one field required");

/**
 * PATCH /api/goals/:id `{ name?, target?, saved?, deadline?, monthlyContribution? }`
 * -> 200 `{ id, goal: GoalView }`.
 * Errors: 400 invalid body, 404 goal not found / not owned, 409 no profile.
 */
export async function handlePatchGoal(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: GoalsDeps = defaultDeps,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (userId === null) return error(409, "no profile");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid goal patch");
  const today = deps.today();
  try {
    const db = await deps.getDb();
    const goal = await updateGoal(db, userId, today, id, parsed.data);
    if (!goal) return error(404, "not found");
    return Response.json({ id: goal.id, goal });
  } catch (e) {
    if (e instanceof GoalValidationError) return error(400, e.message);
    return failure(e, "save");
  }
}

/**
 * DELETE /api/goals/:id -> 200 `{ id }`.
 * Errors: 404 goal not found / not owned, 409 no profile.
 */
export async function handleDeleteGoal(
  rawId: string,
  userId: number | null,
  deps: GoalsDeps = defaultDeps,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    const ok = await deleteGoalById(db, userId, id);
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "save");
  }
}

const contributeSchema = z.strictObject({
  amount: egp.refine((p) => p > 0, "amount must be positive"),
  batchId: z.string().min(1).max(100).optional(),
});

/**
 * POST /api/goals/:id/contribute `{ amount (EGP), batchId? }` -> `{ id, goal, claimed, transferred }`.
 * Claims money already in the goal's Savings channel, transfers only the shortfall from the income
 * source, then raises `saved`. Errors: 400 invalid body/over target, 404, 409 no profile or channel funds.
 */
export async function handleContributeGoal(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: GoalsDeps = defaultDeps,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (userId === null) return error(409, "no profile");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = contributeSchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid contribution");
  const today = deps.today();
  try {
    const db = await deps.getDb();
    const result = await contributeToGoal(db, userId, today, id, parsed.data.amount, parsed.data.batchId ?? `goal-contribution:${id}:${crypto.randomUUID()}`);
    const goal = (await listGoalViews(db, userId, today)).find((candidate) => candidate.id === id);
    if (!goal) return error(404, "not found");
    return Response.json({ id, goal, claimed: result.claimed, transferred: result.transferred, replayed: result.replayed });
  } catch (e) {
    if (e instanceof GoalValidationError) return error(400, e.message);
    if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
    return failure(e, "save");
  }
}

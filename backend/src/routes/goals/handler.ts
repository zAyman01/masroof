import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { toPiasters } from "@masroof/domain/money";
import { todayCairo } from "@/lib/today";
import { contributeToGoal, createGoal, deleteGoalById, GoalValidationError, listGoalViews, updateGoal } from "@/services/goals";
import { isChannelLedgerConflict } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";

export type GoalsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: GoalsDeps = { getDb: () => getDb(), today: () => todayCairo() };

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
    savingsChannelId: z.number().int().positive().nullable().optional(),
  })
  .refine((b) => b.saved <= b.target, { path: ["saved"], message: "saved cannot exceed target" });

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
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid goal body");
  const today = deps.today();
  if (parsed.data.deadline <= today) return error(400, "deadline must be after today");

  if (userId === null) return error(409, "no profile");
  try {
    const db = await deps.getDb();
    const goal = await createGoal(db, userId, today, parsed.data);
    return Response.json({ id: goal.id, goal }, { status: 201 });
  } catch (e) {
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

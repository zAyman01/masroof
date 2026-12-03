import type { Db } from "../db/client";
import { deleteGoal, listGoals, upsertGoal, type Goal } from "../db/repo";
import { goalPlan, type GoalPlan } from "@masroof/domain/formulas";
import type { Piasters } from "@masroof/domain/types";
import { buildSnapshot } from "./ledger";

/** A goal plan's cut suggestion with the category's key and names, for display. */
export type GoalCut = { categoryId: number; categoryKey: string; nameAr: string; nameEn: string; amount: Piasters };
export type GoalPlanView = Omit<GoalPlan, "cutFrom"> & { cutFrom: GoalCut[] };
/** A goal plus its SPEC §8 plan. `plan` is null when the goal has no deadline. */
export type GoalView = Goal & { plan: GoalPlanView | null };

export type NewGoal = { name: string; target: Piasters; saved: Piasters; deadline: string; monthlyContribution: Piasters };
export type UpdateGoal = Partial<{ name: string; target: Piasters; saved: Piasters; deadline: string | null; monthlyContribution: Piasters }>;

/** Every goal of the user, oldest first, each with `goalPlan` at `today` using its own saved amount. */
export async function listGoalViews(db: Db, userId: number, today: string): Promise<GoalView[]> {
  const goals = await listGoals(db, userId);
  if (goals.length === 0) return [];
  const s = await buildSnapshot(db, userId, today);
  return goals.map((g) => {
    if (g.deadline === null) return { ...g, plan: null };
    const p = goalPlan(s, g.target, g.saved, g.deadline);
    const cutFrom = p.cutFrom.map((c) => {
      const cat = s.categories[c.categoryId];
      return { categoryId: c.categoryId, categoryKey: cat?.key ?? "", nameAr: cat?.nameAr ?? "", nameEn: cat?.nameEn ?? "", amount: c.amount };
    });
    return { ...g, plan: { ...p, cutFrom } };
  });
}

/** Inserts a goal and returns it with its plan. */
export async function createGoal(db: Db, userId: number, today: string, input: NewGoal): Promise<GoalView> {
  const id = await upsertGoal(db, userId, input);
  const view = (await listGoalViews(db, userId, today)).find((g) => g.id === id);
  if (!view) throw new Error("created goal not found");
  return view;
}

export class GoalValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoalValidationError";
  }
}

/** Updates an existing goal owned by `userId` and returns its refreshed view, or null if not found. */
export async function updateGoal(db: Db, userId: number, today: string, id: number, patch: UpdateGoal): Promise<GoalView | null> {
  const existing = (await listGoals(db, userId)).find((g) => g.id === id);
  if (!existing) return null;
  const merged = {
    id,
    name: patch.name ?? existing.name,
    target: patch.target ?? existing.target,
    saved: patch.saved ?? existing.saved,
    deadline: patch.deadline !== undefined ? patch.deadline : existing.deadline,
    monthlyContribution: patch.monthlyContribution ?? existing.monthlyContribution,
  };
  if (merged.target <= 0) throw new GoalValidationError("target must be positive");
  if (merged.saved > merged.target) throw new GoalValidationError("saved cannot exceed target");
  if (merged.deadline !== null && merged.deadline !== existing.deadline && merged.deadline <= today) {
    throw new GoalValidationError("deadline must be after today");
  }
  await upsertGoal(db, userId, merged);
  const view = (await listGoalViews(db, userId, today)).find((g) => g.id === id);
  if (!view) throw new Error("updated goal not found");
  return view;
}

/** Deletes a goal owned by `userId`. Returns true if deleted, false if not found. */
export function deleteGoalById(db: Db, userId: number, id: number): Promise<boolean> {
  return deleteGoal(db, userId, id);
}

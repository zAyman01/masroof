import type { GoalPlan } from "@masroof/domain/formulas";
import type { Piasters } from "@masroof/domain/types";

export type Goal = {
  id: number;
  name: string;
  target: Piasters;
  saved: Piasters;
  deadline: string | null;
  monthlyContribution: Piasters;
  savingsChannelId: number | null;
  savingsConvertedAt: number | null;
};

/** A goal plan's cut suggestion with the category's key and names, for display. */
export type GoalCut = { categoryId: number; categoryKey: string; nameAr: string; nameEn: string; amount: Piasters };
export type GoalPlanView = Omit<GoalPlan, "cutFrom"> & { cutFrom: GoalCut[] };
/** A goal plus its SPEC §8 plan. `plan` is null when the goal has no deadline. */
export type GoalView = Goal & { plan: GoalPlanView | null };

export type NewGoal = {
  name: string;
  target: Piasters;
  saved: Piasters;
  deadline: string;
  monthlyContribution: Piasters;
  savingsChannelId?: number | null;
};

import type { Category } from "@masroof/domain/types";
import type { Db } from "../db/client";
import { getCategories } from "../db/categories";
import { getInstallmentPlan, listInstallmentCancellations, type InstallmentCancellation } from "../db/repo";
import { InstallmentNotFoundError, InstallmentValidationError } from "./installment-errors";

export async function requireInstallmentPlan(db: Db, userId: number, planId: number) {
  const plan = await getInstallmentPlan(db, userId, planId);
  if (!plan) throw new InstallmentNotFoundError();
  return plan;
}

/** An expense category of this profile: the named one, or the first active one. */
export async function expenseCategory(db: Db, userId: number, categoryId?: number): Promise<Category> {
  const categories = await getCategories(db, userId);
  if (categoryId === undefined) {
    const first = categories.find((candidate) => candidate.kind === "expense" && !candidate.archived);
    if (!first) throw new InstallmentValidationError("installments need an expense category");
    return first;
  }
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category || category.kind !== "expense") throw new InstallmentValidationError("installments need an expense category");
  if (category.archived) throw new InstallmentValidationError("category is archived");
  return category;
}

/** The cancellation the plan is in now, or null when the plan is tracked. */
export async function currentCancellation(db: Db, userId: number, planId: number): Promise<InstallmentCancellation | null> {
  const periods = await listInstallmentCancellations(db, userId, planId);
  return periods.find((period) => period.endedAt === null) ?? null;
}

export type PaymentDependencies = {
  requireInstallmentPlan: typeof requireInstallmentPlan;
  expenseCategory: typeof expenseCategory;
  currentCancellation: typeof currentCancellation;
};

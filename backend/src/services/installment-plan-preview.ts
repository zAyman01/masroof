import { createHash } from "node:crypto";
import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import { listInstallmentPayments, listInstallmentSettlementAllocations } from "../db/repo";
import { isRealDate } from "../lib/today";
import {
  expenseCategory, InstallmentConflictError, InstallmentNotFoundError,
  InstallmentValidationError, listDaftar, planSchedule, validateSchedule,
  type NewInstallmentPlanInput, type UpdateInstallmentPlanInput,
} from "./installments";

export type InstallmentPlanSnapshot = {
  name: string;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  monthlyAmount: number;
  anchorDay: number;
  nextDueDate: string;
  paymentCount: number;
  totalAmount: number;
  rows: { id?: number; dueDate: string; plannedAmount: number; paidAmount: number }[];
  provider: string | null;
  purchaseDate: string | null;
  cashPrice: number | null;
  financedAmount: number | null;
  downPaymentAmount: number | null;
  downPaymentDate: string | null;
  priorCount: number | null;
  priorAmount: number | null;
  priorLastPaidDate: string | null;
  notes: string | null;
};

export type InstallmentPlanPreview = {
  before: InstallmentPlanSnapshot | null;
  after: InstallmentPlanSnapshot;
};

function validateFacts(input: UpdateInstallmentPlanInput | NewInstallmentPlanInput) {
  if (input.name !== undefined && (!input.name.trim() || input.name.trim().length > 60)) {
    throw new InstallmentValidationError("name must contain 1 to 60 characters");
  }
  if (input.monthlyAmount !== undefined && (!Number.isSafeInteger(input.monthlyAmount) || input.monthlyAmount <= 0)) {
    throw new InstallmentValidationError("monthly amount must be positive");
  }
  if ((input.provider?.trim().length ?? 0) > 120 || (input.notes?.trim().length ?? 0) > 500) {
    throw new InstallmentValidationError("text is too long");
  }
  for (const value of [input.cashPrice, input.financedAmount, input.downPaymentAmount, input.priorAmount, input.priorCount]) {
    if (value != null && (!Number.isSafeInteger(value) || value < 0)) throw new InstallmentValidationError("amount must be zero or more");
  }
  for (const date of [input.purchaseDate, input.downPaymentDate, input.priorLastPaidDate]) {
    if (date != null && !isRealDate(date)) throw new InstallmentValidationError("date must be a real YYYY-MM-DD date");
  }
  if ("anchorDay" in input && input.anchorDay !== undefined && (!Number.isInteger(input.anchorDay) || input.anchorDay < 1 || input.anchorDay > 31)) {
    throw new InstallmentValidationError("anchor day must be a day of the month");
  }
}

function facts(input: UpdateInstallmentPlanInput | NewInstallmentPlanInput, previous?: InstallmentPlanSnapshot) {
  const value = <K extends keyof InstallmentPlanSnapshot>(key: K): InstallmentPlanSnapshot[K] | null =>
    key in input ? (input as unknown as Record<K, InstallmentPlanSnapshot[K]>)[key] ?? null : previous?.[key] ?? null;
  return {
    provider: value("provider")?.trim() || null,
    purchaseDate: value("purchaseDate"), cashPrice: value("cashPrice"),
    financedAmount: value("financedAmount"), downPaymentAmount: value("downPaymentAmount"),
    downPaymentDate: value("downPaymentDate"), priorCount: value("priorCount"),
    priorAmount: value("priorAmount"), priorLastPaidDate: value("priorLastPaidDate"),
    notes: value("notes")?.trim() || null,
  };
}

function totals(rows: InstallmentPlanSnapshot["rows"], fallback: string) {
  const ordered = [...rows].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return {
    rows: ordered, paymentCount: ordered.length,
    totalAmount: ordered.reduce((sum, row) => sum + row.plannedAmount, 0),
    nextDueDate: ordered.find((row) => row.paidAmount < row.plannedAmount)?.dueDate ?? fallback,
  };
}

export async function previewInstallmentPlanCreation(db: Db, userId: number, input: NewInstallmentPlanInput): Promise<InstallmentPlanPreview> {
  validateFacts(input);
  if (!isRealDate(input.nextDueDate)) throw new InstallmentValidationError("next due date must be a real date");
  const category = await expenseCategory(db, userId, input.categoryId);
  const rows = planSchedule(input).map((row) => ({ ...row, paidAmount: 0 }));
  validateSchedule(rows);
  return { before: null, after: {
    name: input.name.trim(), categoryId: category.id, categoryNameAr: category.nameAr, categoryNameEn: category.nameEn,
    monthlyAmount: input.monthlyAmount, anchorDay: Number(input.nextDueDate.slice(8, 10)), ...totals(rows, input.nextDueDate), ...facts(input),
  } };
}

export async function previewInstallmentPlanUpdate(
  db: Db, userId: number, planId: number, input: UpdateInstallmentPlanInput, today: string,
): Promise<InstallmentPlanPreview> {
  validateFacts(input);
  const plan = (await listDaftar(db, userId, today)).plans.find((item) => item.id === planId && !item.gameya);
  if (!plan) throw new InstallmentNotFoundError();
  if (plan.cancelled || plan.completed) throw new InstallmentValidationError("this plan cannot be edited");
  const categories = await getCategories(db, userId);
  const category = input.categoryId === undefined
    ? categories.find((item) => item.id === plan.categoryId)
    : await expenseCategory(db, userId, input.categoryId);
  if (!category) throw new InstallmentValidationError("installments need an expense category");
  const beforeCategory = categories.find((item) => item.id === plan.categoryId);
  if (!beforeCategory) throw new InstallmentValidationError("installments need an expense category");
  const rows = plan.rows.map(({ id, dueDate, plannedAmount, paidAmount }) => ({ id, dueDate, plannedAmount, paidAmount }));
  const before: InstallmentPlanSnapshot = {
    name: plan.name, categoryId: plan.categoryId, categoryNameAr: beforeCategory.nameAr, categoryNameEn: beforeCategory.nameEn,
    monthlyAmount: plan.monthlyAmount, anchorDay: plan.anchorDay, ...totals(rows, plan.nextDueDate), ...facts(plan as UpdateInstallmentPlanInput),
  };
  const preserved = rows.filter((row) => row.paidAmount > 0);
  const paidIds = new Set(preserved.map((row) => row.id));
  if (input.paidRowIds !== undefined && (new Set(input.paidRowIds).size !== paidIds.size || input.paidRowIds.some((id) => !paidIds.has(id)))) {
    throw new InstallmentConflictError();
  }
  let afterRows: InstallmentPlanSnapshot["rows"] = rows;
  if (input.schedule !== undefined) {
    validateSchedule(input.schedule);
    const editableIds = new Set(rows.filter((row) => row.paidAmount === 0).map((row) => row.id));
    const seen = new Set<number>();
    if (!editableIds.size) throw new InstallmentValidationError("paid payment terms cannot be changed");
    for (const row of input.schedule) {
      if (row.id === undefined) continue;
      if (!editableIds.has(row.id)) throw new InstallmentConflictError();
      if (seen.has(row.id)) throw new InstallmentValidationError("a payment can appear once");
      seen.add(row.id);
    }
    // Even a soft-deleted expense retains its link. The manual service cannot
    // remove a row with any stored payment or settlement allocation.
    const [payments, allocations] = await Promise.all([
      listInstallmentPayments(db, userId, planId),
      listInstallmentSettlementAllocations(db, userId),
    ]);
    const linked = new Set([...payments, ...allocations].map((item) => item.scheduleId));
    if ([...editableIds].some((id) => !seen.has(id) && linked.has(id))) {
      throw new InstallmentConflictError("a payment linked to this schedule cannot be removed");
    }
    afterRows = [...preserved, ...input.schedule.map((row) => ({ ...row, paidAmount: 0 }))];
  }
  return { before, after: {
    ...before, ...facts(input, before), name: input.name?.trim() ?? plan.name,
    categoryId: category.id, categoryNameAr: category.nameAr, categoryNameEn: category.nameEn,
    monthlyAmount: input.monthlyAmount ?? plan.monthlyAmount, anchorDay: input.anchorDay ?? plan.anchorDay, ...totals(afterRows, plan.nextDueDate),
  } };
}

export function installmentPlanToken(
  userId: number, planId: number, input: UpdateInstallmentPlanInput, preview: InstallmentPlanPreview,
): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
    }
    return value;
  };
  return createHash("sha256").update(JSON.stringify(canonical(["update_installment_plan", userId, planId, input, preview]))).digest("hex");
}

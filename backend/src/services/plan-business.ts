import { getCategories } from "@/db/categories";
import type { Db } from "@/db/client";
import { deleteFixedItem, deleteTarget, getUser, insertTarget, listFixedItems, updateUser, upsertFixedItem } from "@/db/repo";
import { userCycle } from "@/db/income-plan";
import { foldText } from "@masroof/domain/text";
import { applyFindingAction, type FindingActionInput } from "./coach";
import type { z } from "zod";
import type { fixedItemSchema, profilePatchSchema, targetBodySchema } from "./business-input";

export class BusinessError extends Error {
  constructor(public status: 400 | 404, message: string) {
    super(message);
    this.name = "BusinessError";
  }
}

export async function saveFixedItem(db: Db, userId: number, item: z.output<typeof fixedItemSchema>) {
  const category = (await getCategories(db, userId)).find((c) => c.key === item.categoryKey && c.kind === "expense");
  if (!category) throw new BusinessError(400, "fixed items need an expense category");
  const existing = await listFixedItems(db, userId);
  if (item.id !== undefined && !existing.some((x) => x.id === item.id)) throw new BusinessError(404, "not found");
  const match = item.id ?? existing.find((x) => x.categoryId === category.id && foldText(x.name) === foldText(item.name))?.id;
  const id = await upsertFixedItem(db, userId, {
    ...(match !== undefined ? { id: match } : {}),
    name: item.name, categoryId: category.id, expectedAmount: item.expected,
  });
  return { id, fixedItem: { id, name: item.name, categoryKey: category.key, expected: item.expected } };
}

export async function removeFixedItem(db: Db, userId: number, id: number) {
  if (!(await deleteFixedItem(db, userId, id))) throw new BusinessError(404, "not found");
  return { id };
}

async function requireUser(db: Db, userId: number) {
  return getUser(db, userId).catch((error: unknown) => {
    if (error instanceof Error && error.message === `User not found: ${userId}`) throw new BusinessError(404, "no profile");
    throw error;
  });
}

export async function patchProfile(db: Db, userId: number, patch: z.output<typeof profilePatchSchema>) {
  const user = await requireUser(db, userId);
  const next = { name: patch.name ?? user.name, language: patch.language ?? user.language,
    salary: patch.salary ?? user.salary, payDay: patch.payDay ?? user.payDay };
  await updateUser(db, userId, next);
  return next;
}

export async function createTarget(db: Db, userId: number, today: string, input: z.output<typeof targetBodySchema>) {
  const { kind, categoryKey, amount } = input;
  let categoryId: number | null = null;
  if (categoryKey !== undefined) {
    const category = (await getCategories(db, userId)).find((c) => c.key === categoryKey && c.kind === "expense");
    if (!category) throw new BusinessError(400, "unknown expense category");
    categoryId = category.id;
  }
  const fromCycle = userCycle(today, await requireUser(db, userId)).start;
  const findingKey = `assistant:${kind}:${categoryKey ?? "all"}:${today}`;
  const target = { findingKey, kind, categoryId, amount: kind === "bill_review" ? null : (amount ?? null), fromCycle, createdOn: today };
  const id = await insertTarget(db, userId, target);
  return { id, target: { id, ...target } };
}

export async function removeTarget(db: Db, userId: number, id: number) {
  if (!(await deleteTarget(db, userId, id))) throw new BusinessError(404, "not found");
  return { id };
}

export async function applyValidatedFinding(db: Db, userId: number, today: string, input: FindingActionInput) {
  if (input.action === "accept" && input.target?.categoryId != null) {
    const category = (await getCategories(db, userId)).find((c) => c.id === input.target?.categoryId && c.kind === "expense");
    if (!category) throw new BusinessError(400, "unknown expense category");
  }
  return applyFindingAction(db, userId, today, input);
}

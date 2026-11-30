import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import type { Cycle, Nature, Piasters, Txn } from "../domain/types";
import type { Db } from "./client";
import {
  categories,
  findingFeedback,
  findingState,
  fixedItems,
  goals,
  merchantMemory,
  targets,
  transactions,
  users,
} from "./schema";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NOTE = 200;

export type Language = "ar" | "en";
export type TxnSource = "voice" | "text" | "form" | "salary" | "seed";
export type TargetKind = "weekly_allowance" | "category_cap" | "goal_boost" | "bill_review";
export type FindingStatus = "accepted" | "dismissed" | "snoozed";

export type User = {
  id: number;
  name: string;
  language: Language;
  salary: Piasters;
  payDay: number;
};
export type NewUser = Omit<User, "id">;

export type NewTxn = {
  date: string;
  amount: Piasters;
  type: "income" | "expense";
  categoryId: number;
  merchantNorm: string;
  note: string;
  natureOverride?: Nature | null;
  source: TxnSource;
  evidencePath?: string | null;
};

export type FixedItem = { id: number; name: string; categoryId: number; expectedAmount: Piasters };
export type FixedItemInput = Omit<FixedItem, "id"> & { id?: number };

export type Goal = {
  id: number;
  name: string;
  target: Piasters;
  saved: Piasters;
  deadline: string | null;
  monthlyContribution: Piasters;
};
export type GoalInput = Omit<Goal, "id"> & { id?: number };

export type Target = {
  id: number;
  findingKey: string;
  kind: TargetKind;
  categoryId: number | null;
  amount: Piasters | null;
  fromCycle: string;
  /** Day the target was accepted (`YYYY-MM-DD`); null for older rows. */
  createdOn: string | null;
};
export type NewTarget = Omit<Target, "id" | "categoryId" | "amount" | "createdOn"> & {
  categoryId?: number | null;
  amount?: Piasters | null;
  createdOn?: string | null;
};

export type FindingStateRow = { findingKey: string; status: FindingStatus; untilCycle: string | null };
export type FindingStateInput = { findingKey: string; status: FindingStatus; untilCycle?: string | null };

// ---------------------------------------------------------------- users

export function createUser(db: Db, u: NewUser): number {
  return db
    .insert(users)
    .values({ name: u.name, language: u.language, salary: u.salary, payDay: u.payDay })
    .returning({ id: users.id })
    .get().id;
}

export function getUser(db: Db, userId: number): User {
  const row = db
    .select({
      id: users.id,
      name: users.name,
      language: users.language,
      salary: users.salary,
      payDay: users.payDay,
    })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (!row) throw new Error(`User not found: ${userId}`);
  return row;
}

/** Replaces the user's profile fields. Throws if the user does not exist. */
export function updateUser(db: Db, userId: number, u: NewUser): void {
  const { changes } = db
    .update(users)
    .set({ name: u.name, language: u.language, salary: u.salary, payDay: u.payDay })
    .where(eq(users.id, userId))
    .run();
  if (changes === 0) throw new Error(`User not found: ${userId}`);
}

// --------------------------------------------------------- transactions

/** True if this user owns the transaction, soft-deleted or not. Lets undo/restore tell 404 from a no-op. */
export function txnExists(db: Db, userId: number, id: number): boolean {
  return (
    db
      .select({ id: transactions.id })
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .get() !== undefined
  );
}

/**
 * Non-deleted transactions with `from <= date <= to` (inclusive, YYYY-MM-DD),
 * oldest first: ordered by date, then id. Newest-first is a presentation concern for the UI.
 * `nature` is `nature_override ?? category.nature`; `essential` comes from the category.
 */
export function listTxns(db: Db, userId: number, from: string, to: string): Txn[] {
  return db
    .select({
      id: transactions.id,
      date: transactions.date,
      amount: transactions.amount,
      type: transactions.type,
      categoryId: transactions.categoryId,
      merchantNorm: transactions.merchantNorm,
      note: transactions.note,
      nature: sql<Nature>`coalesce(${transactions.natureOverride}, ${categories.nature})`,
      essential: categories.essential,
      source: transactions.source,
    })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(
      and(
        eq(transactions.userId, userId),
        isNull(transactions.deletedAt),
        gte(transactions.date, from),
        lte(transactions.date, to),
      ),
    )
    .orderBy(asc(transactions.date), asc(transactions.id))
    .all();
}

/** A saved txn as the duplicate check needs it. `createdAtMs` has second precision. */
export type RecentTxnRow = { amount: Piasters; categoryKey: string; createdAtMs: number };

/** Non-deleted txns created at or after `sinceMs` (epoch ms), oldest first. */
export function listRecentTxns(db: Db, userId: number, sinceMs: number): RecentTxnRow[] {
  const sinceSec = Math.floor(sinceMs / 1000);
  return db
    .select({
      amount: transactions.amount,
      categoryKey: categories.key,
      createdAtMs: sql<number>`${transactions.createdAt} * 1000`,
    })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(
      and(eq(transactions.userId, userId), isNull(transactions.deletedAt), gte(transactions.createdAt, sinceSec)),
    )
    .orderBy(asc(transactions.createdAt), asc(transactions.id))
    .all();
}

function assertValid(t: NewTxn): void {
  if (!Number.isSafeInteger(t.amount) || t.amount <= 0) {
    throw new Error(`Invalid amount (positive integer piasters required): ${t.amount}`);
  }
  if (!DATE_RE.test(t.date)) throw new Error(`Invalid date: ${t.date}`);
  if (t.note.length > MAX_NOTE) throw new Error(`Note exceeds ${MAX_NOTE} characters`);
}

/**
 * Inserts one batch atomically and returns the new ids in input order.
 * Idempotent: if (userId, batchId) already has rows (even soft-deleted ones),
 * nothing is inserted and the existing ids are returned in their original order.
 * Throws, inserting nothing, if any row is invalid.
 */
export function insertTxns(db: Db, userId: number, batchId: string, rows: NewTxn[]): number[] {
  rows.forEach(assertValid);
  return db.transaction((tx) => {
    const existing = tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.batchId, batchId)))
      .orderBy(asc(transactions.batchIndex))
      .all();
    if (existing.length > 0) return existing.map((r) => r.id);
    return rows.map(
      (t, i) =>
        tx
          .insert(transactions)
          .values({
            userId,
            date: t.date,
            amount: t.amount,
            type: t.type,
            categoryId: t.categoryId,
            merchantNorm: t.merchantNorm,
            note: t.note,
            natureOverride: t.natureOverride ?? null,
            source: t.source,
            batchId,
            batchIndex: i,
            evidencePath: t.evidencePath ?? null,
          })
          .returning({ id: transactions.id })
          .get().id,
    );
  });
}

/** Soft delete (Undo). A no-op for another user's id or an already-deleted row. */
export function softDeleteTxn(db: Db, userId: number, id: number): void {
  db.update(transactions)
    .set({ deletedAt: sql`(unixepoch())` })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId), isNull(transactions.deletedAt)))
    .run();
}

export function restoreTxn(db: Db, userId: number, id: number): void {
  db.update(transactions)
    .set({ deletedAt: null })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .run();
}

/**
 * One salary income per user and cycle, dated cycle.start, using the user's current salary.
 * Idempotent through insertTxns with batchId `salary:<cycle.start>`; seed data must use the same
 * batch id. Does nothing when the salary is 0 (amounts must be positive).
 */
export function ensureSalary(db: Db, userId: number, cycle: Cycle): void {
  const user = getUser(db, userId);
  if (user.salary <= 0) return;
  const salary = db.select({ id: categories.id }).from(categories).where(eq(categories.key, "salary")).get();
  if (!salary) throw new Error("Salary category missing: call migrate() first");
  insertTxns(db, userId, `salary:${cycle.start}`, [
    {
      date: cycle.start,
      amount: user.salary,
      type: "income",
      categoryId: salary.id,
      merchantNorm: "salary",
      note: "",
      source: "salary",
    },
  ]);
}

// ---------------------------------------------------------- fixed items

export function listFixedItems(db: Db, userId: number): FixedItem[] {
  return db
    .select({
      id: fixedItems.id,
      name: fixedItems.name,
      categoryId: fixedItems.categoryId,
      expectedAmount: fixedItems.expectedAmount,
    })
    .from(fixedItems)
    .where(eq(fixedItems.userId, userId))
    .orderBy(asc(fixedItems.id))
    .all();
}

/** Inserts (no id) or updates (id) a fixed item; returns its id. Throws if the id is not this user's. */
export function upsertFixedItem(db: Db, userId: number, item: FixedItemInput): number {
  const values = { name: item.name, categoryId: item.categoryId, expectedAmount: item.expectedAmount };
  if (item.id === undefined) {
    return db.insert(fixedItems).values({ userId, ...values }).returning({ id: fixedItems.id }).get().id;
  }
  const { changes } = db
    .update(fixedItems)
    .set(values)
    .where(and(eq(fixedItems.id, item.id), eq(fixedItems.userId, userId)))
    .run();
  if (changes === 0) throw new Error(`Fixed item not found: ${item.id}`);
  return item.id;
}

// ---------------------------------------------------------------- goals

export function listGoals(db: Db, userId: number): Goal[] {
  return db
    .select({
      id: goals.id,
      name: goals.name,
      target: goals.target,
      saved: goals.saved,
      deadline: goals.deadline,
      monthlyContribution: goals.monthlyContribution,
    })
    .from(goals)
    .where(eq(goals.userId, userId))
    .orderBy(asc(goals.id))
    .all();
}

/** Inserts (no id) or updates (id) a goal; returns its id. Throws if the id is not this user's. */
export function upsertGoal(db: Db, userId: number, goal: GoalInput): number {
  const values = {
    name: goal.name,
    target: goal.target,
    saved: goal.saved,
    deadline: goal.deadline,
    monthlyContribution: goal.monthlyContribution,
  };
  if (goal.id === undefined) {
    return db.insert(goals).values({ userId, ...values }).returning({ id: goals.id }).get().id;
  }
  const { changes } = db
    .update(goals)
    .set(values)
    .where(and(eq(goals.id, goal.id), eq(goals.userId, userId)))
    .run();
  if (changes === 0) throw new Error(`Goal not found: ${goal.id}`);
  return goal.id;
}

// ------------------------------------------------------ merchant memory

/** The category id the user last assigned to this normalized merchant, or null. */
export function getMerchantMemory(db: Db, userId: number, merchantNorm: string): number | null {
  const row = db
    .select({ categoryId: merchantMemory.categoryId })
    .from(merchantMemory)
    .where(and(eq(merchantMemory.userId, userId), eq(merchantMemory.merchantNorm, merchantNorm)))
    .get();
  return row?.categoryId ?? null;
}

/** All of the user's merchant memory as merchantNorm -> category key (the shape the categorizer reads). */
export function listMerchantMemoryKeys(db: Db, userId: number): Record<string, string> {
  const rows = db
    .select({ merchantNorm: merchantMemory.merchantNorm, key: categories.key })
    .from(merchantMemory)
    .innerJoin(categories, eq(categories.id, merchantMemory.categoryId))
    .where(eq(merchantMemory.userId, userId))
    .all();
  const out: Record<string, string> = {};
  for (const r of rows) out[r.merchantNorm] = r.key;
  return out;
}

export function setMerchantMemory(db: Db, userId: number, merchantNorm: string, categoryId: number): void {
  db.insert(merchantMemory)
    .values({ userId, merchantNorm, categoryId })
    .onConflictDoUpdate({ target: [merchantMemory.userId, merchantMemory.merchantNorm], set: { categoryId } })
    .run();
}

// ------------------------------------------------- findings and feedback

export function getFindingStates(db: Db, userId: number): FindingStateRow[] {
  return db
    .select({
      findingKey: findingState.findingKey,
      status: findingState.status,
      untilCycle: findingState.untilCycle,
    })
    .from(findingState)
    .where(eq(findingState.userId, userId))
    .orderBy(asc(findingState.findingKey))
    .all();
}

/** Sets (replaces) the state for a finding key. */
export function setFindingState(db: Db, userId: number, s: FindingStateInput): void {
  const untilCycle = s.untilCycle ?? null;
  db.insert(findingState)
    .values({ userId, findingKey: s.findingKey, status: s.status, untilCycle })
    .onConflictDoUpdate({
      target: [findingState.userId, findingState.findingKey],
      set: { status: s.status, untilCycle },
    })
    .run();
}

/** Not-helpful counts keyed by finding type. Types never voted on are absent. */
export function getFeedback(db: Db, userId: number): Record<string, number> {
  const rows = db
    .select({ findingType: findingFeedback.findingType, count: findingFeedback.notHelpfulCount })
    .from(findingFeedback)
    .where(eq(findingFeedback.userId, userId))
    .all();
  return Object.fromEntries(rows.map((r) => [r.findingType, r.count]));
}

export function incrementFeedback(db: Db, userId: number, findingType: string): void {
  db.insert(findingFeedback)
    .values({ userId, findingType, notHelpfulCount: 1 })
    .onConflictDoUpdate({
      target: [findingFeedback.userId, findingFeedback.findingType],
      set: { notHelpfulCount: sql`${findingFeedback.notHelpfulCount} + 1` },
    })
    .run();
}

// -------------------------------------------------------------- targets

export function insertTarget(db: Db, userId: number, t: NewTarget): number {
  return db
    .insert(targets)
    .values({
      userId,
      findingKey: t.findingKey,
      kind: t.kind,
      categoryId: t.categoryId ?? null,
      amount: t.amount ?? null,
      fromCycle: t.fromCycle,
      createdOn: t.createdOn ?? null,
    })
    .returning({ id: targets.id })
    .get().id;
}

export function listTargets(db: Db, userId: number): Target[] {
  return db
    .select({
      id: targets.id,
      findingKey: targets.findingKey,
      kind: targets.kind,
      categoryId: targets.categoryId,
      amount: targets.amount,
      fromCycle: targets.fromCycle,
      createdOn: targets.createdOn,
    })
    .from(targets)
    .where(eq(targets.userId, userId))
    .orderBy(asc(targets.id))
    .all();
}

import { PrismaPg } from "@prisma/adapter-pg";
import {
  Prisma,
  PrismaClient,
  type CategoryKind,
  type FindingStatus,
  type Language,
  type Nature,
  type TargetKind,
  type TxnSource,
  type TxnType,
} from "../../generated/prisma/client";
import type { Category, Txn } from "@masroof/domain/types";
import { SEED_CATEGORIES } from "./categories";
import { PrismaTelegramStore } from "../telegram/prisma-store";
import type { TelegramStore } from "../telegram/store";
import type {
  Db,
  Evidence,
  FindingStateInput,
  FindingStateRow,
  FixedItem,
  FixedItemInput,
  Goal,
  GoalInput,
  NewEvidence,
  NewTarget,
  NewTxn,
  NewUser,
  RecentTxnRow,
  TableName,
  Target,
  TxnPatch,
  User,
} from "./types";

type Client = PrismaClient | Prisma.TransactionClient;
const nowSec = () => Math.floor(Date.now() / 1000);
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** PostgreSQL implementation of the repository seam, backed by generated Prisma Client. */
export class PrismaDb implements Db {
  readonly telegramStore: TelegramStore;

  constructor(
    private readonly client: Client,
    private readonly root: boolean = true,
  ) {
    this.telegramStore = new PrismaTelegramStore(client);
  }

  async transaction<T>(fn: (tx: Db) => Promise<T> | T): Promise<T> {
    if (!this.root) return fn(this);
    return this.client.$transaction(async (tx) => fn(new PrismaDb(tx, false)));
  }

  async seedCategories(): Promise<void> {
    await this.client.category.createMany({
      data: SEED_CATEGORIES.map((c) => ({
        key: c.key,
        nameAr: c.nameAr,
        nameEn: c.nameEn,
        kind: c.kind as CategoryKind,
        nature: c.nature as Nature,
        essential: c.essential,
      })),
      skipDuplicates: true,
    });
  }

  async listCategories(): Promise<Category[]> {
    const rows = await this.client.category.findMany({ orderBy: { id: "asc" } });
    return rows.map((c) => ({
      id: c.id,
      key: c.key,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      kind: c.kind,
      nature: c.nature,
      essential: c.essential,
    })) as Category[];
  }

  async categoryIdByKey(key: string): Promise<number | null> {
    const row = await this.client.category.findUnique({ where: { key }, select: { id: true } });
    return row?.id ?? null;
  }

  async createUser(u: NewUser): Promise<number> {
    const row = await this.client.user.create({
      data: { ...u, language: u.language as Language, createdAt: nowSec() },
      select: { id: true },
    });
    return row.id;
  }

  async userIdByAuthId(authId: string): Promise<number | null> {
    const row = await this.client.user.findUnique({ where: { authId }, select: { id: true } });
    return row?.id ?? null;
  }

  async createUserForAuth(authId: string, u: NewUser): Promise<number> {
    try {
      const row = await this.client.user.upsert({
        where: { authId },
        create: { ...u, language: u.language as Language, authId, createdAt: nowSec() },
        update: {},
        select: { id: true },
      });
      return row.id;
    } catch (e) {
      // A concurrent upsert won the insert race; return the row it created.
      if (!isUniqueViolation(e)) throw e;
      const row = await this.client.user.findUnique({ where: { authId }, select: { id: true } });
      if (!row) throw e;
      return row.id;
    }
  }

  async getUser(id: number): Promise<User | null> {
    const row = await this.client.user.findUnique({ where: { id } });
    return row
      ? {
          id: row.id,
          name: row.name,
          language: row.language,
          salary: row.salary,
          payDay: row.payDay,
        }
      : null;
  }

  async updateUser(id: number, u: NewUser): Promise<number> {
    const result = await this.client.user.updateMany({
      where: { id },
      data: { ...u, language: u.language as Language },
    });
    return result.count;
  }

  async close(): Promise<void> {
    if (this.root && "$disconnect" in this.client) await this.client.$disconnect();
  }

  async txnExists(userId: number, id: number): Promise<boolean> {
    const row = await this.client.transaction.findFirst({ where: { id, userId }, select: { id: true } });
    return row !== null;
  }

  async batchExists(userId: number, batchId: string): Promise<boolean> {
    const row = await this.client.transaction.findFirst({ where: { userId, batchId }, select: { id: true } });
    return row !== null;
  }

  async listTxns(userId: number, from: string, to: string): Promise<Txn[]> {
    const rows = await this.client.transaction.findMany({
      where: { userId, deletedAt: null, date: { gte: from, lte: to } },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: {
        id: true,
        date: true,
        amount: true,
        type: true,
        categoryId: true,
        merchantNorm: true,
        note: true,
        natureOverride: true,
        source: true,
        category: { select: { nature: true, essential: true } },
      },
    });
    return rows.map((t) => ({
      id: t.id,
      date: t.date,
      amount: t.amount,
      type: t.type,
      categoryId: t.categoryId,
      merchantNorm: t.merchantNorm,
      note: t.note,
      nature: (t.natureOverride ?? t.category.nature) as Nature,
      essential: t.category.essential,
      source: t.source,
    })) as Txn[];
  }

  async listRecentTxns(userId: number, sinceMs: number): Promise<RecentTxnRow[]> {
    const sinceSec = Math.floor(sinceMs / 1000);
    const rows = await this.client.transaction.findMany({
      where: { userId, deletedAt: null, createdAt: { gte: sinceSec } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        amount: true,
        createdAt: true,
        category: { select: { key: true } },
      },
    });
    return rows.map((t) => ({
      amount: t.amount,
      categoryKey: t.category.key,
      createdAtMs: t.createdAt * 1000,
    }));
  }

  async insertTxns(userId: number, batchId: string, rows: NewTxn[]): Promise<number[]> {
    return this.transaction(async (tx) => {
      const existing = await (tx as PrismaDb).batchIds(userId, batchId);
      if (existing.length > 0) return existing;
      const createdAt = nowSec();
      const ids: number[] = [];
      for (const [i, t] of rows.entries()) {
        const row = await (tx as PrismaDb).client.transaction.create({
          data: {
            userId,
            date: t.date,
            amount: t.amount,
            type: t.type as TxnType,
            categoryId: t.categoryId,
            merchantNorm: t.merchantNorm,
            note: t.note,
            natureOverride: (t.natureOverride ?? null) as Nature | null,
            source: t.source as TxnSource,
            batchId,
            batchIndex: i,
            createdAt,
          },
          select: { id: true },
        });
        ids.push(row.id);
      }
      return ids;
    });
  }

  /** Internal helper: ids of an existing batch in its original order. */
  async batchIds(userId: number, batchId: string): Promise<number[]> {
    const rows = await this.client.transaction.findMany({
      where: { userId, batchId },
      orderBy: { batchIndex: "asc" },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async softDeleteTxn(userId: number, id: number): Promise<void> {
    await this.client.transaction.updateMany({
      where: { id, userId, deletedAt: null },
      data: { deletedAt: nowSec() },
    });
  }

  async updateTxn(userId: number, id: number, patch: TxnPatch): Promise<boolean> {
    const data: Prisma.TransactionUpdateManyMutationInput & { categoryId?: number } = {};
    if (patch.date !== undefined) data.date = patch.date;
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.type !== undefined) data.type = patch.type as TxnType;
    if (patch.categoryId !== undefined) data.categoryId = patch.categoryId;
    if (patch.merchantNorm !== undefined) data.merchantNorm = patch.merchantNorm;
    if (patch.note !== undefined) data.note = patch.note;
    if (Object.keys(data).length === 0) return false;
    const result = await this.client.transaction.updateMany({
      where: { id, userId, deletedAt: null },
      data,
    });
    return result.count > 0;
  }

  async restoreTxn(userId: number, id: number): Promise<void> {
    await this.client.transaction.updateMany({ where: { id, userId }, data: { deletedAt: null } });
  }

  async insertEvidence(userId: number, rows: NewEvidence[]): Promise<Evidence[]> {
    const createdAt = nowSec();
    const out: Evidence[] = [];
    for (const r of rows) {
      const row = await this.client.transactionEvidence.create({
        data: { userId, storagePath: r.storagePath, mimeType: r.mimeType, sizeBytes: r.sizeBytes, createdAt },
        select: { id: true, userId: true, transactionId: true, storagePath: true, mimeType: true, sizeBytes: true, createdAt: true },
      });
      out.push(row);
    }
    return out;
  }

  async deletePendingEvidence(userId: number, ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    await this.client.transactionEvidence.deleteMany({ where: { userId, transactionId: null, id: { in: ids } } });
  }

  async getEvidence(userId: number, ids: number[]): Promise<Evidence[]> {
    if (ids.length === 0) return [];
    return this.client.transactionEvidence.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, userId: true, transactionId: true, storagePath: true, mimeType: true, sizeBytes: true, createdAt: true },
    });
  }

  async listEvidenceForTxns(userId: number, txnIds: number[]): Promise<Evidence[]> {
    if (txnIds.length === 0) return [];
    return this.client.transactionEvidence.findMany({
      where: { userId, transactionId: { in: txnIds } },
      orderBy: { id: "asc" },
      select: { id: true, userId: true, transactionId: true, storagePath: true, mimeType: true, sizeBytes: true, createdAt: true },
    });
  }

  async attachEvidence(userId: number, txnIds: number[], evidenceIds: number[]): Promise<void> {
    if (txnIds.length === 0 || evidenceIds.length === 0) return;
    await this.transaction(async (tx) => {
      const client = (tx as PrismaDb).client;
      const pending = await client.transactionEvidence.findMany({
        where: { userId, transactionId: null, id: { in: evidenceIds } },
        select: { id: true, storagePath: true, mimeType: true, sizeBytes: true },
      });
      if (pending.length === 0) return;
      const owned = await client.transaction.findMany({
        where: { userId, id: { in: txnIds } },
        select: { id: true },
      });
      const createdAt = nowSec();
      const rows = pending.flatMap((p) =>
        owned.map((t) => ({
          userId,
          transactionId: t.id,
          storagePath: p.storagePath,
          mimeType: p.mimeType,
          sizeBytes: p.sizeBytes,
          createdAt,
        })),
      );
      if (rows.length > 0) await client.transactionEvidence.createMany({ data: rows, skipDuplicates: true });
      await client.transactionEvidence.deleteMany({ where: { id: { in: pending.map((p) => p.id) } } });
    });
  }

  async bumpCounter(key: string, expiresAt: number): Promise<number> {
    const exp = Math.trunc(expiresAt);
    const rows = await this.client.$queryRaw<{ count: number }[]>`
      INSERT INTO "usage_counters" ("key", "count", "expires_at")
      VALUES (${key}, 1, ${exp}::integer)
      ON CONFLICT ("key") DO UPDATE SET
        "count" = "usage_counters"."count" + 1,
        "expires_at" = GREATEST("usage_counters"."expires_at", ${exp}::integer)
      RETURNING "count"
    `;
    return Number(rows[0]?.count ?? 0);
  }

  async listFixedItems(userId: number): Promise<FixedItem[]> {
    const rows = await this.client.fixedItem.findMany({ where: { userId }, orderBy: { id: "asc" } });
    return rows.map((f) => ({ id: f.id, name: f.name, categoryId: f.categoryId, expectedAmount: f.expectedAmount }));
  }

  async upsertFixedItem(userId: number, item: FixedItemInput): Promise<number> {
    if (item.id === undefined) {
      const row = await this.client.fixedItem.create({
        data: { userId, name: item.name, categoryId: item.categoryId, expectedAmount: item.expectedAmount },
        select: { id: true },
      });
      return row.id;
    }
    const result = await this.client.fixedItem.updateMany({
      where: { id: item.id, userId },
      data: { name: item.name, categoryId: item.categoryId, expectedAmount: item.expectedAmount },
    });
    if (result.count === 0) throw new Error(`Fixed item not found: ${item.id}`);
    return item.id;
  }

  async deleteFixedItem(userId: number, id: number): Promise<boolean> {
    const result = await this.client.fixedItem.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  async listGoals(userId: number): Promise<Goal[]> {
    const rows = await this.client.goal.findMany({ where: { userId }, orderBy: { id: "asc" } });
    return rows.map((g) => ({
      id: g.id,
      name: g.name,
      target: g.target,
      saved: g.saved,
      deadline: g.deadline,
      monthlyContribution: g.monthlyContribution,
    }));
  }

  async upsertGoal(userId: number, goal: GoalInput): Promise<number> {
    const data = {
      name: goal.name,
      target: goal.target,
      saved: goal.saved,
      deadline: goal.deadline,
      monthlyContribution: goal.monthlyContribution,
    };
    if (goal.id === undefined) {
      const row = await this.client.goal.create({ data: { userId, ...data }, select: { id: true } });
      return row.id;
    }
    const result = await this.client.goal.updateMany({ where: { id: goal.id, userId }, data });
    if (result.count === 0) throw new Error(`Goal not found: ${goal.id}`);
    return goal.id;
  }

  async deleteGoal(userId: number, id: number): Promise<boolean> {
    const result = await this.client.goal.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  async getMerchantMemory(userId: number, merchantNorm: string): Promise<number | null> {
    const row = await this.client.merchantMemory.findUnique({
      where: { merchant_memory_pk: { userId, merchantNorm } },
      select: { categoryId: true },
    });
    return row?.categoryId ?? null;
  }

  async listMerchantMemoryKeys(userId: number): Promise<Record<string, string>> {
    const rows = await this.client.merchantMemory.findMany({
      where: { userId },
      select: { merchantNorm: true, category: { select: { key: true } } },
    });
    return Object.fromEntries(rows.map((r) => [r.merchantNorm, r.category.key]));
  }

  async setMerchantMemory(userId: number, merchantNorm: string, categoryId: number): Promise<void> {
    await this.client.merchantMemory.upsert({
      where: { merchant_memory_pk: { userId, merchantNorm } },
      create: { userId, merchantNorm, categoryId },
      update: { categoryId },
    });
  }

  async getFindingStates(userId: number): Promise<FindingStateRow[]> {
    const rows = await this.client.findingState.findMany({
      where: { userId },
      orderBy: { findingKey: "asc" },
      select: { findingKey: true, status: true, untilCycle: true },
    });
    return rows;
  }

  async setFindingState(userId: number, s: FindingStateInput): Promise<void> {
    const untilCycle = s.untilCycle ?? null;
    await this.client.findingState.upsert({
      where: { finding_state_pk: { userId, findingKey: s.findingKey } },
      create: { userId, findingKey: s.findingKey, status: s.status as FindingStatus, untilCycle },
      update: { status: s.status as FindingStatus, untilCycle },
    });
  }

  async getFeedback(userId: number): Promise<Record<string, number>> {
    const rows = await this.client.findingFeedback.findMany({
      where: { userId },
      select: { findingType: true, notHelpfulCount: true },
    });
    return Object.fromEntries(rows.map((r) => [r.findingType, r.notHelpfulCount]));
  }

  async incrementFeedback(userId: number, findingType: string): Promise<void> {
    await this.client.findingFeedback.upsert({
      where: { finding_feedback_pk: { userId, findingType } },
      create: { userId, findingType, notHelpfulCount: 1 },
      update: { notHelpfulCount: { increment: 1 } },
    });
  }

  async insertTarget(userId: number, t: NewTarget): Promise<number> {
    const row = await this.client.target.create({
      data: {
        userId,
        findingKey: t.findingKey,
        kind: t.kind as TargetKind,
        categoryId: t.categoryId ?? null,
        amount: t.amount ?? null,
        fromCycle: t.fromCycle,
        createdOn: t.createdOn ?? null,
      },
      select: { id: true },
    });
    return row.id;
  }

  async listTargets(userId: number): Promise<Target[]> {
    const rows = await this.client.target.findMany({ where: { userId }, orderBy: { id: "asc" } });
    return rows.map((t) => ({
      id: t.id,
      findingKey: t.findingKey,
      kind: t.kind,
      categoryId: t.categoryId,
      amount: t.amount,
      fromCycle: t.fromCycle,
      createdOn: t.createdOn,
    })) as Target[];
  }

  async deleteTarget(userId: number, id: number): Promise<boolean> {
    const result = await this.client.target.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  async countRows(table: TableName): Promise<number> {
    switch (table) {
      case "users":
        return this.client.user.count();
      case "categories":
        return this.client.category.count();
      case "fixedItems":
        return this.client.fixedItem.count();
      case "transactions":
        return this.client.transaction.count();
      case "transactionEvidence":
        return this.client.transactionEvidence.count();
      case "usageCounters":
        return this.client.usageCounter.count();
      case "merchantMemory":
        return this.client.merchantMemory.count();
      case "goals":
        return this.client.goal.count();
      case "targets":
        return this.client.target.count();
      case "findingState":
        return this.client.findingState.count();
      case "findingFeedback":
        return this.client.findingFeedback.count();
    }
  }
}

/** Builds the process-wide PostgreSQL Db. The adapter uses the pooled DATABASE_URL. */
export function createPrismaDb(connectionString?: string): PrismaDb {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required to connect the backend to PostgreSQL");
  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaDb(new PrismaClient({ adapter }));
}

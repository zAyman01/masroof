import { PrismaPg } from "@prisma/adapter-pg";
import { incomePlanSchema } from "./income-plan";
import {
  Prisma,
  PrismaClient,
  type CategoryKind,
  type FindingStatus,
  type Language,
  type Nature,
  type RecurringSplitMode,
  type TargetKind,
  type TxnSource,
  type TxnType,
} from "../../generated/prisma/client";
import type { Piasters, Txn } from "@masroof/domain/types";
import { SEED_CATEGORIES } from "./categories";
import { PrismaTelegramStore } from "../telegram/prisma-store";
import type { TelegramStore } from "../telegram/store";
import { PrismaPersonalMemoryStore } from "../personal-memory/prisma-store";
import type {
  Db,
  AuthAccountRow,
  AuthSessionRow,
  AuthTokenPurpose as AuthTokenPurposeRow,
  AuthTokenRow,
  NewAuthAccount,
  NewAuthToken,
  Evidence,
  ChannelTransfer,
  ChannelTransferPatch,
  ChannelAllocationRow,
  ChannelOpeningEntry,
  NewChannelOpeningEntry,
  FindingStateInput,
  FindingStateRow,
  FixedItem,
  FixedItemInput,
  FixedItemRetirement,
  InstallmentFrequency,
  InstallmentCancellation,
  InstallmentPlan,
  InstallmentPaymentRow,
  InstallmentPlanPatch,
  InstallmentSettlement,
  InstallmentSettlementAllocation,
  NewInstallmentPayment,
  NewInstallmentPlan,
  NewInstallmentCancellation,
  NewInstallmentSettlement,
  NewInstallmentSettlementAllocation,
  NewFixedItemRetirement,
  NewScheduledInstallment,
  Gameya,
  GameyaPayout,
  NewBorrowedMoneyReceipt,
  BorrowedMoneyReceipt,
  BorrowedMoneyReceiptPatch,
  NewPersonalDebt,
  NewPersonalDebtRepayment,
  NewPersonalDebtSchedule,
  NewPersonalDebtScheduleRow,
  PersonalDebt,
  PersonalDebtPatch,
  PersonalDebtRepaymentRow,
  PersonalDebtSchedule,
  PersonalDebtScheduleRow,
  ScheduledInstallment,
  ScheduledInstallmentRow,
  Goal,
  GoalInput,
  LedgerTotals,
  NewChannelTransfer,
  NewEvidence,
  NewTarget,
  NewTxn,
  NewUser,
  RecentTxnRow,
  RecurringChannelSplit,
  SpendingChannel,
  TableName,
  Target,
  TxnCursor,
  TxnPage,
  UpdateUser,
  TxnPatch,
  User,
  CategoryPatch,
  CategoryRow,
  NewCategory,
} from "./types";

type Client = PrismaClient | Prisma.TransactionClient;
const nowSec = () => Math.floor(Date.now() / 1000);
const CHANNEL_LEDGER_LOCK_NAMESPACE = 724_501;
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * The tables the cancellation and payoff work added by hand.
 *
 * They are named here because the paths that read or write them ask the catalog first: a query
 * against a table that is not there aborts the whole PostgreSQL transaction.
 */
const CANCELLATION_TABLE = "installment_cancellations";
const SETTLEMENT_TABLE = "installment_settlements";
const ALLOCATION_TABLE = "installment_settlement_allocations";
/** The table the Fixed Costs moved into installment plans are recorded in. */
const RETIREMENT_TABLE = "fixed_item_retirements";
/** The tables the flexible personal debts added by hand. */
const DEBT_TABLE = "personal_debts";
const DEBT_REPAYMENT_TABLE = "personal_debt_repayments";
/** The tables the scheduled personal debts added by hand. */
const DEBT_SCHEDULE_TABLE = "personal_debt_schedules";
const DEBT_SCHEDULE_ROW_TABLE = "personal_debt_schedule_rows";
/** The table the Borrowed-Money Receipts added by hand. */
const BORROWED_RECEIPT_TABLE = "borrowed_money_receipts";

/** PostgreSQL implementation of the repository seam, backed by generated Prisma Client. */
type TxnRow = {
  id: number;
  date: string;
  amount: number;
  type: string;
  categoryId: number;
  spendingChannelId: number | null;
  merchantNorm: string;
  note: string;
  natureOverride: Nature | null;
  source: string;
  category: { nature: Nature; essential: boolean };
};

const TXN_SELECT = {
  id: true,
  date: true,
  amount: true,
  type: true,
  categoryId: true,
  spendingChannelId: true,
  merchantNorm: true,
  note: true,
  natureOverride: true,
  source: true,
  category: { select: { nature: true, essential: true } },
} as const;

/**
 * The columns of a link, without the origin.
 *
 * The origin column is added by hand (ADR 0015), so the ordinary reads name the columns they
 * need: a query that leaves the origin out still runs on a database where the column is not there
 * yet. The origin-aware read names it too, and only runs after the column has been checked.
 */
const INSTALLMENT_PAYMENT_SELECT = {
  id: true,
  scheduleId: true,
  transactionId: true,
  amount: true,
  createdAt: true,
  transaction: { select: { date: true, deletedAt: true } },
} as const;

const INSTALLMENT_PAYMENT_SELECT_WITH_ORIGIN = {
  ...INSTALLMENT_PAYMENT_SELECT,
  origin: true,
} as const;

/**
 * The columns of a debt repayment, without the origin.
 *
 * The origin column is added by hand (ADR 0015), so the ordinary reads name the columns they
 * need: a query that leaves the origin out still runs on a database where the column is not there
 * yet.
 */
const DEBT_REPAYMENT_SELECT = {
  id: true,
  debtId: true,
  transactionId: true,
  amount: true,
  createdAt: true,
  transaction: { select: { date: true, deletedAt: true } },
} as const;

const DEBT_REPAYMENT_SELECT_WITH_ORIGIN = {
  ...DEBT_REPAYMENT_SELECT,
  origin: true,
} as const;

function toPersonalDebt(row: {
  id: number;
  name: string;
  originalAmount: number;
  notes: string | null;
  repayByDate?: string | null;
  createdAt: number;
}): PersonalDebt {
  return {
    id: row.id,
    name: row.name,
    originalAmount: row.originalAmount,
    notes: row.notes,
    repayByDate: row.repayByDate ?? null,
    createdAt: row.createdAt,
  };
}

function toPersonalDebtRepayment(row: {
  id: number;
  debtId: number;
  transactionId: number;
  amount: number;
  createdAt: number;
  origin?: string;
  transaction: { date: string; deletedAt: number | null };
}): PersonalDebtRepaymentRow {
  return {
    id: row.id,
    debtId: row.debtId,
    transactionId: row.transactionId,
    amount: row.amount,
    date: row.transaction.date,
    txnDeletedAt: row.transaction.deletedAt,
    createdAt: row.createdAt,
    // Only the origin-aware read fills it in; the ordinary reads leave it out.
    ...(row.origin === undefined ? {} : { origin: row.origin === "link" ? ("link" as const) : ("payment" as const) }),
  };
}

function toPersonalDebtSchedule(row: {
  id: number;
  debtId: number;
  activatedOn: string;
  baselineLinkId: number;
  createdAt: number;
}): PersonalDebtSchedule {
  return {
    id: row.id,
    debtId: row.debtId,
    activatedOn: row.activatedOn,
    baselineLinkId: row.baselineLinkId,
    createdAt: row.createdAt,
  };
}

function toPersonalDebtScheduleRow(row: {
  id: number;
  scheduleId: number;
  sequence: number;
  dueDate: string;
  plannedAmount: number;
  waivedOn: string | null;
  waivedAtLinkId: number | null;
  createdAt: number;
}): PersonalDebtScheduleRow {
  return {
    id: row.id,
    scheduleId: row.scheduleId,
    sequence: row.sequence,
    dueDate: row.dueDate,
    plannedAmount: row.plannedAmount,
    waivedOn: row.waivedOn,
    waivedAtLinkId: row.waivedAtLinkId,
    createdAt: row.createdAt,
  };
}

function toBorrowedMoneyReceipt(row: {
  transactionId?: number | null;
  convertedAt?: number | null;
  id: number;
  debtId: number;
  amount: number;
  date: string;
  channelId: number | null;
  note: string | null;
  requestId: string;
  deletedAt: number | null;
  createdAt: number;
}): BorrowedMoneyReceipt {
  return {
    transactionId: row.transactionId ?? null,
    convertedAt: row.convertedAt ?? null,
    id: row.id,
    debtId: row.debtId,
    amount: row.amount,
    date: row.date,
    channelId: row.channelId,
    note: row.note,
    requestId: row.requestId,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
  };
}

function toTxn(t: TxnRow): Txn {
  return {
    id: t.id,
    date: t.date,
    amount: t.amount,
    type: t.type,
    categoryId: t.categoryId,
    spendingChannelId: t.spendingChannelId,
    merchantNorm: t.merchantNorm,
    note: t.note,
    nature: (t.natureOverride ?? t.category.nature) as Nature,
    essential: t.category.essential,
    source: t.source,
  } as Txn;
}

export class PrismaDb implements Db {
  readonly telegramStore: TelegramStore;
  readonly personalMemoryStore: PrismaPersonalMemoryStore;
  /**
   * The optional relations that are there.
   *
   * A table that is there never goes away, so it is remembered. One that is missing is asked
   * about again every time: the migration may still land.
   */
  private readonly presentRelations: Set<string>;

  constructor(
    private readonly client: Client,
    private readonly root: boolean = true,
    presentRelations: Set<string> = new Set(),
  ) {
    this.telegramStore = new PrismaTelegramStore(client);
    this.personalMemoryStore = new PrismaPersonalMemoryStore(client);
    this.presentRelations = presentRelations;
  }

  async transaction<T>(fn: (tx: Db) => Promise<T> | T): Promise<T> {
    if (!this.root) return fn(this);
    return this.client.$transaction(async (tx) => fn(new PrismaDb(tx, false, this.presentRelations)));
  }

  async getAssistantConfirmation(userId: number, key: string): Promise<string | null> {
    const rows = await this.client.$queryRaw<{ digest: string }[]>`SELECT "digest" FROM "assistant_confirmations" WHERE "user_id" = ${userId} AND "key" = ${key}`;
    return rows[0]?.digest ?? null;
  }

  async insertAssistantConfirmation(userId: number, key: string, digest: string): Promise<void> {
    await this.client.$executeRaw`INSERT INTO "assistant_confirmations" ("user_id", "key", "digest") VALUES (${userId}, ${key}, ${digest})`;
  }

  async lockUserForChannelMutation(userId: number): Promise<void> {
    await this.client.$executeRaw`SELECT pg_advisory_xact_lock(${CHANNEL_LEDGER_LOCK_NAMESPACE}, ${userId})`;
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

  async listCategories(userId?: number | null): Promise<CategoryRow[]> {
    const where = userId === null || userId === undefined ? { userId: null } : { OR: [{ userId: null }, { userId }] };
    const rows = await this.client.category.findMany({ where, orderBy: { id: "asc" } });
    return rows.map((c) => ({
      id: c.id,
      key: c.key,
      userId: c.userId,
      archived: c.archived,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      kind: c.kind,
      nature: c.nature,
      essential: c.essential,
    })) as CategoryRow[];
  }

  async categoryIdByKey(key: string): Promise<number | null> {
    const row = await this.client.category.findUnique({ where: { key }, select: { id: true } });
    return row?.id ?? null;
  }

  async getCategory(id: number): Promise<CategoryRow | null> {
    const c = await this.client.category.findUnique({ where: { id } });
    if (!c) return null;
    return {
      id: c.id,
      key: c.key,
      userId: c.userId,
      archived: c.archived,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      kind: c.kind,
      nature: c.nature,
      essential: c.essential,
    } as CategoryRow;
  }

  async createCategory(category: NewCategory): Promise<CategoryRow> {
    const c = await this.client.category.create({
      data: {
        userId: category.userId,
        key: category.key,
        nameAr: category.nameAr,
        nameEn: category.nameEn,
        kind: category.kind as CategoryKind,
        nature: category.nature as Nature,
        essential: false,
      },
    });
    return {
      id: c.id,
      key: c.key,
      userId: c.userId,
      archived: c.archived,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      kind: c.kind,
      nature: c.nature,
      essential: c.essential,
    } as CategoryRow;
  }

  async updateCategory(userId: number, id: number, patch: CategoryPatch): Promise<CategoryRow | null> {
    const { count } = await this.client.category.updateMany({
      where: { id, userId },
      data: {
        ...(patch.nameAr !== undefined ? { nameAr: patch.nameAr } : {}),
        ...(patch.nameEn !== undefined ? { nameEn: patch.nameEn } : {}),
        ...(patch.nature !== undefined ? { nature: patch.nature as Nature } : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      },
    });
    return count === 0 ? null : this.getCategory(id);
  }

  async pinCategoryNature(userId: number, categoryId: number, nature: Nature): Promise<number> {
    const { count } = await this.client.transaction.updateMany({
      where: { userId, categoryId, natureOverride: null },
      data: { natureOverride: nature },
    });
    return count;
  }

  async createUser(u: NewUser): Promise<number> {
    const row = await this.client.user.create({
      data: { ...u, incomeReceivingChannelId: u.incomeReceivingChannelId ?? null, language: u.language as Language, createdAt: nowSec() },
      select: { id: true },
    });
    return row.id;
  }

  async userIdByAuthAccountId(authAccountId: string): Promise<number | null> {
    const row = await this.client.user.findUnique({ where: { authAccountId }, select: { id: true } });
    return row?.id ?? null;
  }

  async createUserForAuthAccount(authAccountId: string, u: NewUser): Promise<number> {
    try {
      const row = await this.client.user.upsert({
        where: { authAccountId },
        create: {
          ...u,
          incomeReceivingChannelId: u.incomeReceivingChannelId ?? null,
          language: u.language as Language,
          authAccountId,
          createdAt: nowSec(),
        },
        update: {},
        select: { id: true },
      });
      return row.id;
    } catch (e) {
      // A concurrent upsert won the insert race; return the row it created.
      if (!isUniqueViolation(e)) throw e;
      const row = await this.client.user.findUnique({ where: { authAccountId }, select: { id: true } });
      if (!row) throw e;
      return row.id;
    }
  }

  async getUser(id: number): Promise<User | null> {
    const hasIncomePlan = await this.optionalRelationExists("users", "income_plan");
    const row = await this.client.user.findUnique({ where: { id }, omit: { incomePlan: !hasIncomePlan } });
    return row
      ? {
          id: row.id,
          name: row.name,
          language: row.language,
          salary: row.salary,
          ...(row.incomePlan != null && { incomePlan: incomePlanSchema.parse(row.incomePlan) }),
          payDay: row.payDay,
          incomeReceivingChannelId: row.incomeReceivingChannelId,
          lastSpendingChannelId: row.lastSpendingChannelId,
          legacyGoalsConvertedAt: row.legacyGoalsConvertedAt,
        }
      : null;
  }

  async updateUser(id: number, u: UpdateUser): Promise<number> {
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
        spendingChannelId: true,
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
      spendingChannelId: t.spendingChannelId,
      merchantNorm: t.merchantNorm,
      note: t.note,
      nature: (t.natureOverride ?? t.category.nature) as Nature,
      essential: t.category.essential,
      source: t.source,
    })) as Txn[];
  }

  /**
   * The user's own transactions by id, in one read: the plan's linked payments need their
   * expenses, and a read per payment would be a read per row.
   */
  async listTxnsByIds(userId: number, ids: number[]): Promise<Txn[]> {
    if (ids.length === 0) return [];
    const rows = await this.client.transaction.findMany({
      where: { userId, id: { in: ids } },
      select: TXN_SELECT,
    });
    return rows.map((t) => toTxn(t as unknown as TxnRow));
  }

  /**
   * One page of the ledger, newest first.
   *
   * The cursor resumes after a row, so the next page is the rows older than it. The page is read
   * with one extra row to find out whether another page exists, which keeps the "is there more"
   * answer exact without a second count query.
   */
  async listTxnsPage(
    userId: number,
    from: string,
    to: string,
    page: { limit: number; cursor?: TxnCursor | null; categoryId?: number },
  ): Promise<TxnPage> {
    const cursor = page.cursor ?? null;
    const rows = await this.client.transaction.findMany({
      where: {
        userId,
        deletedAt: null,
        date: { gte: from, lte: to },
        ...(page.categoryId !== undefined ? { categoryId: page.categoryId } : {}),
        ...(cursor
          ? { OR: [{ date: { lt: cursor.date } }, { date: cursor.date, id: { lt: cursor.id } }] }
          : {}),
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: page.limit + 1,
      select: TXN_SELECT,
    });
    const hasMore = rows.length > page.limit;
    const visible = hasMore ? rows.slice(0, page.limit) : rows;
    const last = visible[visible.length - 1];
    return {
      rows: visible.map((t) => toTxn(t as unknown as TxnRow)),
      nextCursor: hasMore && last ? { date: last.date, id: last.id } : null,
    };
  }

  /** Totals over a window of the ledger, computed in the database rather than in JavaScript. */
  async ledgerTotals(userId: number, from: string, to: string, categoryId?: number): Promise<LedgerTotals> {
    const categoryFilter = categoryId !== undefined ? Prisma.sql`AND "category_id" = ${categoryId}` : Prisma.empty;
    const rows = await this.client.$queryRaw<
      Array<{ year: string; month: string; count: number; spent: string; income: string }>
    >`
      SELECT
        substr("date", 1, 4) AS "year",
        substr("date", 6, 2) AS "month",
        count(*)::int AS "count",
        coalesce(sum("amount") FILTER (WHERE "type" = 'expense'), 0)::bigint AS "spent",
        coalesce(sum("amount") FILTER (WHERE "type" = 'income'), 0)::bigint AS "income"
      FROM "transactions"
      WHERE "user_id" = ${userId}
        AND "deleted_at" IS NULL
        AND "date" >= ${from}
        AND "date" <= ${to}
        ${categoryFilter}
      GROUP BY 1, 2
      ORDER BY 1 DESC, 2 DESC
    `;

    const years = new Map<string, { count: number; spent: number; income: number }>();
    const months = new Map<string, { count: number; spent: number; income: number }>();
    for (const row of rows) {
      const count = Number(row.count);
      const spent = Number(row.spent);
      const income = Number(row.income);
      const year = years.get(row.year) ?? { count: 0, spent: 0, income: 0 };
      year.count += count;
      year.spent += spent;
      year.income += income;
      years.set(row.year, year);
      const month = months.get(row.month) ?? { count: 0, spent: 0, income: 0 };
      month.count += count;
      month.spent += spent;
      month.income += income;
      months.set(row.month, month);
    }

    const yearList = [...years.entries()]
      .map(([year, v]) => ({ year, ...v }))
      .sort((a, b) => b.year.localeCompare(a.year));
    const monthList = [...months.entries()]
      .map(([month, v]) => ({ month, ...v }))
      .sort((a, b) => b.month.localeCompare(a.month));
    const count = yearList.reduce((total, y) => total + y.count, 0);
    const spent = yearList.reduce((total, y) => total + y.spent, 0);
    const income = yearList.reduce((total, y) => total + y.income, 0);
    return { count, spent, income, net: income - spent, years: yearList, months: monthList };
  }

  /** One record by id, scoped to the user. */
  async getTxn(userId: number, id: number): Promise<Txn | null> {
    const row = await this.client.transaction.findFirst({
      where: { userId, id, deletedAt: null },
      select: TXN_SELECT,
    });
    return row ? toTxn(row as unknown as TxnRow) : null;
  }

  async listRecentTxns(userId: number, sinceMs: number): Promise<RecentTxnRow[]> {    const sinceSec = Math.floor(sinceMs / 1000);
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
      const client = (tx as PrismaDb).client;
      // One statement for the whole batch. Creating the rows one at a time meant a round trip
      // per record, and a confirm can carry up to twenty.
      await client.transaction.createMany({
        data: rows.map((t, i) => ({
          userId,
          date: t.date,
          amount: t.amount,
          type: t.type as TxnType,
          categoryId: t.categoryId,
          spendingChannelId: t.spendingChannelId ?? null,
          merchantNorm: t.merchantNorm,
          note: t.note,
          natureOverride: (t.natureOverride ?? null) as Nature | null,
          source: t.source as TxnSource,
          batchId,
          batchIndex: i,
          createdAt,
        })),
      });
      const ids = await (tx as PrismaDb).batchIds(userId, batchId);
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
      data: { deletedAt: nowSec(), revision: { increment: 1 } },
    });
  }

  async updateTxn(userId: number, id: number, patch: TxnPatch): Promise<boolean> {
    const data: Prisma.TransactionUncheckedUpdateManyInput = {};
    if (patch.date !== undefined) data.date = patch.date;
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.type !== undefined) data.type = patch.type as TxnType;
    if (patch.categoryId !== undefined) data.categoryId = patch.categoryId;
    if (patch.spendingChannelId !== undefined) data.spendingChannelId = patch.spendingChannelId;
    if (patch.merchantNorm !== undefined) data.merchantNorm = patch.merchantNorm;
    if (patch.note !== undefined) data.note = patch.note;
    if (Object.keys(data).length === 0) return false;
    const result = await this.client.transaction.updateMany({
      where: { id, userId, deletedAt: null },
      data: { ...data, revision: { increment: 1 } },
    });
    return result.count > 0;
  }

  async restoreTxn(userId: number, id: number): Promise<void> {
    if (await this.optionalRelationExists(BORROWED_RECEIPT_TABLE, "transaction_id")) {
      const linked = await this.client.borrowedMoneyReceipt.findFirst({
        where: { userId, transactionId: id, convertedAt: null }, select: { id: true },
      });
      if (linked) throw new Error("deposit belongs to a debt receipt");
    }
    await this.client.transaction.updateMany({ where: { id, userId, deletedAt: { not: null } }, data: { deletedAt: null, revision: { increment: 1 } } });
  }

  async getTxnChannelState(userId: number, id: number) {
    const row = await this.client.transaction.findFirst({
      where: { id, userId },
      select: { id: true, date: true, amount: true, type: true, spendingChannelId: true, deletedAt: true, revision: true },
    });
    return row ? { ...row, type: row.type } : null;
  }

  async listSpendingChannels(userId: number, includeArchived = false): Promise<SpendingChannel[]> {
    const rows = await this.client.spendingChannel.findMany({
      where: { userId, ...(includeArchived ? {} : { archived: false }) },
      orderBy: { id: "asc" },
    });
    return rows.map(toSpendingChannel);
  }

  async findSpendingChannel(userId: number, id: number): Promise<SpendingChannel | null> {
    const row = await this.client.spendingChannel.findFirst({ where: { id, userId } });
    return row ? toSpendingChannel(row) : null;
  }

  async createSpendingChannel(userId: number, kindName: string, normalizedKindName: string): Promise<SpendingChannel> {
    const row = await this.client.spendingChannel.create({
      data: { userId, kindName, normalizedKindName, createdAt: nowSec() },
    });
    return toSpendingChannel(row);
  }

  async renameSpendingChannel(userId: number, id: number, kindName: string, normalizedKindName: string): Promise<boolean> {
    const result = await this.client.spendingChannel.updateMany({ where: { id, userId }, data: { kindName, normalizedKindName } });
    return result.count > 0;
  }

  async setSpendingChannelArchived(userId: number, id: number, archived: boolean): Promise<boolean> {
    const result = await this.client.spendingChannel.updateMany({ where: { id, userId }, data: { archived } });
    return result.count > 0;
  }

  async removeSpendingChannel(userId: number, id: number): Promise<boolean> {
    const result = await this.client.spendingChannel.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  async spendingChannelReferences(userId: number, id: number): Promise<number> {
    // The receipt table is added by hand: a query against it before the migration would abort
    // the whole transaction.
    const withReceipts = await this.optionalRelationExists(BORROWED_RECEIPT_TABLE, "amount");
    const [incomeReceiving, transactions, transfers, recurringSources, recurringDestinations, allocations, openings, goals, lastUsed, receipts] = await Promise.all([
      this.client.user.count({ where: { id: userId, incomeReceivingChannelId: id } }),
      this.client.transaction.count({ where: { userId, spendingChannelId: id } }),
      this.client.channelTransfer.count({
        where: { userId, OR: [{ fromChannelId: id }, { toChannelId: id }] },
      }),
      this.client.recurringChannelSplit.count({ where: { userId, sourceChannelId: id } }),
      this.client.recurringChannelSplitDestination.count({
        where: { channelId: id, split: { userId } },
      }),
      this.client.channelAllocation.count({ where: { userId, OR: [{ sourceChannelId: id }, { channelId: id }] } }),
      this.client.channelOpeningEntry.count({ where: { userId, channelId: id } }),
      this.client.goal.count({ where: { userId, savingsChannelId: id } }),
      this.client.user.count({ where: { id: userId, lastSpendingChannelId: id } }),
      withReceipts ? this.client.borrowedMoneyReceipt.count({ where: { userId, channelId: id } }) : 0,
    ]);
    return incomeReceiving + transactions + transfers + recurringSources + recurringDestinations + allocations + openings + goals + lastUsed + receipts +
      (await this.optionalRelationExists("gameya_payouts", "amount") ? await this.client.gameyaPayout.count({ where: { userId, spendingChannelId: id } }) : 0);
  }

  async listChannelTransfers(userId: number, from: string, to: string): Promise<ChannelTransfer[]> {
    const rows = await this.client.channelTransfer.findMany({
      where: { userId, deletedAt: null, date: { gte: from, lte: to } },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    });
    return rows.map(toChannelTransfer);
  }

  async getChannelTransfer(userId: number, id: number): Promise<ChannelTransfer | null> {
    const row = await this.client.channelTransfer.findFirst({ where: { id, userId } });
    return row ? toChannelTransfer(row) : null;
  }

  async findChannelTransferByBatch(userId: number, batchId: string): Promise<ChannelTransfer | null> {
    const row = await this.client.channelTransfer.findFirst({ where: { userId, batchId } });
    return row ? toChannelTransfer(row) : null;
  }

  async findChannelTransferByRecurringKey(userId: number, recurringKey: string): Promise<ChannelTransfer | null> {
    const row = await this.client.channelTransfer.findFirst({ where: { userId, recurringKey } });
    return row ? toChannelTransfer(row) : null;
  }

  async insertChannelTransfer(userId: number, transfer: NewChannelTransfer): Promise<number> {
    const row = await this.client.channelTransfer.create({
      data: {
        userId,
        date: transfer.date,
        amount: transfer.amount,
        fromChannelId: transfer.fromChannelId,
        toChannelId: transfer.toChannelId,
        note: transfer.note ?? "",
        batchId: transfer.batchId,
        recurringKey: transfer.recurringKey ?? null,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return row.id;
  }

  async updateChannelTransfer(userId: number, id: number, patch: ChannelTransferPatch): Promise<boolean> {
    const data: Prisma.ChannelTransferUncheckedUpdateManyInput = {};
    if (patch.date !== undefined) data.date = patch.date;
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.fromChannelId !== undefined) data.fromChannelId = patch.fromChannelId;
    if (patch.toChannelId !== undefined) data.toChannelId = patch.toChannelId;
    if (patch.note !== undefined) data.note = patch.note;
    if (Object.keys(data).length === 0) return false;
    const result = await this.client.channelTransfer.updateMany({ where: { id, userId, deletedAt: null }, data: { ...data, revision: { increment: 1 } } });
    return result.count > 0;
  }

  async softDeleteChannelTransfer(userId: number, id: number): Promise<void> {
    await this.client.channelTransfer.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: nowSec(), revision: { increment: 1 } } });
  }

  async restoreChannelTransfer(userId: number, id: number): Promise<void> {
    await this.client.channelTransfer.updateMany({ where: { id, userId, deletedAt: { not: null } }, data: { deletedAt: null, revision: { increment: 1 } } });
  }

  async listRecurringChannelSplits(userId: number): Promise<RecurringChannelSplit[]> {
    const rows = await this.client.recurringChannelSplit.findMany({ where: { userId }, orderBy: { id: "asc" }, include: { destinations: true } });
    return rows.map(toRecurringChannelSplit);
  }

  async getRecurringChannelSplit(userId: number, sourceChannelId: number): Promise<RecurringChannelSplit | null> {
    const row = await this.client.recurringChannelSplit.findFirst({ where: { userId, sourceChannelId }, include: { destinations: true } });
    return row ? toRecurringChannelSplit(row) : null;
  }

  async upsertRecurringChannelSplit(userId: number, split: Omit<RecurringChannelSplit, "id">): Promise<RecurringChannelSplit> {
    const existing = await this.client.recurringChannelSplit.findFirst({ where: { userId, sourceChannelId: split.sourceChannelId }, select: { id: true } });
    const destinationData = split.destinations.map((destination) => ({
      channelId: destination.channelId,
      shareBasisPoints: destination.shareBasisPoints ?? null,
      flatAmount: destination.flatAmount ?? null,
    }));

    if (existing) {
      await this.client.recurringChannelSplit.update({ where: { id: existing.id }, data: { mode: split.mode } });
      await this.client.recurringChannelSplitDestination.deleteMany({ where: { splitId: existing.id } });
      if (destinationData.length > 0) {
        await this.client.recurringChannelSplitDestination.createMany({ data: destinationData.map((d) => ({ ...d, splitId: existing.id })) });
      }
    } else {
      await this.client.recurringChannelSplit.create({
        data: { userId, sourceChannelId: split.sourceChannelId, mode: split.mode, createdAt: nowSec(), destinations: { create: destinationData } },
      });
    }

    const saved = await this.client.recurringChannelSplit.findFirstOrThrow({ where: { userId, sourceChannelId: split.sourceChannelId }, include: { destinations: true } });
    return toRecurringChannelSplit(saved);
  }

  async deleteRecurringChannelSplit(userId: number, sourceChannelId: number): Promise<boolean> {
    const result = await this.client.recurringChannelSplit.deleteMany({ where: { userId, sourceChannelId } });
    return result.count > 0;
  }

  async listChannelAllocations(userId: number, payCycleStart: string): Promise<ChannelAllocationRow[]> {
    const rows = await this.client.channelAllocation.findMany({ where: { userId, payCycleStart }, orderBy: { channelId: "asc" } });
    return rows.map(toChannelAllocation);
  }

  async listAllChannelAllocations(userId: number): Promise<Array<ChannelAllocationRow & { payCycleStart: string }>> {
    const rows = await this.client.channelAllocation.findMany({
      where: { userId },
      orderBy: [{ payCycleStart: "asc" }, { channelId: "asc" }],
    });
    return rows.map((row) => ({ ...toChannelAllocation(row), payCycleStart: row.payCycleStart }));
  }

  async replaceChannelAllocations(userId: number, payCycleStart: string, rows: ChannelAllocationRow[]): Promise<void> {
    await this.transaction(async (tx) => {
      const client = (tx as PrismaDb).client;
      await client.channelAllocation.deleteMany({ where: { userId, payCycleStart } });
      if (rows.length === 0) return;
      await client.channelAllocation.createMany({
        data: rows.map((row) => ({
          userId,
          payCycleStart,
          sourceChannelId: row.sourceChannelId,
          channelId: row.channelId,
          mode: row.mode as RecurringSplitMode,
          requestedAmount: row.requestedAmount,
          appliedAmount: row.appliedAmount,
          createdAt: nowSec(),
        })),
      });
    });
  }

  async listChannelOpenings(userId: number): Promise<ChannelOpeningEntry[]> {
    const rows = await this.client.channelOpeningEntry.findMany({ where: { userId }, orderBy: { id: "asc" } });
    return rows.map((row) => ({ id: row.id, channelId: row.channelId, date: row.date, amount: row.amount, label: row.label, createdAt: row.createdAt }));
  }

  async insertChannelOpeningEntry(userId: number, entry: NewChannelOpeningEntry): Promise<number> {
    const row = await this.client.channelOpeningEntry.create({
      data: { userId, channelId: entry.channelId, date: entry.date, amount: entry.amount, label: entry.label, createdAt: nowSec() },
      select: { id: true },
    });
    return row.id;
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

  async sumEvidenceBytes(userId: number): Promise<number> {
    const rows = await this.client.transactionEvidence.aggregate({
      where: { userId },
      _sum: { sizeBytes: true },
    });
    return rows._sum.sizeBytes ?? 0;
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

  async bumpCounterBy(key: string, delta: number, expiresAt: number): Promise<number> {
    const exp = Math.trunc(expiresAt);
    const rows = await this.client.$queryRaw<{ count: number }[]>`
      INSERT INTO "usage_counters" ("key", "count", "expires_at")
      VALUES (${key}, ${Math.trunc(delta)}, ${exp}::integer)
      ON CONFLICT ("key") DO UPDATE SET
        "count" = "usage_counters"."count" + ${Math.trunc(delta)},
        "expires_at" = GREATEST("usage_counters"."expires_at", ${exp}::integer)
      RETURNING "count"
    `;
    return Number(rows[0]?.count ?? 0);
  }

  async getCounter(key: string): Promise<number> {
    const rows = await this.client.$queryRaw<{ count: number }[]>`
      SELECT "count" FROM "usage_counters" WHERE "key" = ${key}
    `;
    return Number(rows[0]?.count ?? 0);
  }

  async deleteExpiredCounters(beforeSec: number): Promise<number> {
    const rows = await this.client.usageCounter.deleteMany({ where: { expiresAt: { lt: beforeSec } } });
    return rows.count;
  }

  async deleteExpiredPendingDrafts(beforeSec: number): Promise<number> {
    const rows = await this.client.pendingDraft.deleteMany({ where: { expiresAt: { lt: beforeSec } } });
    return rows.count;
  }

  async deleteExpiredTelegramLinkTokens(beforeSec: number): Promise<number> {
    const rows = await this.client.telegramLinkToken.deleteMany({ where: { expiresAt: { lt: beforeSec } } });
    return rows.count;
  }

  async deleteOldTelegramMediaGroups(beforeSec: number): Promise<number> {
    const rows = await this.client.telegramMediaGroup.deleteMany({ where: { createdAt: { lt: beforeSec } } });
    return rows.count;
  }

  async deleteOldTelegramUpdates(beforeSec: number): Promise<number> {
    const rows = await this.client.telegramUpdate.deleteMany({ where: { processedAt: { lt: beforeSec } } });
    return rows.count;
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

  /**
   * The costs that were moved into an installment plan.
   *
   * The table is added by hand, so the read asks the catalog instead of querying a table that is
   * not there: before the migration no cost was ever moved, so the list is empty.
   */
  async listFixedItemRetirements(userId: number): Promise<FixedItemRetirement[]> {
    if (!(await this.optionalRelationExists(RETIREMENT_TABLE, "retired_at"))) return [];
    const rows = await this.client.fixedItemRetirement.findMany({ where: { userId }, orderBy: { id: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      fixedItemId: row.fixedItemId,
      name: row.name,
      categoryId: row.categoryId,
      expectedAmount: row.expectedAmount,
      retiredAt: row.retiredAt,
      retiredFrom: row.retiredFrom,
      planId: row.planId,
      requestId: row.requestId,
      createdAt: row.createdAt,
    }));
  }

  /** The retirement of one request: it is what makes a retried move safe. */
  async findFixedItemRetirementByRequest(userId: number, requestId: string): Promise<FixedItemRetirement | null> {
    if (!(await this.optionalRelationExists(RETIREMENT_TABLE, "retired_at"))) return null;
    const row = await this.client.fixedItemRetirement.findFirst({ where: { userId, requestId } });
    if (!row) return null;
    return {
      id: row.id,
      fixedItemId: row.fixedItemId,
      name: row.name,
      categoryId: row.categoryId,
      expectedAmount: row.expectedAmount,
      retiredAt: row.retiredAt,
      retiredFrom: row.retiredFrom,
      planId: row.planId,
      requestId: row.requestId,
      createdAt: row.createdAt,
    };
  }

  async insertFixedItemRetirement(userId: number, row: NewFixedItemRetirement): Promise<number> {
    const created = await this.client.fixedItemRetirement.create({
      data: {
        userId,
        fixedItemId: row.fixedItemId,
        name: row.name,
        categoryId: row.categoryId,
        expectedAmount: row.expectedAmount,
        retiredAt: row.retiredAt,
        retiredFrom: row.retiredFrom,
        planId: row.planId,
        requestId: row.requestId,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return created.id;
  }

  async listGameyas(userId: number): Promise<Gameya[]> {
    if (!(await this.optionalRelationExists("gameyas", "plan_id"))) return [];
    const rows = await this.client.gameya.findMany({ where: { userId }, omit: { userId: true } });
    return rows.map(row => ({ ...row, frequency: row.frequency === "weekly" ? "weekly" : "monthly" }));
  }

  async insertGameya(userId: number, data: Gameya) {
    await this.client.gameya.create({ data: { ...data, userId } });
  }

  async updateGameya(userId: number, planId: number, patch: Partial<Pick<Gameya, "expectedGross" | "completedGross">>) {
    await this.client.gameya.update({ where: { planId, userId }, data: patch });
  }

  async listGameyaPayouts(userId: number, planId?: number): Promise<GameyaPayout[]> {
    if (!(await this.optionalRelationExists("gameya_payouts", "amount"))) return [];
    return this.client.gameyaPayout.findMany({ where: { userId, planId }, omit: { userId: true }, orderBy: { id: "asc" } });
  }

  async insertGameyaPayout(userId: number, data: Omit<GameyaPayout, "id">) {
    const row = await this.client.gameyaPayout.create({ data: { ...data, userId } });
    return row.id;
  }

  private async hasInstallmentTables(): Promise<boolean> {
    // All three tables arrive together. A partial migration must still surface a query error.
    const key = "installment_plans";
    if (this.presentRelations.has(key)) return true;
    const [catalog] = await this.client.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::integer AS "count" FROM pg_catalog.pg_tables
      WHERE schemaname = current_schema()
        AND tablename IN ('installment_plans', 'scheduled_installments', 'installment_payments')
    `;
    if (catalog.count === 0) return false;
    if (catalog.count !== 3) throw new Error("Incomplete installment schema: check the installment_plans migration");
    this.presentRelations.add(key);
    return true;
  }

  async listInstallmentPlans(userId: number): Promise<InstallmentPlan[]> {
    if (!(await this.hasInstallmentTables())) return [];
    const rows = await this.client.installmentPlan.findMany({ where: { userId }, orderBy: { id: "asc" } });
    return rows.map(toInstallmentPlan);
  }

  async getInstallmentPlan(userId: number, id: number): Promise<InstallmentPlan | null> {
    const row = await this.client.installmentPlan.findFirst({ where: { id, userId } });
    return row ? toInstallmentPlan(row) : null;
  }

  async insertInstallmentPlan(userId: number, plan: NewInstallmentPlan): Promise<number> {
    const row = await this.client.installmentPlan.create({
      data: {
        userId,
        name: plan.name,
        categoryId: plan.categoryId,
        monthlyAmount: plan.monthlyAmount,
        frequency: plan.frequency,
        anchorDay: plan.anchorDay,
        nextDueDate: plan.nextDueDate,
        provider: plan.provider,
        purchaseDate: plan.purchaseDate,
        cashPrice: plan.cashPrice,
        financedAmount: plan.financedAmount,
        downPaymentAmount: plan.downPaymentAmount,
        downPaymentDate: plan.downPaymentDate,
        priorCount: plan.priorCount,
        priorAmount: plan.priorAmount,
        priorLastPaidDate: plan.priorLastPaidDate,
        notes: plan.notes,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return row.id;
  }

  async listScheduledInstallments(userId: number, planId?: number): Promise<ScheduledInstallment[]> {
    if (!(await this.hasInstallmentTables())) return [];
    const rows = await this.client.scheduledInstallment.findMany({
      where: { plan: { userId }, ...(planId === undefined ? {} : { planId }) },
      orderBy: [{ planId: "asc" }, { sequence: "asc" }],
    });
    return rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      sequence: row.sequence,
      dueDate: row.dueDate,
      plannedAmount: row.plannedAmount,
      voidedAt: row.voidedAt,
    }));
  }

  async insertScheduledInstallments(userId: number, planId: number, rows: NewScheduledInstallment[]): Promise<void> {
    const plan = await this.client.installmentPlan.findFirst({ where: { id: planId, userId }, select: { id: true } });
    if (!plan) throw new Error(`Installment plan not found: ${planId}`);
    if (rows.length === 0) return;
    await this.client.scheduledInstallment.createMany({
      data: rows.map((row) => ({
        planId,
        sequence: row.sequence,
        dueDate: row.dueDate,
        plannedAmount: row.plannedAmount,
        voidedAt: row.voidedAt,
      })),
    });
  }

  async updateInstallmentPlan(userId: number, id: number, patch: InstallmentPlanPatch): Promise<boolean> {
    const result = await this.client.installmentPlan.updateMany({ where: { id, userId }, data: patch });
    return result.count > 0;
  }

  async rewriteScheduledInstallments(userId: number, planId: number, rows: ScheduledInstallmentRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    const owned = await this.client.scheduledInstallment.findMany({
      where: { planId, plan: { userId } },
      select: { id: true },
    });
    const ownedIds = new Set(owned.map((row) => row.id));
    const mine = rows.filter((row) => ownedIds.has(row.id));
    if (mine.length === 0) return 0;
    // Free the display order first: the unique (plan, sequence) index cannot take a swap directly.
    await this.client.scheduledInstallment.updateMany({
      where: { planId, plan: { userId } },
      data: { sequence: { increment: 1_000_000 } },
    });
    let updated = 0;
    for (const row of mine) {
      const result = await this.client.scheduledInstallment.updateMany({
        where: { id: row.id, planId, plan: { userId } },
        data: { dueDate: row.dueDate, plannedAmount: row.plannedAmount, sequence: row.sequence },
      });
      updated += result.count;
    }
    return updated;
  }

  async deleteScheduledInstallments(userId: number, planId: number, ids: number[]): Promise<number> {
    if (ids.length === 0) return 0;
    // A row with a payment or a payoff allocation keeps it: only rows nothing pays can go. The
    // allocations are asked for only when their table is there.
    const withAllocations = await this.optionalRelationExists(ALLOCATION_TABLE, "amount");
    const removable = await this.client.scheduledInstallment.findMany({
      where: {
        id: { in: ids },
        planId,
        plan: { userId },
        payments: { none: {} },
        ...(withAllocations ? { allocations: { none: {} } } : {}),
      },
      select: { id: true },
    });
    if (removable.length === 0) return 0;
    const result = await this.client.scheduledInstallment.deleteMany({ where: { id: { in: removable.map((row) => row.id) } } });
    return result.count;
  }

  async listInstallmentPayments(userId: number, planId?: number): Promise<InstallmentPaymentRow[]> {
    if (!(await this.hasInstallmentTables())) return [];
    const rows = await this.client.installmentPayment.findMany({
      where: { schedule: { plan: { userId, ...(planId === undefined ? {} : { id: planId }) } } },
      orderBy: { id: "asc" },
      select: INSTALLMENT_PAYMENT_SELECT,
    });
    return rows.map(toInstallmentPaymentRow);
  }

  async getInstallmentPayment(userId: number, id: number): Promise<InstallmentPaymentRow | null> {
    const row = await this.client.installmentPayment.findFirst({
      where: { id, schedule: { plan: { userId } } },
      select: INSTALLMENT_PAYMENT_SELECT,
    });
    return row ? toInstallmentPaymentRow(row) : null;
  }

  async getInstallmentPaymentWithOrigin(userId: number, id: number): Promise<InstallmentPaymentRow | null> {
    const row = await this.client.installmentPayment.findFirst({
      where: { id, schedule: { plan: { userId } } },
      select: INSTALLMENT_PAYMENT_SELECT_WITH_ORIGIN,
    });
    return row ? toInstallmentPaymentRow(row) : null;
  }

  async getInstallmentPaymentByTransaction(userId: number, transactionId: number): Promise<InstallmentPaymentRow | null> {
    const row = await this.client.installmentPayment.findFirst({
      where: { transactionId, transaction: { userId } },
      select: INSTALLMENT_PAYMENT_SELECT,
    });
    return row ? toInstallmentPaymentRow(row) : null;
  }

  /**
   * True when the column is there.
   *
   * The origin column is added by hand, so the paths that write or read it ask the catalog first.
   * The table and the column are parameters, never string-built.
   */
  async columnExists(table: string, column: string): Promise<boolean> {
    const rows = await this.client.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = ${table} AND column_name = ${column}
      ) AS "exists"
    `;
    return rows[0]?.exists ?? false;
  }

  /**
   * Whether an optional relation is there.
   *
   * The installment tables are added by hand, so the paths that read them ask the catalog first:
   * a query against a table that is not there aborts the whole PostgreSQL transaction, and every
   * later statement in it fails with it. A table that is there is remembered, because it never
   * goes away; one that is missing is asked about again, because the migration may still land.
   */
  private async optionalRelationExists(table: string, column: string): Promise<boolean> {
    const key = `${table}.${column}`;
    if (this.presentRelations.has(key)) return true;
    if (await this.columnExists(table, column)) {
      this.presentRelations.add(key);
      return true;
    }
    return false;
  }

  async insertInstallmentPayment(userId: number, payment: NewInstallmentPayment): Promise<number> {
    const [schedule, transaction] = await Promise.all([
      this.client.scheduledInstallment.findFirst({ where: { id: payment.scheduleId, plan: { userId } }, select: { id: true } }),
      this.client.transaction.findFirst({ where: { id: payment.transactionId, userId }, select: { id: true } }),
    ]);
    if (!schedule) throw new Error(`Scheduled installment not found: ${payment.scheduleId}`);
    if (!transaction) throw new Error(`Transaction not found: ${payment.transactionId}`);
    if (payment.origin === undefined) {
      // The origin column may not be there yet: the ordinary payment path writes the link without
      // it, and the column's default says the same thing once the column is added.
      try {
        const rows = await this.client.$queryRaw<{ id: number }[]>`
          INSERT INTO installment_payments (schedule_id, transaction_id, amount, created_at)
          VALUES (${payment.scheduleId}, ${payment.transactionId}, ${payment.amount}, ${nowSec()})
          RETURNING id
        `;
        const inserted = rows[0];
        if (!inserted) throw new Error("the link was not saved");
        return inserted.id;
      } catch (e) {
        if (pgUniqueViolation(e)) throw Object.assign(new Error("transaction already linked"), { code: "P2002" });
        throw e;
      }
    }
    const row = await this.client.installmentPayment.create({
      data: {
        scheduleId: payment.scheduleId,
        transactionId: payment.transactionId,
        amount: payment.amount,
        origin: payment.origin,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return row.id;
  }

  async deleteInstallmentPayment(userId: number, id: number): Promise<boolean> {
    const result = await this.client.installmentPayment.deleteMany({
      where: { id, schedule: { plan: { userId } } },
    });
    return result.count > 0;
  }

  async updateInstallmentPaymentAmount(userId: number, id: number, amount: number): Promise<boolean> {
    const result = await this.client.installmentPayment.updateMany({
      where: { id, schedule: { plan: { userId } } },
      data: { amount },
    });
    return result.count > 0;
  }

  async listInstallmentCancellations(userId: number, planId?: number): Promise<InstallmentCancellation[]> {
    // The tables are added by hand: before the migration is applied no plan was ever cancelled,
    // so the read asks the catalog instead of querying a table that is not there.
    if (!(await this.optionalRelationExists(CANCELLATION_TABLE, "started_at"))) return [];
    const rows = await this.client.installmentCancellation.findMany({
      where: { userId, ...(planId === undefined ? {} : { planId }) },
      orderBy: { id: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      unpaidAmount: row.unpaidAmount,
      reason: row.reason,
      createdAt: row.createdAt,
    }));
  }

  async insertInstallmentCancellation(userId: number, row: NewInstallmentCancellation): Promise<number> {
    const created = await this.client.installmentCancellation.create({
      data: {
        userId,
        planId: row.planId,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
        unpaidAmount: row.unpaidAmount,
        reason: row.reason,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return created.id;
  }

  async closeInstallmentCancellation(userId: number, planId: number, endedAt: string): Promise<boolean> {
    const result = await this.client.installmentCancellation.updateMany({
      where: { userId, planId, endedAt: null },
      data: { endedAt },
    });
    return result.count > 0;
  }

  async listInstallmentSettlements(userId: number, planId?: number): Promise<InstallmentSettlement[]> {
    // The table is added by hand: before the migration is applied no plan was ever paid off, so
    // the read asks the catalog instead of querying a table that is not there.
    if (!(await this.optionalRelationExists(SETTLEMENT_TABLE, "amount"))) return [];
    const rows = await this.client.installmentSettlement.findMany({
      where: { userId, ...(planId === undefined ? {} : { planId }) },
      orderBy: { id: "asc" },
      select: {
        id: true,
        planId: true,
        transactionId: true,
        amount: true,
        createdAt: true,
        transaction: { select: { date: true, deletedAt: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      transactionId: row.transactionId,
      amount: row.amount,
      date: row.transaction.date,
      txnDeletedAt: row.transaction.deletedAt,
      createdAt: row.createdAt,
    }));
  }

  async getInstallmentSettlement(userId: number, id: number): Promise<InstallmentSettlement | null> {
    if (!(await this.optionalRelationExists(SETTLEMENT_TABLE, "amount"))) return null;
    const row = await this.client.installmentSettlement.findFirst({
      where: { id, userId },
      select: {
        id: true,
        planId: true,
        transactionId: true,
        amount: true,
        createdAt: true,
        transaction: { select: { date: true, deletedAt: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      planId: row.planId,
      transactionId: row.transactionId,
      amount: row.amount,
      date: row.transaction.date,
      txnDeletedAt: row.transaction.deletedAt,
      createdAt: row.createdAt,
    };
  }

  async getInstallmentSettlementByTransaction(userId: number, transactionId: number): Promise<InstallmentSettlement | null> {
    if (!(await this.optionalRelationExists(SETTLEMENT_TABLE, "amount"))) return null;
    const row = await this.client.installmentSettlement.findFirst({
      where: { transactionId, userId },
      select: {
        id: true,
        planId: true,
        transactionId: true,
        amount: true,
        createdAt: true,
        transaction: { select: { date: true, deletedAt: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      planId: row.planId,
      transactionId: row.transactionId,
      amount: row.amount,
      date: row.transaction.date,
      txnDeletedAt: row.transaction.deletedAt,
      createdAt: row.createdAt,
    };
  }

  async insertInstallmentSettlement(userId: number, row: NewInstallmentSettlement): Promise<number> {
    const created = await this.client.installmentSettlement.create({
      data: {
        userId,
        planId: row.planId,
        transactionId: row.transactionId,
        amount: row.amount,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return created.id;
  }

  async deleteInstallmentSettlement(userId: number, id: number): Promise<boolean> {
    const result = await this.client.installmentSettlement.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  async listInstallmentSettlementAllocations(userId: number, settlementId?: number): Promise<InstallmentSettlementAllocation[]> {
    // The table is added by hand: before the migration is applied no plan was ever paid off, so
    // the read asks the catalog instead of querying a table that is not there.
    if (!(await this.optionalRelationExists(ALLOCATION_TABLE, "amount"))) return [];
    const rows = await this.client.installmentSettlementAllocation.findMany({
      where: { settlement: { userId, ...(settlementId === undefined ? {} : { id: settlementId }) } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        settlementId: true,
        scheduleId: true,
        amount: true,
        settlement: { select: { transactionId: true, transaction: { select: { date: true, deletedAt: true } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      settlementId: row.settlementId,
      scheduleId: row.scheduleId,
      amount: row.amount,
      transactionId: row.settlement.transactionId,
      date: row.settlement.transaction.date,
      txnDeletedAt: row.settlement.transaction.deletedAt,
    }));
  }

  async insertInstallmentSettlementAllocations(userId: number, rows: NewInstallmentSettlementAllocation[]): Promise<void> {
    if (rows.length === 0) return;
    const owned = await this.client.installmentSettlement.findMany({
      where: { userId, id: { in: rows.map((row) => row.settlementId) } },
      select: { id: true },
    });
    const ownedIds = new Set(owned.map((row) => row.id));
    const mine = rows.filter((row) => ownedIds.has(row.settlementId));
    if (mine.length === 0) return;
    await this.client.installmentSettlementAllocation.createMany({ data: mine });
  }

  async deleteInstallmentSettlementAllocations(userId: number, settlementId: number): Promise<number> {
    const owned = await this.client.installmentSettlement.findFirst({
      where: { id: settlementId, userId },
      select: { id: true },
    });
    if (!owned) return 0;
    const result = await this.client.installmentSettlementAllocation.deleteMany({ where: { settlementId } });
    return result.count;
  }

  async setScheduledInstallmentsVoided(userId: number, planId: number, voided: boolean): Promise<number> {
    const result = await this.client.scheduledInstallment.updateMany({
      where: { planId, plan: { userId } },
      data: { voidedAt: voided ? nowSec() : null },
    });
    return result.count;
  }

  async deleteInstallmentPlan(userId: number, id: number): Promise<boolean> {
    // The settlements and the allocations are optional relations: they are named only when their
    // tables are there.
    const withSettlements = await this.optionalRelationExists(SETTLEMENT_TABLE, "amount");
    const withAllocations = await this.optionalRelationExists(ALLOCATION_TABLE, "amount");
    const plan = await this.client.installmentPlan.findFirst({
      where: { id, userId },
      select: {
        id: true,
        ...(withSettlements ? { settlements: { select: { id: true } } } : {}),
        schedule: {
          select: {
            id: true,
            payments: { select: { id: true } },
            ...(withAllocations ? { allocations: { select: { id: true } } } : {}),
          },
        },
      },
    });
    if (!plan) return false;
    // A link keeps its row while its expense is only soft-deleted: deleting the plan would take a
    // restorable link with it.
    const links = plan.schedule.reduce((sum, row) => sum + row.payments.length, 0);
    const allocations = plan.schedule.reduce((sum, row) => sum + (row.allocations?.length ?? 0), 0);
    const settlements = plan.settlements?.length ?? 0;
    if (links > 0 || allocations > 0 || settlements > 0) return false;
    const result = await this.client.installmentPlan.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  /**
   * The user's flexible personal debts.
   *
   * The tables are added by hand, so the read asks the catalog instead of querying a table that is
   * not there: before the migration no debt was ever created, so the list is empty.
   */
  private async personalDebtSelect() {
    const withRepayBy = await this.optionalRelationExists(DEBT_TABLE, "repay_by_date");
    return withRepayBy
      ? ({ id: true, name: true, originalAmount: true, notes: true, repayByDate: true, createdAt: true } as const)
      : ({ id: true, name: true, originalAmount: true, notes: true, createdAt: true } as const);
  }

  async listPersonalDebts(userId: number): Promise<PersonalDebt[]> {
    if (!(await this.optionalRelationExists(DEBT_TABLE, "original_amount"))) return [];
    const rows = await this.client.personalDebt.findMany({
      where: { userId },
      orderBy: { id: "asc" },
      select: await this.personalDebtSelect(),
    });
    return rows.map(toPersonalDebt);
  }

  async getPersonalDebt(userId: number, id: number): Promise<PersonalDebt | null> {
    if (!(await this.optionalRelationExists(DEBT_TABLE, "original_amount"))) return null;
    const row = await this.client.personalDebt.findFirst({
      where: { id, userId },
      select: await this.personalDebtSelect(),
    });
    return row ? toPersonalDebt(row) : null;
  }

  async insertPersonalDebt(userId: number, debt: NewPersonalDebt): Promise<number> {
    const withRepayBy =
      debt.repayByDate != null && (await this.optionalRelationExists(DEBT_TABLE, "repay_by_date"));
    const row = await this.client.personalDebt.create({
      data: {
        userId,
        name: debt.name,
        originalAmount: debt.originalAmount,
        notes: debt.notes,
        ...(withRepayBy ? { repayByDate: debt.repayByDate } : {}),
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return row.id;
  }

  async updatePersonalDebt(userId: number, id: number, patch: PersonalDebtPatch): Promise<boolean> {
    if (!(await this.optionalRelationExists(DEBT_TABLE, "original_amount"))) return false;
    const data: {
      name?: string;
      originalAmount?: number;
      notes?: string | null;
      repayByDate?: string | null;
    } = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.originalAmount !== undefined) data.originalAmount = patch.originalAmount;
    if (patch.notes !== undefined) data.notes = patch.notes;
    if (patch.repayByDate !== undefined) {
      if (patch.repayByDate !== null && !(await this.optionalRelationExists(DEBT_TABLE, "repay_by_date"))) {
        throw new Error("personal debt repay-by dates are not available yet");
      }
      if (await this.optionalRelationExists(DEBT_TABLE, "repay_by_date")) data.repayByDate = patch.repayByDate;
    }
    if (Object.keys(data).length === 0) {
      return (await this.client.personalDebt.count({ where: { id, userId } })) > 0;
    }
    const result = await this.client.personalDebt.updateMany({ where: { id, userId }, data });
    return result.count > 0;
  }

  /**
   * The repayments of the user's debts.
   *
   * The table is added by hand, so the read asks the catalog first: before the migration no
   * repayment was ever recorded, so the list is empty.
   */
  async listPersonalDebtRepayments(userId: number, debtId?: number): Promise<PersonalDebtRepaymentRow[]> {
    if (!(await this.optionalRelationExists(DEBT_REPAYMENT_TABLE, "amount"))) return [];
    const rows = await this.client.personalDebtRepayment.findMany({
      where: { debt: { userId, ...(debtId === undefined ? {} : { id: debtId }) } },
      orderBy: { id: "asc" },
      select: DEBT_REPAYMENT_SELECT,
    });
    return rows.map(toPersonalDebtRepayment);
  }

  async getPersonalDebtRepayment(userId: number, id: number): Promise<PersonalDebtRepaymentRow | null> {
    if (!(await this.optionalRelationExists(DEBT_REPAYMENT_TABLE, "amount"))) return null;
    const row = await this.client.personalDebtRepayment.findFirst({
      where: { id, debt: { userId } },
      select: DEBT_REPAYMENT_SELECT,
    });
    return row ? toPersonalDebtRepayment(row) : null;
  }

  async getPersonalDebtRepaymentByTransaction(
    userId: number,
    transactionId: number,
  ): Promise<PersonalDebtRepaymentRow | null> {
    if (!(await this.optionalRelationExists(DEBT_REPAYMENT_TABLE, "amount"))) return null;
    const row = await this.client.personalDebtRepayment.findFirst({
      where: { transactionId, transaction: { userId } },
      select: DEBT_REPAYMENT_SELECT,
    });
    return row ? toPersonalDebtRepayment(row) : null;
  }

  async getPersonalDebtRepaymentWithOrigin(userId: number, id: number): Promise<PersonalDebtRepaymentRow | null> {
    if (!(await this.optionalRelationExists(DEBT_REPAYMENT_TABLE, "amount"))) return null;
    const row = await this.client.personalDebtRepayment.findFirst({
      where: { id, debt: { userId } },
      select: DEBT_REPAYMENT_SELECT_WITH_ORIGIN,
    });
    return row ? toPersonalDebtRepayment(row) : null;
  }

  async insertPersonalDebtRepayment(userId: number, repayment: NewPersonalDebtRepayment): Promise<number> {
    const [debt, transaction] = await Promise.all([
      this.client.personalDebt.findFirst({ where: { id: repayment.debtId, userId }, select: { id: true } }),
      this.client.transaction.findFirst({ where: { id: repayment.transactionId, userId }, select: { id: true } }),
    ]);
    if (!debt) throw new Error(`Personal debt not found: ${repayment.debtId}`);
    if (!transaction) throw new Error(`Transaction not found: ${repayment.transactionId}`);
    try {
      const row = await this.client.personalDebtRepayment.create({
        data: {
          debtId: repayment.debtId,
          transactionId: repayment.transactionId,
          amount: repayment.amount,
          origin: repayment.origin ?? "payment",
          createdAt: nowSec(),
        },
        select: { id: true },
      });
      return row.id;
    } catch (e) {
      if (pgUniqueViolation(e)) throw Object.assign(new Error("transaction already linked"), { code: "P2002" });
      throw e;
    }
  }

  async updatePersonalDebtRepaymentAmount(userId: number, id: number, amount: Piasters): Promise<boolean> {
    const result = await this.client.personalDebtRepayment.updateMany({
      where: { id, debt: { userId } },
      data: { amount },
    });
    return result.count > 0;
  }

  async deletePersonalDebtRepayment(userId: number, id: number): Promise<boolean> {
    const result = await this.client.personalDebtRepayment.deleteMany({
      where: { id, debt: { userId } },
    });
    return result.count > 0;
  }

  /**
   * The agreements of the user's debts, oldest first.
   *
   * The tables are added by hand, so the read asks the catalog first: before the migration no
   * schedule was ever agreed, so every debt is still flexible.
   */
  async listPersonalDebtSchedules(userId: number): Promise<PersonalDebtSchedule[]> {
    if (!(await this.optionalRelationExists(DEBT_SCHEDULE_TABLE, "activated_on"))) return [];
    const rows = await this.client.personalDebtSchedule.findMany({
      where: { userId },
      orderBy: [{ activatedOn: "asc" }, { id: "asc" }],
    });
    return rows.map(toPersonalDebtSchedule);
  }

  async insertPersonalDebtSchedule(userId: number, schedule: NewPersonalDebtSchedule): Promise<number> {
    const debt = await this.client.personalDebt.findFirst({
      where: { id: schedule.debtId, userId },
      select: { id: true },
    });
    if (!debt) throw new Error(`Personal debt not found: ${schedule.debtId}`);
    const row = await this.client.personalDebtSchedule.create({
      data: {
        userId,
        debtId: schedule.debtId,
        activatedOn: schedule.activatedOn,
        // The column defaults to zero, which would make every earlier repayment pay these dues.
        baselineLinkId: schedule.baselineLinkId,
        createdAt: nowSec(),
      },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * The dated dues of the user's schedules.
   *
   * The table is added by hand, so the read asks the catalog first: before the migration no debt
   * had a date, so the list is empty.
   */
  async listPersonalDebtScheduleRows(userId: number, debtId?: number): Promise<PersonalDebtScheduleRow[]> {
    if (!(await this.optionalRelationExists(DEBT_SCHEDULE_ROW_TABLE, "due_date"))) return [];
    const rows = await this.client.personalDebtScheduleRow.findMany({
      where: { userId, ...(debtId === undefined ? {} : { schedule: { debtId } }) },
      orderBy: [{ scheduleId: "asc" }, { sequence: "asc" }],
    });
    return rows.map(toPersonalDebtScheduleRow);
  }

  async insertPersonalDebtScheduleRows(
    userId: number,
    scheduleId: number,
    rows: NewPersonalDebtScheduleRow[],
  ): Promise<void> {
    if (rows.length === 0) return;
    const schedule = await this.client.personalDebtSchedule.findFirst({
      where: { id: scheduleId, userId },
      select: { id: true },
    });
    if (!schedule) throw new Error(`Personal debt schedule not found: ${scheduleId}`);
    await this.client.personalDebtScheduleRow.createMany({
      data: rows.map((row) => ({
        userId,
        scheduleId,
        sequence: row.sequence,
        dueDate: row.dueDate,
        plannedAmount: row.plannedAmount,
        waivedOn: row.waivedOn ?? null,
        waivedAtLinkId: row.waivedAtLinkId ?? null,
        createdAt: nowSec(),
      })),
    });
  }

  async waivePersonalDebtScheduleRows(
    userId: number,
    scheduleId: number,
    ids: number[],
    waivedOn: string,
    waivedAtLinkId: number,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.client.personalDebtScheduleRow.updateMany({
      where: { userId, scheduleId, id: { in: ids }, waivedOn: null },
      data: { waivedOn, waivedAtLinkId },
    });
    return result.count;
  }

  async listIncomeDeposits(userId: number, today: string): Promise<Txn[]> {
    const rows = await this.client.transaction.findMany({
      where: { userId, deletedAt: null, type: "income", source: { notIn: ["salary", "seed"] },
        date: { lte: today }, amount: { gt: 0 } },
      select: TXN_SELECT,
      orderBy: [{ date: "desc" }, { id: "desc" }],
    });
    return rows.map(toTxn);
  }

  async markReceiptConverted(userId: number, id: number): Promise<void> {
    const now = nowSec();
    await this.client.borrowedMoneyReceipt.update({
      where: { id, userId },
      data: { deletedAt: now, convertedAt: now },
    });
  }

  // Ordinary receipts remain readable until the deposit migration lands.
  private async receiptOmit() {
    if (await this.optionalRelationExists(BORROWED_RECEIPT_TABLE, "transaction_id")) return {};
    return { transactionId: true, convertedAt: true } as const;
  }

  /**
   * The receipts of the user's debts, soft-deleted ones included.
   *
   * The table is added by hand, so the read asks the catalog first: before the migration no
   * receipt was ever recorded, so the list is empty.
   */
  async listBorrowedMoneyReceipts(userId: number, debtId?: number): Promise<BorrowedMoneyReceipt[]> {
    if (!(await this.optionalRelationExists(BORROWED_RECEIPT_TABLE, "amount"))) return [];
    const rows = await this.client.borrowedMoneyReceipt.findMany({
      omit: await this.receiptOmit(),
      where: { userId, ...(debtId === undefined ? {} : { debtId }) },
      orderBy: { id: "asc" },
    });
    return rows.map(toBorrowedMoneyReceipt).filter((row) => row.convertedAt === null);
  }

  async getBorrowedMoneyReceipt(userId: number, id: number): Promise<BorrowedMoneyReceipt | null> {
    if (!(await this.optionalRelationExists(BORROWED_RECEIPT_TABLE, "amount"))) return null;
    const row = await this.client.borrowedMoneyReceipt.findFirst({ omit: await this.receiptOmit(), where: { id, userId } });
    return row ? toBorrowedMoneyReceipt(row) : null;
  }

  async findBorrowedMoneyReceiptByRequest(userId: number, requestId: string): Promise<BorrowedMoneyReceipt | null> {
    if (!(await this.optionalRelationExists(BORROWED_RECEIPT_TABLE, "amount"))) return null;
    const row = await this.client.borrowedMoneyReceipt.findFirst({ omit: await this.receiptOmit(), where: { userId, requestId } });
    return row ? toBorrowedMoneyReceipt(row) : null;
  }

  async insertBorrowedMoneyReceipt(userId: number, receipt: NewBorrowedMoneyReceipt): Promise<number> {
    const debt = await this.client.personalDebt.findFirst({
      where: { id: receipt.debtId, userId },
      select: { id: true },
    });
    if (!debt) throw new Error(`Personal debt not found: ${receipt.debtId}`);
    if (receipt.channelId !== null) {
      const channel = await this.client.spendingChannel.findFirst({
        where: { id: receipt.channelId, userId },
        select: { id: true },
      });
      if (!channel) throw new Error(`Spending channel not found: ${receipt.channelId}`);
    }
    try {
      const row = await this.client.borrowedMoneyReceipt.create({
        data: {
          userId,
          debtId: receipt.debtId,
          transactionId: receipt.transactionId,
          channelId: receipt.channelId,
          amount: receipt.amount,
          date: receipt.date,
          note: receipt.note,
          requestId: receipt.requestId,
          deletedAt: receipt.deletedAt ?? null,
          createdAt: nowSec(),
        },
        select: { id: true },
      });
      return row.id;
    } catch (e) {
      if (isUniqueViolation(e)) throw Object.assign(new Error("receipt request already used"), { code: "P2002" });
      throw e;
    }
  }

  async updateBorrowedMoneyReceipt(
    userId: number,
    id: number,
    patch: BorrowedMoneyReceiptPatch,
  ): Promise<boolean> {
    const data: Prisma.BorrowedMoneyReceiptUncheckedUpdateManyInput = {};
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.date !== undefined) data.date = patch.date;
    if (patch.channelId !== undefined) data.channelId = patch.channelId;
    if (patch.note !== undefined) data.note = patch.note;
    if (Object.keys(data).length === 0) return true;
    const result = await this.client.borrowedMoneyReceipt.updateMany({ where: { id, userId }, data });
    return result.count > 0;
  }

  async setBorrowedMoneyReceiptDeleted(userId: number, id: number, deletedAt: number | null): Promise<boolean> {
    const result = await this.client.borrowedMoneyReceipt.updateMany({
      where: { id, userId },
      data: { deletedAt },
    });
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
      savingsChannelId: g.savingsChannelId,
      savingsConvertedAt: g.savingsConvertedAt,
    }));
  }

  async upsertGoal(userId: number, goal: GoalInput): Promise<number> {
    const data = {
      name: goal.name,
      target: goal.target,
      saved: goal.saved,
      deadline: goal.deadline,
      monthlyContribution: goal.monthlyContribution,
      savingsChannelId: goal.savingsChannelId ?? null,
      savingsConvertedAt: goal.savingsConvertedAt ?? null,
    };
    if (goal.id === undefined && goal.creationKey) {
      const row = await this.client.goal.upsert({
        where: { goal_creation_key: { userId, creationKey: goal.creationKey } },
        create: { userId, ...data, creationKey: goal.creationKey },
        update: {},
        select: { id: true },
      });
      return row.id;
    }
    if (goal.id === undefined) {
      const row = await this.client.goal.create({ data: { userId, ...data }, select: { id: true } });
      return row.id;
    }
    const result = await this.client.goal.updateMany({ where: { id: goal.id, userId }, data });
    if (result.count === 0) throw new Error(`Goal not found: ${goal.id}`);
    return goal.id;
  }

  async updateGoalSavings(
    userId: number,
    id: number,
    patch: { saved?: Piasters; savingsChannelId?: number | null; savingsConvertedAt?: number | null },
  ): Promise<boolean> {
    const data: Prisma.GoalUncheckedUpdateManyInput = {};
    if (patch.saved !== undefined) data.saved = patch.saved;
    if (patch.savingsChannelId !== undefined) data.savingsChannelId = patch.savingsChannelId;
    if (patch.savingsConvertedAt !== undefined) data.savingsConvertedAt = patch.savingsConvertedAt;
    if (Object.keys(data).length === 0) return true;
    const result = await this.client.goal.updateMany({ where: { id, userId }, data });
    return result.count > 0;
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

  async createAuthAccount(a: NewAuthAccount): Promise<AuthAccountRow> {
    const row = await this.client.authAccount.create({
      data: {
        id: a.id,
        email: a.email,
        passwordHash: a.passwordHash,
        createdAt: a.nowSec,
        updatedAt: a.nowSec,
      },
    });
    return row;
  }

  async getAuthAccountByEmail(email: string): Promise<AuthAccountRow | null> {
    return this.client.authAccount.findUnique({ where: { email } });
  }

  async getAuthAccountById(id: string): Promise<AuthAccountRow | null> {
    return this.client.authAccount.findUnique({ where: { id } });
  }

  async setAuthAccountEmailVerified(id: string, nowSec: number): Promise<void> {
    await this.client.authAccount.updateMany({
      where: { id },
      data: { emailVerifiedAt: nowSec, updatedAt: nowSec },
    });
  }

  async updateAuthAccountPassword(id: string, passwordHash: string, nowSec: number): Promise<void> {
    await this.client.authAccount.updateMany({ where: { id }, data: { passwordHash, updatedAt: nowSec } });
  }

  async insertAuthSession(row: AuthSessionRow): Promise<void> {
    await this.client.authSession.create({ data: row });
  }

  async getAuthSessionById(id: string): Promise<AuthSessionRow | null> {
    return this.client.authSession.findUnique({ where: { id } });
  }

  async getAuthSessionByTokenHash(refreshTokenHash: string): Promise<AuthSessionRow | null> {
    return this.client.authSession.findUnique({ where: { refreshTokenHash } });
  }

  async getActiveAuthSessionByFamily(familyId: string): Promise<AuthSessionRow | null> {
    return this.client.authSession.findFirst({
      where: { familyId, revokedAt: null },
      orderBy: [{ lastUsedAt: "desc" }, { createdAt: "desc" }],
    });
  }

  async revokeAuthSessionIfActive(id: string, revokedAt: number): Promise<boolean> {
    const result = await this.client.authSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt },
    });
    return result.count > 0;
  }

  async revokeAuthSessionFamily(familyId: string, revokedAt: number): Promise<number> {
    const result = await this.client.authSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt },
    });
    return result.count;
  }

  async revokeAuthAccountSessions(authAccountId: string, revokedAt: number, exceptFamilyId?: string): Promise<number> {
    const result = await this.client.authSession.updateMany({
      where: {
        authAccountId,
        revokedAt: null,
        ...(exceptFamilyId === undefined ? {} : { familyId: { not: exceptFamilyId } }),
      },
      data: { revokedAt },
    });
    return result.count;
  }

  async insertAuthToken(t: NewAuthToken): Promise<void> {
    await this.client.authToken.create({ data: t });
  }

  async findAuthTokenByHash(tokenHash: string): Promise<AuthTokenRow | null> {
    return this.client.authToken.findUnique({ where: { tokenHash } });
  }

  async consumeAuthToken(id: string, usedAt: number): Promise<boolean> {
    const result = await this.client.authToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt },
    });
    return result.count > 0;
  }

  async voidAuthTokens(authAccountId: string, purpose: AuthTokenPurposeRow, usedAt: number): Promise<number> {
    const result = await this.client.authToken.updateMany({
      where: { authAccountId, purpose, usedAt: null },
      data: { usedAt },
    });
    return result.count;
  }

  async listAuthTokenCreatedAt(authAccountId: string, purpose: AuthTokenPurposeRow, sinceSec: number): Promise<number[]> {
    const rows = await this.client.authToken.findMany({
      where: { authAccountId, purpose, createdAt: { gt: sinceSec } },
      select: { createdAt: true },
    });
    return rows.map((row) => row.createdAt);
  }

  async deleteAuthTokensCreatedBefore(cutoffSec: number): Promise<number> {
    const result = await this.client.authToken.deleteMany({ where: { createdAt: { lt: cutoffSec } } });
    return result.count;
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

function toSpendingChannel(row: {
  id: number;
  kindName: string;
  normalizedKindName: string;
  archived: boolean;
  createdAt: number;
}): SpendingChannel {
  return { id: row.id, kindName: row.kindName, normalizedKindName: row.normalizedKindName, archived: row.archived, createdAt: row.createdAt };
}

function toChannelAllocation(row: {
  sourceChannelId: number;
  channelId: number;
  mode: "percentage" | "flat_amount";
  requestedAmount: number;
  appliedAmount: number;
}): ChannelAllocationRow {
  return {
    sourceChannelId: row.sourceChannelId,
    channelId: row.channelId,
    mode: row.mode,
    requestedAmount: row.requestedAmount,
    appliedAmount: row.appliedAmount,
  };
}

function toRecurringChannelSplit(row: {
  id: number;
  sourceChannelId: number;
  mode: "percentage" | "flat_amount";
  destinations: Array<{ channelId: number; shareBasisPoints: number | null; flatAmount: number | null }>;
}): RecurringChannelSplit {
  return {
    id: row.id,
    sourceChannelId: row.sourceChannelId,
    mode: row.mode,
    destinations: row.destinations.map((destination) => ({
      channelId: destination.channelId,
      ...(destination.shareBasisPoints === null ? {} : { shareBasisPoints: destination.shareBasisPoints }),
      ...(destination.flatAmount === null ? {} : { flatAmount: destination.flatAmount }),
    })),
  };
}

function toChannelTransfer(row: {
  id: number;
  date: string;
  amount: number;
  fromChannelId: number;
  toChannelId: number;
  note: string;
  batchId: string;
  recurringKey: string | null;
  deletedAt: number | null;
  createdAt: number;
  revision: number;
}): ChannelTransfer {
  return {
    id: row.id,
    date: row.date,
    amount: row.amount,
    fromChannelId: row.fromChannelId,
    toChannelId: row.toChannelId,
    note: row.note,
    batchId: row.batchId,
    recurringKey: row.recurringKey,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    revision: row.revision,
  };
}

function toInstallmentPlan(row: {
  id: number;
  name: string;
  categoryId: number;
  monthlyAmount: number;
  frequency: string;
  anchorDay: number;
  nextDueDate: string;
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
  createdAt: number;
}): InstallmentPlan {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.categoryId,
    monthlyAmount: row.monthlyAmount,
    frequency: row.frequency as InstallmentFrequency,
    anchorDay: row.anchorDay,
    nextDueDate: row.nextDueDate,
    provider: row.provider,
    purchaseDate: row.purchaseDate,
    cashPrice: row.cashPrice,
    financedAmount: row.financedAmount,
    downPaymentAmount: row.downPaymentAmount,
    downPaymentDate: row.downPaymentDate,
    priorCount: row.priorCount,
    priorAmount: row.priorAmount,
    priorLastPaidDate: row.priorLastPaidDate,
    notes: row.notes,
    createdAt: row.createdAt,
  };
}

function toInstallmentPaymentRow(row: {
  id: number;
  scheduleId: number;
  transactionId: number;
  amount: number;
  createdAt: number;
  origin?: string;
  transaction: { date: string; deletedAt: number | null };
}): InstallmentPaymentRow {
  return {
    id: row.id,
    scheduleId: row.scheduleId,
    transactionId: row.transactionId,
    amount: row.amount,
    date: row.transaction.date,
    txnDeletedAt: row.transaction.deletedAt,
    createdAt: row.createdAt,
    // Only the origin-aware read fills it in; the ordinary reads leave it out.
    ...(row.origin === undefined ? {} : { origin: row.origin === "link" ? ("link" as const) : ("payment" as const) }),
  };
}

/** A unique violation from a raw statement: PostgreSQL says 23505. */
function pgUniqueViolation(error: unknown): boolean {
  const meta = (error as { meta?: { code?: string } } | null)?.meta;
  return meta?.code === "23505";
}

/** Builds the process-wide PostgreSQL Db. The adapter uses the pooled DATABASE_URL. */
export function createPrismaDb(connectionString?: string): PrismaDb {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required to connect the backend to PostgreSQL");
  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaDb(new PrismaClient({ adapter }));
}

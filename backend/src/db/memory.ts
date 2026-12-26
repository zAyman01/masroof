import type { Nature, Piasters, Txn } from "@masroof/domain/types";
import { MemoryTelegramStore } from "../telegram/memory-store";
import { MemoryPersonalMemoryStore } from "../personal-memory/memory-store";
import { SEED_CATEGORIES } from "./categories";
import type {
  Db,
  AuthAccountRow,
  AuthSessionRow,
  AuthTokenPurpose,
  AuthTokenRow,
  NewAuthAccount,
  NewAuthToken,
  Evidence,
  FindingStateInput,
  FindingStateRow,
  FixedItem,
  FixedItemInput,
  FixedItemRetirement,
  InstallmentCancellation,
  InstallmentPlan,
  InstallmentPaymentOrigin,
  InstallmentPaymentRow,
  InstallmentPlanPatch,
  InstallmentSettlement,
  InstallmentSettlementAllocation,
  NewInstallmentCancellation,
  NewInstallmentPayment,
  NewInstallmentPlan,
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
  PersonalDebtRepaymentOrigin,
  PersonalDebtRepaymentRow,
  PersonalDebtSchedule,
  PersonalDebtScheduleRow,
  ScheduledInstallment,
  ScheduledInstallmentRow,
  Goal,
  GoalInput,
  LedgerTotals,
  NewEvidence,
  NewTarget,
  NewTxn,
  NewUser,
  NewCategory,
  CategoryPatch,
  CategoryRow,
  ChannelTransfer,
  ChannelTransferPatch,
  NewChannelTransfer,
  ChannelAllocationRow,
  ChannelOpeningEntry,
  NewChannelOpeningEntry,
  RecurringChannelSplit,
  SpendingChannel,
  RecentTxnRow,
  TableName,
  Target,
  TxnCursor,
  TxnPage,
  TxnPatch,
  UpdateUser,
  User,
} from "./types";

type UserRow = User & { createdAt: number; authAccountId: string | null };
type TxnRow = NewTxn & {
  userId: number;
  id: number;
  batchId: string;
  batchIndex: number;
  deletedAt: number | null;
  createdAt: number;
  revision: number;
};
type MerchantMemoryRow = { userId: number; merchantNorm: string; categoryId: number };
type FindingStateRowFull = FindingStateRow & { userId: number };
type FeedbackRow = { userId: number; findingType: string; notHelpfulCount: number };
type TargetRow = Target & { userId: number };
type CounterRow = { key: string; count: number; expiresAt: number };

type Data = {
  assistantConfirmations: { userId: number; key: string; digest: string }[];
  users: UserRow[];
  categories: CategoryRow[];
  fixedItems: (FixedItem & { userId: number })[];
  fixedItemRetirements: (NewFixedItemRetirement & { id: number; userId: number; createdAt: number })[];
  gameyas: (Gameya & { userId: number })[];
  payouts: (GameyaPayout & { userId: number })[];
  borrowedMoneyReceipts: (NewBorrowedMoneyReceipt & { id: number; userId: number; createdAt: number })[];
  installmentPlans: (InstallmentPlan & { userId: number })[];
  scheduledInstallments: ScheduledInstallment[];
  installmentPayments: (NewInstallmentPayment & { id: number; createdAt: number })[];
  installmentCancellations: (InstallmentCancellation & { userId: number })[];
  installmentSettlements: (Omit<InstallmentSettlement, "date" | "txnDeletedAt"> & { userId: number })[];
  installmentSettlementAllocations: (NewInstallmentSettlementAllocation & { id: number })[];
  personalDebts: (PersonalDebt & { userId: number })[];
  personalDebtRepayments: (NewPersonalDebtRepayment & { id: number; createdAt: number })[];
  personalDebtSchedules: (NewPersonalDebtSchedule & { id: number; userId: number; createdAt: number })[];
  personalDebtScheduleRows: (NewPersonalDebtScheduleRow & { id: number; scheduleId: number; userId: number; createdAt: number })[];
  transactions: TxnRow[];
  spendingChannels: (SpendingChannel & { userId: number })[];
  channelTransfers: (ChannelTransfer & { userId: number })[];
  recurringChannelSplits: (RecurringChannelSplit & { userId: number; createdAt: number })[];
  channelAllocations: (ChannelAllocationRow & { userId: number; payCycleStart: string })[];
  channelOpenings: (ChannelOpeningEntry & { userId: number })[];
  transactionEvidence: Evidence[];
  usageCounters: CounterRow[];
  merchantMemory: MerchantMemoryRow[];
  goals: (Goal & { userId: number; creationKey?: string })[];
  targets: TargetRow[];
  findingState: FindingStateRowFull[];
  findingFeedback: FeedbackRow[];
  authAccounts: AuthAccountRow[];
  authSessions: AuthSessionRow[];
  authTokens: AuthTokenRow[];
};

const clone = <T>(value: T): T => structuredClone(value);
const nowSec = () => Math.floor(Date.now() / 1000);
const nextId = (rows: { id: number }[]) => rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;

/** Deterministic, file-free Db used by unit tests and local eval scripts. */
export class MemoryDb implements Db {
  readonly telegramStore = new MemoryTelegramStore();
  readonly personalMemoryStore = new MemoryPersonalMemoryStore(async (userId, rawId) => {
    if (!/^\d{1,10}$/.test(rawId) || Number(rawId) <= 0) return false;
    const id = Number(rawId);
    return !!(await this.telegramStore.getConversation(userId, "web", id)) ||
      !!(await this.telegramStore.getConversation(userId, "telegram", id));
  });
  private data: Data = {
    users: [],
    categories: [],
    fixedItems: [],
    fixedItemRetirements: [],
    gameyas: [],
    payouts: [],
    borrowedMoneyReceipts: [],
    installmentPlans: [],
    scheduledInstallments: [],
    installmentPayments: [],
    installmentCancellations: [],
    installmentSettlements: [],
    installmentSettlementAllocations: [],
    personalDebts: [],
    personalDebtRepayments: [],
    personalDebtSchedules: [],
    personalDebtScheduleRows: [],
    assistantConfirmations: [],
    transactions: [],
    spendingChannels: [],
    channelTransfers: [],
    recurringChannelSplits: [],
    channelAllocations: [],
    channelOpenings: [],
    transactionEvidence: [],
    usageCounters: [],
    merchantMemory: [],
    goals: [],
    targets: [],
    findingState: [],
    findingFeedback: [],
    authAccounts: [],
    authSessions: [],
    authTokens: [],
  };

  async getAssistantConfirmation(userId: number, key: string): Promise<string | null> {
    return this.data.assistantConfirmations.find((r) => r.userId === userId && r.key === key)?.digest ?? null;
  }

  async insertAssistantConfirmation(userId: number, key: string, digest: string): Promise<void> {
    if (await this.getAssistantConfirmation(userId, key)) throw new Error("Duplicate confirmation");
    this.data.assistantConfirmations.push({ userId, key, digest });
  }

  async lockUserForChannelMutation(): Promise<void> {
    // runChannelLedgerTransaction serializes users in-process; PostgreSQL also takes a DB lock.
  }

  async transaction<T>(fn: (tx: Db) => Promise<T> | T): Promise<T> {
    const before = clone(this.data);
    const memoryBefore = this.personalMemoryStore.snapshot();
    const conversationsBefore = this.telegramStore.snapshot();
    try {
      const result = await fn(this);
      return await result;
    } catch (e) {
      this.data = before;
      this.personalMemoryStore.restore(memoryBefore);
      this.telegramStore.restore(conversationsBefore);
      throw e;
    }
  }

  async seedCategories(): Promise<void> {
    const seen = new Set(this.data.categories.filter((c) => c.userId === null).map((c) => c.key));
    for (const c of SEED_CATEGORIES) {
      if (!seen.has(c.key)) this.data.categories.push({ ...c, id: nextId(this.data.categories), userId: null, archived: false });
    }
  }

  async listCategories(userId?: number | null): Promise<CategoryRow[]> {
    const rows = this.data.categories.filter((c) => c.userId === null || (userId !== null && userId !== undefined && c.userId === userId));
    return clone([...rows].sort((a, b) => a.id - b.id));
  }

  async categoryIdByKey(key: string): Promise<number | null> {
    return this.data.categories.find((c) => c.key === key)?.id ?? null;
  }

  async getCategory(id: number): Promise<CategoryRow | null> {
    const row = this.data.categories.find((c) => c.id === id);
    return row ? clone(row) : null;
  }

  async createCategory(category: NewCategory): Promise<CategoryRow> {
    const row: CategoryRow = {
      ...category,
      id: nextId(this.data.categories),
      essential: false,
      archived: false,
    };
    this.data.categories.push(row);
    return clone(row);
  }

  async updateCategory(userId: number, id: number, patch: CategoryPatch): Promise<CategoryRow | null> {
    const row = this.data.categories.find((c) => c.id === id && c.userId === userId);
    if (!row) return null;
    Object.assign(row, patch);
    return clone(row);
  }

  async pinCategoryNature(userId: number, categoryId: number, nature: Nature): Promise<number> {
    let pinned = 0;
    for (const txn of this.data.transactions) {
      if (txn.userId !== userId || txn.categoryId !== categoryId || txn.natureOverride != null) continue;
      txn.natureOverride = nature;
      pinned += 1;
    }
    return pinned;
  }

  async createUser(u: NewUser): Promise<number> {
    const id = nextId(this.data.users);
    this.data.users.push({
      ...u,
      incomeReceivingChannelId: u.incomeReceivingChannelId ?? null,
      lastSpendingChannelId: u.lastSpendingChannelId ?? null,
      legacyGoalsConvertedAt: u.legacyGoalsConvertedAt ?? null,
      id,
      createdAt: nowSec(),
      authAccountId: null,
    });
    return id;
  }

  async userIdByAuthAccountId(authAccountId: string): Promise<number | null> {
    return this.data.users.find((u) => u.authAccountId === authAccountId)?.id ?? null;
  }

  async createUserForAuthAccount(authAccountId: string, u: NewUser): Promise<number> {
    // No await between the check and the push, so concurrent calls cannot both insert.
    const existing = this.data.users.find((x) => x.authAccountId === authAccountId);
    if (existing) return existing.id;
    const id = nextId(this.data.users);
    this.data.users.push({
      ...u,
      incomeReceivingChannelId: u.incomeReceivingChannelId ?? null,
      lastSpendingChannelId: u.lastSpendingChannelId ?? null,
      legacyGoalsConvertedAt: u.legacyGoalsConvertedAt ?? null,
      id,
      createdAt: nowSec(),
      authAccountId,
    });
    return id;
  }

  async getUser(id: number): Promise<User | null> {
    const row = this.data.users.find((u) => u.id === id);
    return row
      ? clone({
          id: row.id,
          name: row.name,
          language: row.language,
          salary: row.salary,
          ...(row.incomePlan && { incomePlan: row.incomePlan }),
          payDay: row.payDay,
          incomeReceivingChannelId: row.incomeReceivingChannelId ?? null,
          lastSpendingChannelId: row.lastSpendingChannelId ?? null,
          legacyGoalsConvertedAt: row.legacyGoalsConvertedAt ?? null,
        })
      : null;
  }

  async updateUser(id: number, u: UpdateUser): Promise<number> {
    const row = this.data.users.find((x) => x.id === id);
    if (!row) return 0;
    Object.assign(row, u);
    return 1;
  }

  async close(): Promise<void> {
    // Nothing to release.
  }

  async txnExists(userId: number, id: number): Promise<boolean> {
    return this.data.transactions.some((t) => t.id === id && t.userId === userId);
  }

  async batchExists(userId: number, batchId: string): Promise<boolean> {
    return this.data.transactions.some((t) => t.userId === userId && t.batchId === batchId);
  }

  async listTxns(userId: number, from: string, to: string): Promise<Txn[]> {
    return this.data.transactions
      .filter((t) => t.userId === userId && t.deletedAt === null && t.date >= from && t.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
      .map((t) => {
        const cat = this.data.categories.find((c) => c.id === t.categoryId)!;
        return {
          id: t.id,
          date: t.date,
          amount: t.amount,
          type: t.type,
          categoryId: t.categoryId,
          spendingChannelId: t.spendingChannelId ?? null,
          merchantNorm: t.merchantNorm,
          note: t.note,
          nature: (t.natureOverride ?? cat.nature) as Nature,
          essential: cat.essential,
          source: t.source,
        };
      });
  }

  async listTxnsByIds(userId: number, ids: number[]): Promise<Txn[]> {
    if (ids.length === 0) return [];
    return this.data.transactions
      .filter((t) => t.userId === userId && t.deletedAt === null && ids.includes(t.id))
      .map((t) => this.toTxn(t));
  }

  async listTxnsPage(
    userId: number,
    from: string,
    to: string,
    page: { limit: number; cursor?: TxnCursor | null; categoryId?: number },
  ): Promise<TxnPage> {
    const cursor = page.cursor ?? null;
    const all = this.data.transactions
      .filter(
        (t) =>
          t.userId === userId &&
          t.deletedAt === null &&
          t.date >= from &&
          t.date <= to &&
          (page.categoryId === undefined || t.categoryId === page.categoryId),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    const after = cursor
      ? all.filter((t) => t.date < cursor.date || (t.date === cursor.date && t.id < cursor.id))
      : all;
    const visible = after.slice(0, page.limit);
    const last = visible[visible.length - 1];
    return {
      rows: visible.map((t) => this.toTxn(t)),
      nextCursor: after.length > page.limit && last ? { date: last.date, id: last.id } : null,
    };
  }

  async ledgerTotals(userId: number, from: string, to: string, categoryId?: number): Promise<LedgerTotals> {
    const years = new Map<string, { count: number; spent: number; income: number }>();
    const months = new Map<string, { count: number; spent: number; income: number }>();
    for (const t of this.data.transactions) {
      if (t.userId !== userId || t.deletedAt !== null) continue;
      if (t.date < from || t.date > to) continue;
      if (categoryId !== undefined && t.categoryId !== categoryId) continue;
      const year = t.date.slice(0, 4);
      const month = t.date.slice(5, 7);
      const yearEntry = years.get(year) ?? { count: 0, spent: 0, income: 0 };
      const monthEntry = months.get(month) ?? { count: 0, spent: 0, income: 0 };
      for (const entry of [yearEntry, monthEntry]) {
        entry.count += 1;
        if (t.type === "income") entry.income += t.amount;
        else entry.spent += t.amount;
      }
      years.set(year, yearEntry);
      months.set(month, monthEntry);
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

  async getTxn(userId: number, id: number): Promise<Txn | null> {
    const row = this.data.transactions.find((t) => t.userId === userId && t.id === id && t.deletedAt === null);
    return row ? this.toTxn(row) : null;
  }

  private toTxn(t: TxnRow): Txn {
    const cat = this.data.categories.find((c) => c.id === t.categoryId)!;
    return {
      id: t.id,
      date: t.date,
      amount: t.amount,
      type: t.type,
      categoryId: t.categoryId,
      spendingChannelId: t.spendingChannelId ?? null,
      merchantNorm: t.merchantNorm,
      note: t.note,
      nature: (t.natureOverride ?? cat.nature) as Nature,
      essential: cat.essential,
      source: t.source,
    };
  }

  async listRecentTxns(userId: number, sinceMs: number): Promise<RecentTxnRow[]> {
    const sinceSec = Math.floor(sinceMs / 1000);
    return this.data.transactions
      .filter((t) => t.userId === userId && t.deletedAt === null && t.createdAt >= sinceSec)
      .sort((a, b) => a.createdAt - b.createdAt || a.id - b.id)
      .map((t) => ({
        amount: t.amount as Piasters,
        categoryKey: this.data.categories.find((c) => c.id === t.categoryId)!.key,
        createdAtMs: t.createdAt * 1000,
      }));
  }

  async insertTxns(userId: number, batchId: string, rows: NewTxn[]): Promise<number[]> {
    const existing = this.data.transactions
      .filter((t) => t.userId === userId && t.batchId === batchId)
      .sort((a, b) => a.batchIndex - b.batchIndex);
    if (existing.length > 0) return existing.map((t) => t.id);
    const createdAt = nowSec();
    return rows.map((t, i) => {
      const id = nextId(this.data.transactions);
      this.data.transactions.push({
        ...clone(t),
        spendingChannelId: t.spendingChannelId ?? null,
        userId,
        id,
        batchId,
        batchIndex: i,
        deletedAt: null,
        createdAt,
        revision: 1,
      });
      return id;
    });
  }

  async softDeleteTxn(userId: number, id: number): Promise<void> {
    const row = this.data.transactions.find((t) => t.id === id && t.userId === userId && t.deletedAt === null);
    if (row) {
      row.deletedAt = nowSec();
      row.revision = (row.revision ?? 0) + 1;
    }
  }

  async updateTxn(userId: number, id: number, patch: TxnPatch): Promise<boolean> {
    const row = this.data.transactions.find((t) => t.id === id && t.userId === userId && t.deletedAt === null);
    if (!row) return false;
    if (patch.date !== undefined) row.date = patch.date;
    if (patch.amount !== undefined) row.amount = patch.amount;
    if (patch.type !== undefined) row.type = patch.type;
    if (patch.categoryId !== undefined) row.categoryId = patch.categoryId;
    if (patch.spendingChannelId !== undefined) row.spendingChannelId = patch.spendingChannelId;
    if (patch.merchantNorm !== undefined) row.merchantNorm = patch.merchantNorm;
    if (patch.note !== undefined) row.note = patch.note;
    row.revision = (row.revision ?? 0) + 1;
    return true;
  }

  async restoreTxn(userId: number, id: number): Promise<void> {
    if (this.data.borrowedMoneyReceipts.some((r) => r.userId === userId && r.transactionId === id && r.convertedAt == null)) {
      throw new Error("deposit belongs to a debt receipt");
    }
    const row = this.data.transactions.find((t) => t.id === id && t.userId === userId);
    if (row?.deletedAt !== null && row?.deletedAt !== undefined) {
      row.deletedAt = null;
      row.revision = (row.revision ?? 0) + 1;
    }
  }

  async getTxnChannelState(userId: number, id: number) {

    const row = this.data.transactions.find((t) => t.id === id && t.userId === userId);
    return row
      ? clone({
          id: row.id,
          date: row.date,
          amount: row.amount,
          type: row.type,
          spendingChannelId: row.spendingChannelId ?? null,
          deletedAt: row.deletedAt,
          revision: row.revision ?? 1,
        })
      : null;
  }

  async listSpendingChannels(userId: number, includeArchived = false): Promise<SpendingChannel[]> {
    return clone(
      this.data.spendingChannels
        .filter((channel) => channel.userId === userId && (includeArchived || !channel.archived))
        .sort((a, b) => a.id - b.id)
        .map(({ userId: _userId, ...channel }) => channel),
    );
  }

  async findSpendingChannel(userId: number, id: number): Promise<SpendingChannel | null> {
    const row = this.data.spendingChannels.find((channel) => channel.userId === userId && channel.id === id);
    if (!row) return null;
    const { userId: _userId, ...channel } = row;
    return clone(channel);
  }

  async createSpendingChannel(userId: number, kindName: string, normalizedKindName: string): Promise<SpendingChannel> {
    const id = nextId(this.data.spendingChannels);
    const channel = { id, userId, kindName, normalizedKindName, archived: false, createdAt: nowSec() };
    this.data.spendingChannels.push(channel);
    const { userId: _userId, ...created } = channel;
    return clone(created);
  }

  async renameSpendingChannel(userId: number, id: number, kindName: string, normalizedKindName: string): Promise<boolean> {
    const row = this.data.spendingChannels.find((channel) => channel.userId === userId && channel.id === id);
    if (!row) return false;
    row.kindName = kindName;
    row.normalizedKindName = normalizedKindName;
    return true;
  }

  async setSpendingChannelArchived(userId: number, id: number, archived: boolean): Promise<boolean> {
    const row = this.data.spendingChannels.find((channel) => channel.userId === userId && channel.id === id);
    if (!row) return false;
    row.archived = archived;
    return true;
  }

  async removeSpendingChannel(userId: number, id: number): Promise<boolean> {
    const before = this.data.spendingChannels.length;
    this.data.spendingChannels = this.data.spendingChannels.filter((channel) => !(channel.userId === userId && channel.id === id));
    return this.data.spendingChannels.length < before;
  }

  async spendingChannelReferences(userId: number, id: number): Promise<number> {
    const incomeReceivingReferences = this.data.users.filter((user) => user.id === userId && user.incomeReceivingChannelId === id).length;
    const transactionReferences = this.data.transactions.filter((t) => t.userId === userId && t.spendingChannelId === id).length;
    const transferReferences = this.data.channelTransfers.filter(
      (t) => t.userId === userId && (t.fromChannelId === id || t.toChannelId === id),
    ).length;
    const recurringReferences = this.data.recurringChannelSplits.filter(
      (split) => split.userId === userId && (split.sourceChannelId === id || split.destinations.some((destination) => destination.channelId === id)),
    ).length;
    const allocationReferences = this.data.channelAllocations.filter(
      (row) => row.userId === userId && (row.sourceChannelId === id || row.channelId === id),
    ).length;
    const goalReferences = this.data.goals.filter((goal) => goal.userId === userId && goal.savingsChannelId === id).length;
    const openingReferences = this.data.channelOpenings.filter((entry) => entry.userId === userId && entry.channelId === id).length;
    const receiptReferences = this.data.borrowedMoneyReceipts.filter((receipt) => receipt.userId === userId && receipt.channelId === id).length;
    return incomeReceivingReferences + transactionReferences + transferReferences + recurringReferences + allocationReferences + goalReferences + openingReferences + receiptReferences +
      this.data.payouts.filter(p => p.userId === userId && p.spendingChannelId === id).length;
  }

  async listChannelTransfers(userId: number, from: string, to: string): Promise<ChannelTransfer[]> {
    return clone(
      this.data.channelTransfers
        .filter((t) => t.userId === userId && t.deletedAt === null && t.date >= from && t.date <= to)
        .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
        .map(({ userId: _userId, ...transfer }) => transfer),
    );
  }

  async getChannelTransfer(userId: number, id: number): Promise<ChannelTransfer | null> {
    const row = this.data.channelTransfers.find((t) => t.userId === userId && t.id === id);
    if (!row) return null;
    const { userId: _userId, ...transfer } = row;
    return clone(transfer);
  }

  async findChannelTransferByBatch(userId: number, batchId: string): Promise<ChannelTransfer | null> {
    const row = this.data.channelTransfers.find((t) => t.userId === userId && t.batchId === batchId);
    if (!row) return null;
    const { userId: _userId, ...result } = row;
    return clone(result);
  }

  async findChannelTransferByRecurringKey(userId: number, recurringKey: string): Promise<ChannelTransfer | null> {
    const row = this.data.channelTransfers.find((t) => t.userId === userId && t.recurringKey === recurringKey);
    if (!row) return null;
    const { userId: _userId, ...result } = row;
    return clone(result);
  }

  async insertChannelTransfer(userId: number, transfer: NewChannelTransfer): Promise<number> {
    const id = nextId(this.data.channelTransfers);
    this.data.channelTransfers.push({
      id,
      userId,
      date: transfer.date,
      amount: transfer.amount,
      fromChannelId: transfer.fromChannelId,
      toChannelId: transfer.toChannelId,
      note: transfer.note ?? "",
      batchId: transfer.batchId,
      recurringKey: transfer.recurringKey ?? null,
      deletedAt: null,
      createdAt: nowSec(),
      revision: 1,
    });
    return id;
  }

  async updateChannelTransfer(userId: number, id: number, patch: ChannelTransferPatch): Promise<boolean> {
    const row = this.data.channelTransfers.find((t) => t.userId === userId && t.id === id && t.deletedAt === null);
    if (!row) return false;
    if (patch.date !== undefined) row.date = patch.date;
    if (patch.amount !== undefined) row.amount = patch.amount;
    if (patch.fromChannelId !== undefined) row.fromChannelId = patch.fromChannelId;
    if (patch.toChannelId !== undefined) row.toChannelId = patch.toChannelId;
    if (patch.note !== undefined) row.note = patch.note;
    row.revision = (row.revision ?? 0) + 1;
    return true;
  }

  async softDeleteChannelTransfer(userId: number, id: number): Promise<void> {
    const row = this.data.channelTransfers.find((t) => t.userId === userId && t.id === id && t.deletedAt === null);
    if (row) {
      row.deletedAt = nowSec();
      row.revision = (row.revision ?? 0) + 1;
    }
  }

  async restoreChannelTransfer(userId: number, id: number): Promise<void> {
    const row = this.data.channelTransfers.find((t) => t.userId === userId && t.id === id);
    if (row?.deletedAt !== null && row?.deletedAt !== undefined) {
      row.deletedAt = null;
      row.revision = (row.revision ?? 0) + 1;
    }
  }

  async listRecurringChannelSplits(userId: number): Promise<RecurringChannelSplit[]> {
    return clone(this.data.recurringChannelSplits.filter((split) => split.userId === userId).sort((a, b) => a.id - b.id)).map(
      ({ userId: _userId, createdAt: _createdAt, ...split }) => split,
    );
  }

  async getRecurringChannelSplit(userId: number, sourceChannelId: number): Promise<RecurringChannelSplit | null> {
    const row = this.data.recurringChannelSplits.find((split) => split.userId === userId && split.sourceChannelId === sourceChannelId);
    if (!row) return null;
    const { userId: _userId, createdAt: _createdAt, ...split } = clone(row);
    return split;
  }

  async upsertRecurringChannelSplit(userId: number, split: Omit<RecurringChannelSplit, "id">): Promise<RecurringChannelSplit> {
    const existing = this.data.recurringChannelSplits.find((row) => row.userId === userId && row.sourceChannelId === split.sourceChannelId);
    if (existing) {
      existing.mode = split.mode;
      existing.destinations = clone(split.destinations);
      const { userId: _userId, createdAt: _createdAt, ...result } = existing;
      return clone(result);
    }

    const id = nextId(this.data.recurringChannelSplits);
    const created = { id, userId, ...clone(split), createdAt: nowSec() };
    this.data.recurringChannelSplits.push(created);
    const { userId: _userId, createdAt: _createdAt, ...result } = created;
    return clone(result);
  }

  async deleteRecurringChannelSplit(userId: number, sourceChannelId: number): Promise<boolean> {
    const before = this.data.recurringChannelSplits.length;
    this.data.recurringChannelSplits = this.data.recurringChannelSplits.filter(
      (split) => !(split.userId === userId && split.sourceChannelId === sourceChannelId),
    );
    return this.data.recurringChannelSplits.length < before;
  }

  async listChannelAllocations(userId: number, payCycleStart: string): Promise<ChannelAllocationRow[]> {
    return clone(
      this.data.channelAllocations
        .filter((row) => row.userId === userId && row.payCycleStart === payCycleStart)
        .sort((a, b) => a.channelId - b.channelId)
        .map(({ userId: _userId, payCycleStart: _payCycleStart, ...row }) => row),
    );
  }

  async listAllChannelAllocations(userId: number): Promise<Array<ChannelAllocationRow & { payCycleStart: string }>> {
    return clone(
      this.data.channelAllocations
        .filter((row) => row.userId === userId)
        .sort((a, b) => a.payCycleStart.localeCompare(b.payCycleStart) || a.channelId - b.channelId)
        .map(({ userId: _userId, ...row }) => row),
    );
  }

  async replaceChannelAllocations(userId: number, payCycleStart: string, rows: ChannelAllocationRow[]): Promise<void> {
    this.data.channelAllocations = this.data.channelAllocations.filter(
      (row) => !(row.userId === userId && row.payCycleStart === payCycleStart),
    );
    for (const row of rows) this.data.channelAllocations.push({ ...clone(row), userId, payCycleStart });
  }

  async listChannelOpenings(userId: number): Promise<ChannelOpeningEntry[]> {
    return clone(
      this.data.channelOpenings
        .filter((entry) => entry.userId === userId)
        .sort((a, b) => a.id - b.id)
        .map(({ userId: _userId, ...entry }) => entry),
    );
  }

  async insertChannelOpeningEntry(userId: number, entry: NewChannelOpeningEntry): Promise<number> {
    const id = nextId(this.data.channelOpenings);
    this.data.channelOpenings.push({ id, userId, ...clone(entry), createdAt: nowSec() });
    return id;
  }

  async insertEvidence(userId: number, rows: NewEvidence[]): Promise<Evidence[]> {
    return rows.map((r) => {
      const id = nextId(this.data.transactionEvidence);
      const evidence: Evidence = { id, userId, transactionId: null, ...clone(r), createdAt: nowSec() };
      this.data.transactionEvidence.push(evidence);
      return clone(evidence);
    });
  }

  async deletePendingEvidence(userId: number, ids: number[]): Promise<void> {
    const removed = new Set(ids);
    this.data.transactionEvidence = this.data.transactionEvidence.filter(
      (evidence) => evidence.userId !== userId || evidence.transactionId !== null || !removed.has(evidence.id),
    );
  }

  async getEvidence(userId: number, ids: number[]): Promise<Evidence[]> {
    const wanted = new Set(ids);
    return clone(this.data.transactionEvidence.filter((e) => e.userId === userId && wanted.has(e.id)));
  }

  async listEvidenceForTxns(userId: number, txnIds: number[]): Promise<Evidence[]> {
    const wanted = new Set(txnIds);
    return clone(
      this.data.transactionEvidence.filter(
        (e) => e.userId === userId && e.transactionId !== null && wanted.has(e.transactionId),
      ),
    );
  }

  async sumEvidenceBytes(userId: number): Promise<number> {
    return this.data.transactionEvidence
      .filter((e) => e.userId === userId)
      .reduce((total, e) => total + e.sizeBytes, 0);
  }

  async deleteExpiredCounters(beforeSec: number): Promise<number> {
    const before = this.data.usageCounters.length;
    this.data.usageCounters = this.data.usageCounters.filter((c) => c.expiresAt >= beforeSec);
    return before - this.data.usageCounters.length;
  }

  // The pending drafts and the Telegram tables live behind the TelegramStore seam in the memory
  // database, so there is nothing for the sweep to remove here.
  async deleteExpiredPendingDrafts(): Promise<number> {
    return 0;
  }

  async deleteExpiredTelegramLinkTokens(): Promise<number> {
    return 0;
  }

  async deleteOldTelegramMediaGroups(): Promise<number> {
    return 0;
  }

  async deleteOldTelegramUpdates(): Promise<number> {
    return 0;
  }

  async attachEvidence(userId: number, txnIds: number[], evidenceIds: number[]): Promise<void> {
    const wanted = new Set(evidenceIds);
    const pending = this.data.transactionEvidence.filter(
      (e) => e.userId === userId && e.transactionId === null && wanted.has(e.id),
    );
    if (pending.length === 0) return;
    const txnIdsOwned = txnIds.filter((id) => this.data.transactions.some((t) => t.id === id && t.userId === userId));
    const createdAt = nowSec();
    for (const p of pending) {
      for (const transactionId of txnIdsOwned) {
        const exists = this.data.transactionEvidence.some(
          (e) => e.transactionId === transactionId && e.storagePath === p.storagePath,
        );
        if (exists) continue;
        this.data.transactionEvidence.push({
          id: nextId(this.data.transactionEvidence),
          userId,
          transactionId,
          storagePath: p.storagePath,
          mimeType: p.mimeType,
          sizeBytes: p.sizeBytes,
          createdAt,
        });
      }
    }
    const pendingIds = new Set(pending.map((p) => p.id));
    this.data.transactionEvidence = this.data.transactionEvidence.filter((e) => !pendingIds.has(e.id));
  }

  async bumpCounter(key: string, expiresAt: number): Promise<number> {
    // Keys already encode their window, so a hit is always the current window; expiry is only
    // for cleanup. Comparing against the wall clock here would make injected test clocks reset
    // valid counters.
    const row = this.data.usageCounters.find((c) => c.key === key);
    if (row) {
      row.count += 1;
      row.expiresAt = Math.max(row.expiresAt, expiresAt);
      return row.count;
    }
    this.data.usageCounters.push({ key, count: 1, expiresAt });
    return 1;
  }

  async bumpCounterBy(key: string, delta: number, expiresAt: number): Promise<number> {
    const row = this.data.usageCounters.find((c) => c.key === key);
    if (row) {
      row.count += delta;
      row.expiresAt = Math.max(row.expiresAt, expiresAt);
      return row.count;
    }
    this.data.usageCounters.push({ key, count: delta, expiresAt });
    return delta;
  }

  async getCounter(key: string): Promise<number> {
    return this.data.usageCounters.find((c) => c.key === key)?.count ?? 0;
  }

  async listFixedItems(userId: number): Promise<FixedItem[]> {
    return clone(this.data.fixedItems.filter((f) => f.userId === userId).sort((a, b) => a.id - b.id)).map(
      ({ userId: _userId, ...f }) => f,
    );
  }

  async upsertFixedItem(userId: number, item: FixedItemInput): Promise<number> {
    if (item.id === undefined) {
      const id = nextId(this.data.fixedItems);
      this.data.fixedItems.push({ userId, id, name: item.name, categoryId: item.categoryId, expectedAmount: item.expectedAmount });
      return id;
    }
    const row = this.data.fixedItems.find((f) => f.id === item.id && f.userId === userId);
    if (!row) throw new Error(`Fixed item not found: ${item.id}`);
    row.name = item.name;
    row.categoryId = item.categoryId;
    row.expectedAmount = item.expectedAmount;
    return item.id;
  }

  async deleteFixedItem(userId: number, id: number): Promise<boolean> {
    const before = this.data.fixedItems.length;
    this.data.fixedItems = this.data.fixedItems.filter((f) => !(f.id === id && f.userId === userId));
    return this.data.fixedItems.length < before;
  }

  async listFixedItemRetirements(userId: number): Promise<FixedItemRetirement[]> {
    const rows = this.data.fixedItemRetirements
      .filter((row) => row.userId === userId)
      .sort((a, b) => a.id - b.id)
      .map(({ userId: _userId, ...row }) => row);
    return clone(rows);
  }

  async findFixedItemRetirementByRequest(userId: number, requestId: string): Promise<FixedItemRetirement | null> {
    const row = this.data.fixedItemRetirements.find((candidate) => candidate.userId === userId && candidate.requestId === requestId);
    if (!row) return null;
    const { userId: _userId, ...rest } = row;
    return clone(rest);
  }

  async insertFixedItemRetirement(userId: number, row: NewFixedItemRetirement): Promise<number> {
    if (this.data.fixedItemRetirements.some((candidate) => candidate.userId === userId && candidate.requestId === row.requestId)) {
      throw Object.assign(new Error("request already used"), { code: "P2002" });
    }
    const id = nextId(this.data.fixedItemRetirements);
    this.data.fixedItemRetirements.push({ ...clone(row), id, userId, createdAt: nowSec() });
    return id;
  }

  async listGameyas(userId: number): Promise<Gameya[]> {
    return this.data.gameyas.filter(g => g.userId === userId).map(({ userId: _userId, ...g }) => g);
  }

  async insertGameya(userId: number, data: Gameya) {
    if (this.data.gameyas.some(g => g.planId === data.planId || (g.userId === userId && g.requestId === data.requestId))) throw new Error("Duplicate participation");
    this.data.gameyas.push({ ...data, userId });
  }

  async updateGameya(userId: number, planId: number, patch: Partial<Pick<Gameya, "expectedGross" | "completedGross">>) {
    const row = this.data.gameyas.find(g => g.userId === userId && g.planId === planId);
    if (!row) throw new Error("Unknown participation");
    Object.assign(row, patch);
  }

  async listGameyaPayouts(userId: number, planId?: number) {
    return this.data.payouts.filter(p => p.userId === userId && (planId === undefined || p.planId === planId))
      .map(({ userId: _userId, ...p }) => p);
  }

  async insertGameyaPayout(userId: number, data: Omit<GameyaPayout, "id">) {
    if (this.data.payouts.some(p => p.userId === userId && (p.requestId === data.requestId ||
        (data.withheldRowId !== null && p.withheldRowId === data.withheldRowId)))) throw new Error("Duplicate payout");
    const id = nextId(this.data.payouts);
    this.data.payouts.push({ ...data, userId, id });
    return id;
  }

  async listInstallmentPlans(userId: number): Promise<InstallmentPlan[]> {
    return clone(this.data.installmentPlans.filter((plan) => plan.userId === userId).sort((a, b) => a.id - b.id)).map(
      ({ userId: _userId, ...plan }) => plan,
    );
  }

  async getInstallmentPlan(userId: number, id: number): Promise<InstallmentPlan | null> {
    const row = this.data.installmentPlans.find((plan) => plan.userId === userId && plan.id === id);
    if (!row) return null;
    const { userId: _userId, ...plan } = row;
    return clone(plan);
  }

  async insertInstallmentPlan(userId: number, plan: NewInstallmentPlan): Promise<number> {
    const id = nextId(this.data.installmentPlans);
    this.data.installmentPlans.push({ ...clone(plan), userId, id, createdAt: nowSec() });
    return id;
  }

  async updateInstallmentPlan(userId: number, id: number, patch: InstallmentPlanPatch): Promise<boolean> {
    const row = this.data.installmentPlans.find((plan) => plan.userId === userId && plan.id === id);
    if (!row) return false;
    Object.assign(row, clone(patch));
    return true;
  }

  private ownedPlanIds(userId: number): Set<number> {
    return new Set(this.data.installmentPlans.filter((plan) => plan.userId === userId).map((plan) => plan.id));
  }

  async listScheduledInstallments(userId: number, planId?: number): Promise<ScheduledInstallment[]> {
    const owned = this.ownedPlanIds(userId);
    return clone(
      this.data.scheduledInstallments
        .filter((row) => owned.has(row.planId) && (planId === undefined || row.planId === planId))
        .sort((a, b) => a.planId - b.planId || a.sequence - b.sequence),
    );
  }

  async insertScheduledInstallments(userId: number, planId: number, rows: NewScheduledInstallment[]): Promise<void> {
    if (!this.ownedPlanIds(userId).has(planId)) throw new Error(`Installment plan not found: ${planId}`);
    for (const row of rows) {
      this.data.scheduledInstallments.push({ ...clone(row), id: nextId(this.data.scheduledInstallments), planId });
    }
  }

  async rewriteScheduledInstallments(userId: number, planId: number, rows: ScheduledInstallmentRow[]): Promise<number> {
    const owned = this.ownedPlanIds(userId);
    if (!owned.has(planId) || rows.length === 0) return 0;
    const mine = rows.filter((row) => {
      const stored = this.data.scheduledInstallments.find((candidate) => candidate.id === row.id);
      return stored !== undefined && stored.planId === planId;
    });
    if (mine.length === 0) return 0;
    // Free the display order first: the (plan, sequence) pair must stay unique.
    for (const stored of this.data.scheduledInstallments) {
      if (stored.planId === planId) stored.sequence += 1_000_000;
    }
    let updated = 0;
    for (const row of mine) {
      const stored = this.data.scheduledInstallments.find((candidate) => candidate.id === row.id);
      if (!stored) continue;
      stored.dueDate = row.dueDate;
      stored.plannedAmount = row.plannedAmount;
      stored.sequence = row.sequence;
      updated += 1;
    }
    return updated;
  }

  async deleteScheduledInstallments(userId: number, planId: number, ids: number[]): Promise<number> {
    const owned = this.ownedPlanIds(userId);
    if (!owned.has(planId) || ids.length === 0) return 0;
    // A row with a payment or a payoff allocation keeps it: only rows nothing pays can go.
    const paid = new Set(this.data.installmentPayments.map((payment) => payment.scheduleId));
    const allocated = new Set(this.data.installmentSettlementAllocations.map((allocation) => allocation.scheduleId));
    let removed = 0;
    this.data.scheduledInstallments = this.data.scheduledInstallments.filter((row) => {
      if (row.planId !== planId || !ids.includes(row.id) || paid.has(row.id) || allocated.has(row.id)) return true;
      removed += 1;
      return false;
    });
    return removed;
  }

  private paymentRow(userId: number, payment: { id: number; scheduleId: number; transactionId: number; amount: number; createdAt: number; origin?: InstallmentPaymentOrigin }, withOrigin = false): InstallmentPaymentRow | null {
    const schedule = this.data.scheduledInstallments.find((row) => row.id === payment.scheduleId);
    if (!schedule || !this.ownedPlanIds(userId).has(schedule.planId)) return null;
    const txn = this.data.transactions.find((row) => row.id === payment.transactionId && row.userId === userId);
    if (!txn) return null;
    return {
      id: payment.id,
      scheduleId: payment.scheduleId,
      transactionId: payment.transactionId,
      amount: payment.amount,
      date: txn.date,
      txnDeletedAt: txn.deletedAt,
      createdAt: payment.createdAt,
      // The ordinary reads leave the origin out: they must work before the column is there.
      ...(withOrigin ? { origin: payment.origin ?? "payment" } : {}),
    };
  }

  async listInstallmentPayments(userId: number, planId?: number): Promise<InstallmentPaymentRow[]> {
    const owned = this.ownedPlanIds(userId);
    const rows: InstallmentPaymentRow[] = [];
    for (const payment of [...this.data.installmentPayments].sort((a, b) => a.id - b.id)) {
      const schedule = this.data.scheduledInstallments.find((row) => row.id === payment.scheduleId);
      if (!schedule || !owned.has(schedule.planId)) continue;
      if (planId !== undefined && schedule.planId !== planId) continue;
      const row = this.paymentRow(userId, payment);
      if (row) rows.push(row);
    }
    return clone(rows);
  }

  async getInstallmentPayment(userId: number, id: number): Promise<InstallmentPaymentRow | null> {
    const payment = this.data.installmentPayments.find((row) => row.id === id);
    return payment ? clone(this.paymentRow(userId, payment)) : null;
  }

  async getInstallmentPaymentWithOrigin(userId: number, id: number): Promise<InstallmentPaymentRow | null> {
    const payment = this.data.installmentPayments.find((row) => row.id === id);
    return payment ? clone(this.paymentRow(userId, payment, true)) : null;
  }

  async getInstallmentPaymentByTransaction(userId: number, transactionId: number): Promise<InstallmentPaymentRow | null> {
    const payment = this.data.installmentPayments.find((row) => row.transactionId === transactionId);
    return payment ? clone(this.paymentRow(userId, payment)) : null;
  }

  /**
   * The memory database mirrors the schema, so the columns it models are there. A column it does
   * not model is reported as missing, the way a database without the migration would.
   */
  async columnExists(table: string, column: string): Promise<boolean> {
    const columns: Record<string, string[]> = {
      installment_payments: ["id", "schedule_id", "transaction_id", "amount", "origin", "created_at"],
      installment_cancellations: ["id", "user_id", "plan_id", "started_at", "ended_at", "unpaid_amount", "reason", "created_at"],
      installment_settlements: ["id", "user_id", "plan_id", "transaction_id", "amount", "created_at"],
      installment_settlement_allocations: ["id", "settlement_id", "schedule_id", "amount"],
      fixed_item_retirements: ["id", "user_id", "fixed_item_id", "name", "category_id", "expected_amount", "retired_at", "retired_from", "plan_id", "request_id", "created_at"],
      personal_debts: ["id", "user_id", "name", "original_amount", "notes", "repay_by_date", "created_at"],
      personal_debt_repayments: ["id", "debt_id", "transaction_id", "amount", "origin", "created_at"],
      personal_debt_schedules: ["id", "user_id", "debt_id", "activated_on", "baseline_link_id", "created_at"],
      personal_debt_schedule_rows: ["id", "user_id", "schedule_id", "sequence", "due_date", "planned_amount", "waived_on", "waived_at_link_id", "created_at"],
      borrowed_money_receipts: ["transaction_id", "converted_at", "id", "user_id", "debt_id", "channel_id", "amount", "date", "note", "request_id", "deleted_at", "created_at"],
    };
    return (columns[table] ?? []).includes(column);
  }

  async insertInstallmentPayment(userId: number, payment: NewInstallmentPayment): Promise<number> {
    const schedule = this.data.scheduledInstallments.find((row) => row.id === payment.scheduleId);
    if (!schedule || !this.ownedPlanIds(userId).has(schedule.planId)) throw new Error(`Scheduled installment not found: ${payment.scheduleId}`);
    if (!this.data.transactions.some((row) => row.id === payment.transactionId && row.userId === userId)) {
      throw new Error(`Transaction not found: ${payment.transactionId}`);
    }
    if (this.data.installmentPayments.some((row) => row.transactionId === payment.transactionId)) {
      throw Object.assign(new Error("transaction already linked"), { code: "P2002" });
    }
    const id = nextId(this.data.installmentPayments);
    this.data.installmentPayments.push({ ...clone(payment), origin: payment.origin ?? "payment", id, createdAt: nowSec() });
    return id;
  }

  async deleteInstallmentPayment(userId: number, id: number): Promise<boolean> {
    const owned = this.ownedPlanIds(userId);
    const payment = this.data.installmentPayments.find((row) => row.id === id);
    const schedule = payment && this.data.scheduledInstallments.find((row) => row.id === payment.scheduleId);
    if (!payment || !schedule || !owned.has(schedule.planId)) return false;
    this.data.installmentPayments = this.data.installmentPayments.filter((row) => row.id !== id);
    return true;
  }

  async updateInstallmentPaymentAmount(userId: number, id: number, amount: number): Promise<boolean> {
    const owned = this.ownedPlanIds(userId);
    const payment = this.data.installmentPayments.find((row) => row.id === id);
    const schedule = payment && this.data.scheduledInstallments.find((row) => row.id === payment.scheduleId);
    if (!payment || !schedule || !owned.has(schedule.planId)) return false;
    payment.amount = amount;
    return true;
  }

  async listInstallmentCancellations(userId: number, planId?: number): Promise<InstallmentCancellation[]> {
    const rows = this.data.installmentCancellations
      .filter((row) => row.userId === userId && (planId === undefined || row.planId === planId))
      .sort((a, b) => a.id - b.id);
    return clone(rows.map(({ userId: _userId, ...row }) => row));
  }

  async insertInstallmentCancellation(userId: number, row: NewInstallmentCancellation): Promise<number> {
    if (!this.ownedPlanIds(userId).has(row.planId)) throw new Error(`Installment plan not found: ${row.planId}`);
    const id = nextId(this.data.installmentCancellations);
    this.data.installmentCancellations.push({ ...clone(row), userId, id, createdAt: nowSec() });
    return id;
  }

  async closeInstallmentCancellation(userId: number, planId: number, endedAt: string): Promise<boolean> {
    const row = this.data.installmentCancellations.find(
      (candidate) => candidate.userId === userId && candidate.planId === planId && candidate.endedAt === null,
    );
    if (!row) return false;
    row.endedAt = endedAt;
    return true;
  }

  private settlementRow(userId: number, settlement: { id: number; planId: number; transactionId: number; amount: number; createdAt: number }): InstallmentSettlement | null {
    if (!this.ownedPlanIds(userId).has(settlement.planId)) return null;
    const txn = this.data.transactions.find((row) => row.id === settlement.transactionId && row.userId === userId);
    if (!txn) return null;
    return {
      id: settlement.id,
      planId: settlement.planId,
      transactionId: settlement.transactionId,
      amount: settlement.amount,
      date: txn.date,
      txnDeletedAt: txn.deletedAt,
      createdAt: settlement.createdAt,
    };
  }

  async listInstallmentSettlements(userId: number, planId?: number): Promise<InstallmentSettlement[]> {
    const rows: InstallmentSettlement[] = [];
    for (const settlement of [...this.data.installmentSettlements].sort((a, b) => a.id - b.id)) {
      if (planId !== undefined && settlement.planId !== planId) continue;
      const row = this.settlementRow(userId, settlement);
      if (row) rows.push(row);
    }
    return clone(rows);
  }

  async getInstallmentSettlement(userId: number, id: number): Promise<InstallmentSettlement | null> {
    const settlement = this.data.installmentSettlements.find((row) => row.id === id);
    return settlement ? clone(this.settlementRow(userId, settlement)) : null;
  }

  async getInstallmentSettlementByTransaction(userId: number, transactionId: number): Promise<InstallmentSettlement | null> {
    const settlement = this.data.installmentSettlements.find((row) => row.transactionId === transactionId);
    return settlement ? clone(this.settlementRow(userId, settlement)) : null;
  }

  async insertInstallmentSettlement(userId: number, row: NewInstallmentSettlement): Promise<number> {
    if (!this.ownedPlanIds(userId).has(row.planId)) throw new Error(`Installment plan not found: ${row.planId}`);
    if (!this.data.transactions.some((txn) => txn.id === row.transactionId && txn.userId === userId)) {
      throw new Error(`Transaction not found: ${row.transactionId}`);
    }
    if (this.data.installmentSettlements.some((settlement) => settlement.transactionId === row.transactionId)) {
      throw Object.assign(new Error("transaction already linked"), { code: "P2002" });
    }
    const id = nextId(this.data.installmentSettlements);
    this.data.installmentSettlements.push({ ...clone(row), userId, id, createdAt: nowSec() });
    return id;
  }

  async deleteInstallmentSettlement(userId: number, id: number): Promise<boolean> {
    const settlement = this.data.installmentSettlements.find((row) => row.id === id && row.userId === userId);
    if (!settlement) return false;
    this.data.installmentSettlements = this.data.installmentSettlements.filter((row) => row.id !== id);
    this.data.installmentSettlementAllocations = this.data.installmentSettlementAllocations.filter(
      (row) => row.settlementId !== id,
    );
    return true;
  }

  private allocationRow(userId: number, allocation: { id: number; settlementId: number; scheduleId: number; amount: number }): InstallmentSettlementAllocation | null {
    const settlement = this.data.installmentSettlements.find((row) => row.id === allocation.settlementId);
    if (!settlement || !this.ownedPlanIds(userId).has(settlement.planId)) return null;
    const txn = this.data.transactions.find((row) => row.id === settlement.transactionId && row.userId === userId);
    if (!txn) return null;
    return {
      id: allocation.id,
      settlementId: allocation.settlementId,
      scheduleId: allocation.scheduleId,
      amount: allocation.amount,
      transactionId: settlement.transactionId,
      date: txn.date,
      txnDeletedAt: txn.deletedAt,
    };
  }

  async listInstallmentSettlementAllocations(userId: number, settlementId?: number): Promise<InstallmentSettlementAllocation[]> {
    const rows: InstallmentSettlementAllocation[] = [];
    for (const allocation of [...this.data.installmentSettlementAllocations].sort((a, b) => a.id - b.id)) {
      if (settlementId !== undefined && allocation.settlementId !== settlementId) continue;
      const row = this.allocationRow(userId, allocation);
      if (row) rows.push(row);
    }
    return clone(rows);
  }

  async insertInstallmentSettlementAllocations(userId: number, rows: NewInstallmentSettlementAllocation[]): Promise<void> {
    for (const row of rows) {
      const settlement = this.data.installmentSettlements.find((candidate) => candidate.id === row.settlementId);
      if (!settlement || settlement.userId !== userId) continue;
      if (this.data.installmentSettlementAllocations.some((candidate) => candidate.settlementId === row.settlementId && candidate.scheduleId === row.scheduleId)) {
        throw Object.assign(new Error("allocation already exists"), { code: "P2002" });
      }
      this.data.installmentSettlementAllocations.push({ ...clone(row), id: nextId(this.data.installmentSettlementAllocations) });
    }
  }

  async deleteInstallmentSettlementAllocations(userId: number, settlementId: number): Promise<number> {
    const settlement = this.data.installmentSettlements.find((row) => row.id === settlementId && row.userId === userId);
    if (!settlement) return 0;
    const before = this.data.installmentSettlementAllocations.length;
    this.data.installmentSettlementAllocations = this.data.installmentSettlementAllocations.filter(
      (row) => row.settlementId !== settlementId,
    );
    return before - this.data.installmentSettlementAllocations.length;
  }

  async setScheduledInstallmentsVoided(userId: number, planId: number, voided: boolean): Promise<number> {
    if (!this.ownedPlanIds(userId).has(planId)) return 0;
    let changed = 0;
    for (const row of this.data.scheduledInstallments) {
      if (row.planId !== planId) continue;
      if (voided) {
        if (row.voidedAt !== null) continue;
        row.voidedAt = nowSec();
      } else {
        if (row.voidedAt === null) continue;
        row.voidedAt = null;
      }
      changed += 1;
    }
    return changed;
  }

  async deleteInstallmentPlan(userId: number, id: number): Promise<boolean> {
    if (!this.ownedPlanIds(userId).has(id)) return false;
    const rowIds = new Set(this.data.scheduledInstallments.filter((row) => row.planId === id).map((row) => row.id));
    // A link keeps its row while its expense is only soft-deleted: deleting the plan would take a
    // restorable link with it.
    if (this.data.installmentPayments.some((payment) => rowIds.has(payment.scheduleId))) return false;
    if (this.data.installmentSettlementAllocations.some((allocation) => rowIds.has(allocation.scheduleId))) return false;
    if (this.data.installmentSettlements.some((settlement) => settlement.planId === id)) return false;
    this.data.installmentPayments = this.data.installmentPayments.filter((payment) => !rowIds.has(payment.scheduleId));
    const settlementIds = new Set(this.data.installmentSettlements.filter((row) => row.planId === id).map((row) => row.id));
    this.data.installmentSettlementAllocations = this.data.installmentSettlementAllocations.filter(
      (row) => !settlementIds.has(row.settlementId),
    );
    this.data.installmentSettlements = this.data.installmentSettlements.filter((row) => row.planId !== id);
    this.data.installmentCancellations = this.data.installmentCancellations.filter((row) => row.planId !== id);
    this.data.scheduledInstallments = this.data.scheduledInstallments.filter((row) => row.planId !== id);
    this.data.installmentPlans = this.data.installmentPlans.filter((row) => !(row.userId === userId && row.id === id));
    return true;
  }

  private ownedDebtIds(userId: number): Set<number> {
    return new Set(this.data.personalDebts.filter((debt) => debt.userId === userId).map((debt) => debt.id));
  }

  async listPersonalDebts(userId: number): Promise<PersonalDebt[]> {
    const rows = this.data.personalDebts
      .filter((debt) => debt.userId === userId)
      .sort((a, b) => a.id - b.id)
      .map(({ userId: _userId, ...debt }) => debt);
    return clone(rows);
  }

  async getPersonalDebt(userId: number, id: number): Promise<PersonalDebt | null> {
    const debt = this.data.personalDebts.find((row) => row.userId === userId && row.id === id);
    if (!debt) return null;
    const { userId: _userId, ...row } = debt;
    return clone(row);
  }

  async insertPersonalDebt(userId: number, debt: NewPersonalDebt): Promise<number> {
    const id = nextId(this.data.personalDebts);
    this.data.personalDebts.push({
      ...clone(debt),
      repayByDate: debt.repayByDate ?? null,
      userId,
      id,
      createdAt: nowSec(),
    });
    return id;
  }

  async updatePersonalDebt(userId: number, id: number, patch: PersonalDebtPatch): Promise<boolean> {
    const debt = this.data.personalDebts.find((row) => row.userId === userId && row.id === id);
    if (!debt) return false;
    if (patch.name !== undefined) debt.name = patch.name;
    if (patch.originalAmount !== undefined) debt.originalAmount = patch.originalAmount;
    if (patch.notes !== undefined) debt.notes = patch.notes;
    if (patch.repayByDate !== undefined) debt.repayByDate = patch.repayByDate;
    return true;
  }

  private repaymentRow(
    userId: number,
    repayment: { id: number; debtId: number; transactionId: number; amount: number; createdAt: number; origin?: PersonalDebtRepaymentOrigin },
    withOrigin = false,
  ): PersonalDebtRepaymentRow | null {
    if (!this.ownedDebtIds(userId).has(repayment.debtId)) return null;
    const txn = this.data.transactions.find((row) => row.id === repayment.transactionId && row.userId === userId);
    if (!txn) return null;
    return {
      id: repayment.id,
      debtId: repayment.debtId,
      transactionId: repayment.transactionId,
      amount: repayment.amount,
      date: txn.date,
      txnDeletedAt: txn.deletedAt,
      createdAt: repayment.createdAt,
      // The ordinary reads leave the origin out: they must work before the column is there.
      ...(withOrigin ? { origin: repayment.origin ?? "payment" } : {}),
    };
  }

  async listPersonalDebtRepayments(userId: number, debtId?: number): Promise<PersonalDebtRepaymentRow[]> {
    const owned = this.ownedDebtIds(userId);
    const rows: PersonalDebtRepaymentRow[] = [];
    for (const repayment of [...this.data.personalDebtRepayments].sort((a, b) => a.id - b.id)) {
      if (!owned.has(repayment.debtId)) continue;
      if (debtId !== undefined && repayment.debtId !== debtId) continue;
      const row = this.repaymentRow(userId, repayment);
      if (row) rows.push(row);
    }
    return clone(rows);
  }

  async getPersonalDebtRepayment(userId: number, id: number): Promise<PersonalDebtRepaymentRow | null> {
    const repayment = this.data.personalDebtRepayments.find((row) => row.id === id);
    return repayment ? clone(this.repaymentRow(userId, repayment)) : null;
  }

  async getPersonalDebtRepaymentWithOrigin(userId: number, id: number): Promise<PersonalDebtRepaymentRow | null> {
    const repayment = this.data.personalDebtRepayments.find((row) => row.id === id);
    return repayment ? clone(this.repaymentRow(userId, repayment, true)) : null;
  }

  async getPersonalDebtRepaymentByTransaction(
    userId: number,
    transactionId: number,
  ): Promise<PersonalDebtRepaymentRow | null> {
    const repayment = this.data.personalDebtRepayments.find((row) => row.transactionId === transactionId);
    return repayment ? clone(this.repaymentRow(userId, repayment)) : null;
  }

  async insertPersonalDebtRepayment(userId: number, repayment: NewPersonalDebtRepayment): Promise<number> {
    if (!this.ownedDebtIds(userId).has(repayment.debtId)) throw new Error(`Personal debt not found: ${repayment.debtId}`);
    if (!this.data.transactions.some((row) => row.id === repayment.transactionId && row.userId === userId)) {
      throw new Error(`Transaction not found: ${repayment.transactionId}`);
    }
    if (this.data.personalDebtRepayments.some((row) => row.transactionId === repayment.transactionId)) {
      throw Object.assign(new Error("transaction already linked"), { code: "P2002" });
    }
    const id = nextId(this.data.personalDebtRepayments);
    this.data.personalDebtRepayments.push({ ...clone(repayment), origin: repayment.origin ?? "payment", id, createdAt: nowSec() });
    return id;
  }

  async updatePersonalDebtRepaymentAmount(userId: number, id: number, amount: number): Promise<boolean> {
    const repayment = this.data.personalDebtRepayments.find((row) => row.id === id);
    if (!repayment || !this.ownedDebtIds(userId).has(repayment.debtId)) return false;
    repayment.amount = amount;
    return true;
  }

  async deletePersonalDebtRepayment(userId: number, id: number): Promise<boolean> {
    const repayment = this.data.personalDebtRepayments.find((row) => row.id === id);
    if (!repayment || !this.ownedDebtIds(userId).has(repayment.debtId)) return false;
    this.data.personalDebtRepayments = this.data.personalDebtRepayments.filter((row) => row.id !== id);
    return true;
  }

  async listPersonalDebtSchedules(userId: number): Promise<PersonalDebtSchedule[]> {
    const owned = this.ownedDebtIds(userId);
    const rows = this.data.personalDebtSchedules
      .filter((row) => row.userId === userId && owned.has(row.debtId))
      .sort((a, b) => a.activatedOn.localeCompare(b.activatedOn) || a.id - b.id)
      .map(({ userId: _userId, ...row }) => row);
    return clone(rows);
  }

  async insertPersonalDebtSchedule(userId: number, schedule: NewPersonalDebtSchedule): Promise<number> {
    if (!this.ownedDebtIds(userId).has(schedule.debtId)) {
      throw new Error(`Personal debt not found: ${schedule.debtId}`);
    }
    const id = nextId(this.data.personalDebtSchedules);
    this.data.personalDebtSchedules.push({ ...clone(schedule), id, userId, createdAt: nowSec() });
    return id;
  }

  async listPersonalDebtScheduleRows(userId: number, debtId?: number): Promise<PersonalDebtScheduleRow[]> {
    const owned = this.ownedDebtIds(userId);
    const scheduleIds = new Set(
      this.data.personalDebtSchedules
        .filter(
          (schedule) =>
            schedule.userId === userId &&
            owned.has(schedule.debtId) &&
            (debtId === undefined || schedule.debtId === debtId),
        )
        .map((schedule) => schedule.id),
    );
    const rows = this.data.personalDebtScheduleRows
      .filter((row) => row.userId === userId && scheduleIds.has(row.scheduleId))
      .sort((a, b) => a.scheduleId - b.scheduleId || a.sequence - b.sequence)
      .map(({ userId: _userId, ...row }) => row);
    return clone(rows);
  }

  async insertPersonalDebtScheduleRows(
    userId: number,
    scheduleId: number,
    rows: NewPersonalDebtScheduleRow[],
  ): Promise<void> {
    const schedule = this.data.personalDebtSchedules.find(
      (row) => row.id === scheduleId && row.userId === userId && this.ownedDebtIds(userId).has(row.debtId),
    );
    if (!schedule) throw new Error(`Personal debt schedule not found: ${scheduleId}`);
    for (const row of rows) {
      this.data.personalDebtScheduleRows.push({
        ...clone(row),
        scheduleId,
        id: nextId(this.data.personalDebtScheduleRows),
        userId,
        createdAt: nowSec(),
      });
    }
  }

  async waivePersonalDebtScheduleRows(
    userId: number,
    scheduleId: number,
    ids: number[],
    waivedOn: string,
    waivedAtLinkId: number,
  ): Promise<number> {
    const schedule = this.data.personalDebtSchedules.find(
      (row) => row.id === scheduleId && row.userId === userId && this.ownedDebtIds(userId).has(row.debtId),
    );
    if (!schedule || ids.length === 0) return 0;
    let changed = 0;
    for (const row of this.data.personalDebtScheduleRows) {
      if (row.scheduleId !== scheduleId || row.userId !== userId || !ids.includes(row.id) || row.waivedOn !== null) continue;
      row.waivedOn = waivedOn;
      row.waivedAtLinkId = waivedAtLinkId;
      changed += 1;
    }
    return changed;
  }

  /** The receipt as the read returns it, or null when its debt is not the user's. */
  private borrowedReceiptRow(
    userId: number,
    receipt: NewBorrowedMoneyReceipt & { id: number; createdAt: number },
  ): BorrowedMoneyReceipt | null {
    if (!this.ownedDebtIds(userId).has(receipt.debtId)) return null;
    return {
      transactionId: receipt.transactionId ?? null,
      convertedAt: receipt.convertedAt ?? null,
      id: receipt.id,
      debtId: receipt.debtId,
      amount: receipt.amount,
      date: receipt.date,
      channelId: receipt.channelId,
      note: receipt.note,
      requestId: receipt.requestId,
      deletedAt: receipt.deletedAt ?? null,
      createdAt: receipt.createdAt,
    };
  }

  async listIncomeDeposits(userId: number, today: string): Promise<Txn[]> {
    return this.data.transactions
      .filter((row) => row.userId === userId && row.deletedAt === null && row.type === "income" &&
        row.source !== "salary" && row.source !== "seed" && row.date <= today && row.amount > 0)
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .map((row) => this.toTxn(row));
  }

  async markReceiptConverted(userId: number, id: number): Promise<void> {
    const row = this.data.borrowedMoneyReceipts.find((r) => r.userId === userId && r.id === id);
    if (!row) throw new Error("missing receipt");
    row.convertedAt = row.deletedAt = nowSec();
  }

  async listBorrowedMoneyReceipts(userId: number, debtId?: number): Promise<BorrowedMoneyReceipt[]> {
    const rows: BorrowedMoneyReceipt[] = [];
    for (const receipt of [...this.data.borrowedMoneyReceipts].sort((a, b) => a.id - b.id)) {
      if (receipt.userId !== userId || receipt.convertedAt != null) continue;
      if (debtId !== undefined && receipt.debtId !== debtId) continue;
      const row = this.borrowedReceiptRow(userId, receipt);
      if (row) rows.push(row);
    }
    return clone(rows);
  }

  async getBorrowedMoneyReceipt(userId: number, id: number): Promise<BorrowedMoneyReceipt | null> {
    const receipt = this.data.borrowedMoneyReceipts.find((row) => row.id === id && row.userId === userId);
    return receipt ? clone(this.borrowedReceiptRow(userId, receipt)) : null;
  }

  async findBorrowedMoneyReceiptByRequest(userId: number, requestId: string): Promise<BorrowedMoneyReceipt | null> {
    const receipt = this.data.borrowedMoneyReceipts.find((row) => row.userId === userId && row.requestId === requestId);
    return receipt ? clone(this.borrowedReceiptRow(userId, receipt)) : null;
  }

  async insertBorrowedMoneyReceipt(userId: number, receipt: NewBorrowedMoneyReceipt): Promise<number> {
    if (!this.ownedDebtIds(userId).has(receipt.debtId)) throw new Error(`Personal debt not found: ${receipt.debtId}`);
    if (
      receipt.channelId !== null &&
      !this.data.spendingChannels.some((channel) => channel.userId === userId && channel.id === receipt.channelId)
    ) {
      throw new Error(`Spending channel not found: ${receipt.channelId}`);
    }
    if (this.data.borrowedMoneyReceipts.some((row) => row.userId === userId && row.requestId === receipt.requestId)) {
      throw Object.assign(new Error("receipt request already used"), { code: "P2002" });
    }
    const live = this.data.borrowedMoneyReceipts.some(
      (row) => row.debtId === receipt.debtId && (row.deletedAt ?? null) === null,
    );
    if (live) throw Object.assign(new Error("this debt already has a receipt"), { code: "P2002" });
    const id = nextId(this.data.borrowedMoneyReceipts);
    this.data.borrowedMoneyReceipts.push({
      ...clone(receipt),
      deletedAt: receipt.deletedAt ?? null,
      userId,
      id,
      createdAt: nowSec(),
    });
    return id;
  }

  async updateBorrowedMoneyReceipt(
    userId: number,
    id: number,
    patch: BorrowedMoneyReceiptPatch,
  ): Promise<boolean> {
    const receipt = this.data.borrowedMoneyReceipts.find((row) => row.id === id && row.userId === userId);
    if (!receipt) return false;
    if (patch.amount !== undefined) receipt.amount = patch.amount;
    if (patch.date !== undefined) receipt.date = patch.date;
    if (patch.channelId !== undefined) receipt.channelId = patch.channelId;
    if (patch.note !== undefined) receipt.note = patch.note;
    return true;
  }

  async setBorrowedMoneyReceiptDeleted(userId: number, id: number, deletedAt: number | null): Promise<boolean> {
    const receipt = this.data.borrowedMoneyReceipts.find((row) => row.id === id && row.userId === userId);
    if (!receipt) return false;
    receipt.deletedAt = deletedAt;
    return true;
  }

  async listGoals(userId: number): Promise<Goal[]> {
    return clone(this.data.goals.filter((g) => g.userId === userId).sort((a, b) => a.id - b.id)).map(
      ({ userId: _userId, creationKey: _creationKey, ...g }) => g,
    );
  }

  async upsertGoal(userId: number, goal: GoalInput): Promise<number> {
    const normalized = { ...clone(goal), savingsChannelId: goal.savingsChannelId ?? null, savingsConvertedAt: goal.savingsConvertedAt ?? null };
    if (goal.id === undefined) {
      const existing = goal.creationKey && this.data.goals.find((g) => g.userId === userId && g.creationKey === goal.creationKey);
      if (existing) return existing.id;
      const id = nextId(this.data.goals);
      this.data.goals.push({ ...normalized, id, userId });
      return id;
    }
    const row = this.data.goals.find((g) => g.id === goal.id && g.userId === userId);
    if (!row) throw new Error(`Goal not found: ${goal.id}`);
    Object.assign(row, normalized);
    return goal.id;
  }

  async updateGoalSavings(
    userId: number,
    id: number,
    patch: { saved?: Piasters; savingsChannelId?: number | null; savingsConvertedAt?: number | null },
  ): Promise<boolean> {
    const row = this.data.goals.find((g) => g.id === id && g.userId === userId);
    if (!row) return false;
    if (patch.saved !== undefined) row.saved = patch.saved;
    if (patch.savingsChannelId !== undefined) row.savingsChannelId = patch.savingsChannelId;
    if (patch.savingsConvertedAt !== undefined) row.savingsConvertedAt = patch.savingsConvertedAt;
    return true;
  }

  async deleteGoal(userId: number, id: number): Promise<boolean> {
    const before = this.data.goals.length;
    this.data.goals = this.data.goals.filter((g) => !(g.id === id && g.userId === userId));
    return this.data.goals.length < before;
  }

  async getMerchantMemory(userId: number, merchantNorm: string): Promise<number | null> {
    return this.data.merchantMemory.find((m) => m.userId === userId && m.merchantNorm === merchantNorm)?.categoryId ?? null;
  }

  async listMerchantMemoryKeys(userId: number): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const m of this.data.merchantMemory.filter((x) => x.userId === userId)) {
      out[m.merchantNorm] = this.data.categories.find((c) => c.id === m.categoryId)!.key;
    }
    return out;
  }

  async setMerchantMemory(userId: number, merchantNorm: string, categoryId: number): Promise<void> {
    const row = this.data.merchantMemory.find((m) => m.userId === userId && m.merchantNorm === merchantNorm);
    if (row) row.categoryId = categoryId;
    else this.data.merchantMemory.push({ userId, merchantNorm, categoryId });
  }

  async getFindingStates(userId: number): Promise<FindingStateRow[]> {
    return clone(
      this.data.findingState
        .filter((s) => s.userId === userId)
        .sort((a, b) => a.findingKey.localeCompare(b.findingKey))
        .map(({ userId: _userId, ...s }) => s),
    );
  }

  async setFindingState(userId: number, s: FindingStateInput): Promise<void> {
    const untilCycle = s.untilCycle ?? null;
    const row = this.data.findingState.find((x) => x.userId === userId && x.findingKey === s.findingKey);
    if (row) {
      row.status = s.status;
      row.untilCycle = untilCycle;
    } else {
      this.data.findingState.push({ userId, findingKey: s.findingKey, status: s.status, untilCycle });
    }
  }

  async getFeedback(userId: number): Promise<Record<string, number>> {
    return Object.fromEntries(
      this.data.findingFeedback.filter((f) => f.userId === userId).map((f) => [f.findingType, f.notHelpfulCount]),
    );
  }

  async incrementFeedback(userId: number, findingType: string): Promise<void> {
    const row = this.data.findingFeedback.find((f) => f.userId === userId && f.findingType === findingType);
    if (row) row.notHelpfulCount += 1;
    else this.data.findingFeedback.push({ userId, findingType, notHelpfulCount: 1 });
  }

  async insertTarget(userId: number, t: NewTarget): Promise<number> {
    if (t.categoryId != null && !this.data.categories.some((c) => c.id === t.categoryId)) {
      throw new Error(`Category not found: ${t.categoryId}`);
    }
    const id = nextId(this.data.targets);
    this.data.targets.push({
      userId,
      id,
      findingKey: t.findingKey,
      kind: t.kind,
      categoryId: t.categoryId ?? null,
      amount: t.amount ?? null,
      fromCycle: t.fromCycle,
      createdOn: t.createdOn ?? null,
    });
    return id;
  }

  async listTargets(userId: number): Promise<Target[]> {
    return clone(this.data.targets.filter((t) => t.userId === userId).sort((a, b) => a.id - b.id)).map(
      ({ userId: _userId, ...t }) => t,
    );
  }

  async deleteTarget(userId: number, id: number): Promise<boolean> {
    const before = this.data.targets.length;
    this.data.targets = this.data.targets.filter((t) => !(t.id === id && t.userId === userId));
    return this.data.targets.length < before;
  }

  async createAuthAccount(a: NewAuthAccount): Promise<AuthAccountRow> {
    // No await between the check and the push, so concurrent calls cannot both insert.
    if (this.data.authAccounts.some((x) => x.email === a.email)) {
      throw Object.assign(new Error("auth account email already exists"), { code: "P2002" });
    }
    const row: AuthAccountRow = {
      id: a.id,
      email: a.email,
      passwordHash: a.passwordHash,
      emailVerifiedAt: null,
      createdAt: a.nowSec,
      updatedAt: a.nowSec,
    };
    this.data.authAccounts.push(row);
    return clone(row);
  }

  async getAuthAccountByEmail(email: string): Promise<AuthAccountRow | null> {
    const row = this.data.authAccounts.find((x) => x.email === email);
    return row ? clone(row) : null;
  }

  async getAuthAccountById(id: string): Promise<AuthAccountRow | null> {
    const row = this.data.authAccounts.find((x) => x.id === id);
    return row ? clone(row) : null;
  }

  async setAuthAccountEmailVerified(id: string, nowSec: number): Promise<void> {
    const row = this.data.authAccounts.find((x) => x.id === id);
    if (!row) return;
    row.emailVerifiedAt = nowSec;
    row.updatedAt = nowSec;
  }

  async updateAuthAccountPassword(id: string, passwordHash: string, nowSec: number): Promise<void> {
    const row = this.data.authAccounts.find((x) => x.id === id);
    if (!row) return;
    row.passwordHash = passwordHash;
    row.updatedAt = nowSec;
  }

  async insertAuthSession(row: AuthSessionRow): Promise<void> {
    if (this.data.authSessions.some((x) => x.refreshTokenHash === row.refreshTokenHash)) {
      throw Object.assign(new Error("refresh token hash already exists"), { code: "P2002" });
    }
    this.data.authSessions.push(clone(row));
  }

  async getAuthSessionById(id: string): Promise<AuthSessionRow | null> {
    const row = this.data.authSessions.find((x) => x.id === id);
    return row ? clone(row) : null;
  }

  async getAuthSessionByTokenHash(refreshTokenHash: string): Promise<AuthSessionRow | null> {
    const row = this.data.authSessions.find((x) => x.refreshTokenHash === refreshTokenHash);
    return row ? clone(row) : null;
  }

  async getActiveAuthSessionByFamily(familyId: string): Promise<AuthSessionRow | null> {
    const row = this.data.authSessions
      .filter((x) => x.familyId === familyId && x.revokedAt === null)
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.createdAt - a.createdAt)[0];
    return row ? clone(row) : null;
  }

  async revokeAuthSessionIfActive(id: string, revokedAt: number): Promise<boolean> {
    const row = this.data.authSessions.find((x) => x.id === id);
    if (!row || row.revokedAt !== null) return false;
    row.revokedAt = revokedAt;
    return true;
  }

  async revokeAuthSessionFamily(familyId: string, revokedAt: number): Promise<number> {
    let count = 0;
    for (const row of this.data.authSessions) {
      if (row.familyId === familyId && row.revokedAt === null) {
        row.revokedAt = revokedAt;
        count += 1;
      }
    }
    return count;
  }

  async revokeAuthAccountSessions(authAccountId: string, revokedAt: number, exceptFamilyId?: string): Promise<number> {
    let count = 0;
    for (const row of this.data.authSessions) {
      if (row.authAccountId === authAccountId && row.revokedAt === null && row.familyId !== exceptFamilyId) {
        row.revokedAt = revokedAt;
        count += 1;
      }
    }
    return count;
  }

  async insertAuthToken(t: NewAuthToken): Promise<void> {
    this.data.authTokens.push({ ...t, usedAt: null });
  }

  async findAuthTokenByHash(tokenHash: string): Promise<AuthTokenRow | null> {
    const row = this.data.authTokens.find((x) => x.tokenHash === tokenHash);
    return row ? clone(row) : null;
  }

  async consumeAuthToken(id: string, usedAt: number): Promise<boolean> {
    const row = this.data.authTokens.find((x) => x.id === id);
    if (!row || row.usedAt !== null) return false;
    row.usedAt = usedAt;
    return true;
  }

  async voidAuthTokens(authAccountId: string, purpose: AuthTokenPurpose, usedAt: number): Promise<number> {
    let count = 0;
    for (const row of this.data.authTokens) {
      if (row.authAccountId === authAccountId && row.purpose === purpose && row.usedAt === null) {
        row.usedAt = usedAt;
        count += 1;
      }
    }
    return count;
  }

  async listAuthTokenCreatedAt(authAccountId: string, purpose: AuthTokenPurpose, sinceSec: number): Promise<number[]> {
    return this.data.authTokens
      .filter((row) => row.authAccountId === authAccountId && row.purpose === purpose && row.createdAt > sinceSec)
      .map((row) => row.createdAt);
  }

  async deleteAuthTokensCreatedBefore(cutoffSec: number): Promise<number> {
    const before = this.data.authTokens.length;
    this.data.authTokens = this.data.authTokens.filter((row) => row.createdAt >= cutoffSec);
    return before - this.data.authTokens.length;
  }

  async countRows(table: TableName): Promise<number> {
    return this.data[table].length;
  }
}

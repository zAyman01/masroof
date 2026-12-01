import type { Category, Nature, Piasters, Txn } from "@masroof/domain/types";
import { SEED_CATEGORIES } from "./categories";
import type {
  Db,
  FindingStateInput,
  FindingStateRow,
  FixedItem,
  FixedItemInput,
  Goal,
  GoalInput,
  NewTarget,
  NewTxn,
  NewUser,
  RecentTxnRow,
  TableName,
  Target,
  User,
} from "./types";

type UserRow = User & { createdAt: number; authId: string | null };
type TxnRow = NewTxn & {
  userId: number;
  id: number;
  batchId: string;
  batchIndex: number;
  deletedAt: number | null;
  createdAt: number;
};
type MerchantMemoryRow = { userId: number; merchantNorm: string; categoryId: number };
type FindingStateRowFull = FindingStateRow & { userId: number };
type FeedbackRow = { userId: number; findingType: string; notHelpfulCount: number };
type TargetRow = Target & { userId: number };

type Data = {
  users: UserRow[];
  categories: Category[];
  fixedItems: (FixedItem & { userId: number })[];
  transactions: TxnRow[];
  merchantMemory: MerchantMemoryRow[];
  goals: (Goal & { userId: number })[];
  targets: TargetRow[];
  findingState: FindingStateRowFull[];
  findingFeedback: FeedbackRow[];
};

const clone = <T>(value: T): T => structuredClone(value);
const nowSec = () => Math.floor(Date.now() / 1000);
const nextId = (rows: { id: number }[]) => rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;

/** Deterministic, file-free Db used by unit tests and local eval scripts. */
export class MemoryDb implements Db {
  private data: Data = {
    users: [],
    categories: [],
    fixedItems: [],
    transactions: [],
    merchantMemory: [],
    goals: [],
    targets: [],
    findingState: [],
    findingFeedback: [],
  };

  async transaction<T>(fn: (tx: Db) => Promise<T> | T): Promise<T> {
    const before = clone(this.data);
    try {
      const result = await fn(this);
      return await result;
    } catch (e) {
      this.data = before;
      throw e;
    }
  }

  async seedCategories(): Promise<void> {
    const seen = new Set(this.data.categories.map((c) => c.key));
    for (const c of SEED_CATEGORIES) {
      if (!seen.has(c.key)) this.data.categories.push({ ...c, id: nextId(this.data.categories) });
    }
  }

  async listCategories(): Promise<Category[]> {
    return clone([...this.data.categories].sort((a, b) => a.id - b.id));
  }

  async categoryIdByKey(key: string): Promise<number | null> {
    return this.data.categories.find((c) => c.key === key)?.id ?? null;
  }

  async firstUserId(): Promise<number | null> {
    return [...this.data.users].sort((a, b) => a.id - b.id)[0]?.id ?? null;
  }

  async createUser(u: NewUser): Promise<number> {
    const id = nextId(this.data.users);
    this.data.users.push({ ...u, id, createdAt: nowSec(), authId: null });
    return id;
  }

  async userIdByAuthId(authId: string): Promise<number | null> {
    return this.data.users.find((u) => u.authId === authId)?.id ?? null;
  }

  async createUserForAuth(authId: string, u: NewUser): Promise<number> {
    // No await between the check and the push, so concurrent calls cannot both insert.
    const existing = this.data.users.find((x) => x.authId === authId);
    if (existing) return existing.id;
    const id = nextId(this.data.users);
    this.data.users.push({ ...u, id, createdAt: nowSec(), authId });
    return id;
  }

  async getUser(id: number): Promise<User | null> {
    const row = this.data.users.find((u) => u.id === id);
    return row ? clone({ id: row.id, name: row.name, language: row.language, salary: row.salary, payDay: row.payDay }) : null;
  }

  async updateUser(id: number, u: NewUser): Promise<number> {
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
          merchantNorm: t.merchantNorm,
          note: t.note,
          nature: (t.natureOverride ?? cat.nature) as Nature,
          essential: cat.essential,
          source: t.source,
        };
      });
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
        userId,
        id,
        batchId,
        batchIndex: i,
        evidencePath: t.evidencePath ?? null,
        deletedAt: null,
        createdAt,
      });
      return id;
    });
  }

  async softDeleteTxn(userId: number, id: number): Promise<void> {
    const row = this.data.transactions.find((t) => t.id === id && t.userId === userId && t.deletedAt === null);
    if (row) row.deletedAt = nowSec();
  }

  async restoreTxn(userId: number, id: number): Promise<void> {
    const row = this.data.transactions.find((t) => t.id === id && t.userId === userId);
    if (row) row.deletedAt = null;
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

  async listGoals(userId: number): Promise<Goal[]> {
    return clone(this.data.goals.filter((g) => g.userId === userId).sort((a, b) => a.id - b.id)).map(
      ({ userId: _userId, ...g }) => g,
    );
  }

  async upsertGoal(userId: number, goal: GoalInput): Promise<number> {
    if (goal.id === undefined) {
      const id = nextId(this.data.goals);
      this.data.goals.push({ ...clone(goal), id, userId });
      return id;
    }
    const row = this.data.goals.find((g) => g.id === goal.id && g.userId === userId);
    if (!row) throw new Error(`Goal not found: ${goal.id}`);
    Object.assign(row, clone(goal));
    return goal.id;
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

  async countRows(table: TableName): Promise<number> {
    return this.data[table].length;
  }
}

import { beforeEach, describe, expect, it } from "vitest";
import { cycleFor } from "@masroof/domain/cycle";
import { getDb, migrate, type Db } from "./client";
import { getCategories } from "./categories";
import {
  countRows,
  createUser,
  createUserForAuthAccount,
  ensureSalary,
  getFeedback,
  getFindingStates,
  getMerchantMemory,
  getUser,
  incrementFeedback,
  insertTarget,
  insertTxns,
  listFixedItems,
  listGoals,
  listMerchantMemoryKeys,
  listRecentTxns,
  listTargets,
  listTxns,
  restoreTxn,
  setFindingState,
  setMerchantMemory,
  softDeleteTxn,
  upsertFixedItem,
  txnExists,
  updateUser,
  userIdByAuthAccountId,
  upsertGoal,
  type NewTxn,
} from "./repo";

let db: Db;
let u1: number;
let u2: number;
let cat: Record<string, number>;

function row(over: Partial<NewTxn> = {}): NewTxn {
  return {
    date: "2026-03-10",
    amount: 5000,
    type: "expense",
    categoryId: cat.groceries,
    merchantNorm: "carrefour",
    note: "",
    source: "form",
    ...over,
  };
}

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  cat = Object.fromEntries((await getCategories(db)).map((c) => [c.key, c.id]));
  u1 = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  u2 = await createUser(db, { name: "Omar", language: "en", salary: 500_000, payDay: 1 });
});

describe("migrate / categories", async () => {
  it("seeds the 16 spec categories and is idempotent", async () => {
    await migrate(db);
    const cats = await getCategories(db);
    expect(cats.map((c) => c.key).sort()).toEqual(
      [
        "rent", "electricity", "water", "gas", "education", "internet_mobile", "subscriptions",
        "groceries", "health", "transport_fuel", "eating_out", "coffee_snacks", "shopping",
        "other", "salary", "other_income",
      ].sort(),
    );
    const rent = cats.find((c) => c.key === "rent")!;
    expect(rent).toMatchObject({ kind: "expense", nature: "fixed", essential: true });
    expect(cats.find((c) => c.key === "salary")).toMatchObject({ kind: "income" });
  });
});

describe("users", () => {
  it("round-trips a user", async () => {
    expect(await getUser(db, u1)).toMatchObject({ id: u1, name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  });
  it("throws for a missing user", async () => {
    await expect(getUser(db, 999)).rejects.toThrow();
  });
  it("updateUser changes only that user's profile", async () => {
    await updateUser(db, u1, { name: "Mona K", language: "en", salary: 1_200_000, payDay: 28 });
    expect(await getUser(db, u1)).toMatchObject({ name: "Mona K", language: "en", salary: 1_200_000, payDay: 28 });
    expect(await getUser(db, u2)).toMatchObject({ name: "Omar", salary: 500_000, payDay: 1 });
  });
  it("updateUser throws for a missing user", async () => {
    await expect(updateUser(db, 999, { name: "x", language: "ar", salary: 0, payDay: 1 })).rejects.toThrow();
  });
});

describe("transactions", () => {
  it("txnExists is user-scoped and counts soft-deleted rows", async () => {
    const [id] = await insertTxns(db, u1, "bx", [row()]);
    expect(await txnExists(db, u1, id)).toBe(true);
    expect(await txnExists(db, u2, id)).toBe(false);
    expect(await txnExists(db, u1, id + 100)).toBe(false);
    await softDeleteTxn(db, u1, id);
    expect(await txnExists(db, u1, id)).toBe(true);
  });

  it("soft delete hides a record and restore brings it back", async () => {
    const [id] = await insertTxns(db, u1, "b1", [row()]);
    expect((await listTxns(db, u1, "2026-03-01", "2026-03-31")).map((t) => t.id)).toEqual([id]);
    await softDeleteTxn(db, u1, id);
    expect(await listTxns(db, u1, "2026-03-01", "2026-03-31")).toEqual([]);
    await restoreTxn(db, u1, id);
    expect((await listTxns(db, u1, "2026-03-01", "2026-03-31")).map((t) => t.id)).toEqual([id]);
  });

  it("same batchId twice leaves exactly the first call's rows and returns existing ids", async () => {
    const first = await insertTxns(db, u1, "batch-a", [row({ amount: 100 }), row({ amount: 200 })]);
    const second = await insertTxns(db, u1, "batch-a", [row({ amount: 999 })]);
    expect(second).toEqual(first);
    const all = await listTxns(db, u1, "2026-01-01", "2026-12-31");
    expect(all.map((t) => t.amount)).toEqual([100, 200]);
  });

  it("a soft-deleted batch is not re-inserted by a repeated confirm", async () => {
    const ids = await insertTxns(db, u1, "batch-u", [row()]);
    await softDeleteTxn(db, u1, ids[0]);
    expect(await insertTxns(db, u1, "batch-u", [row()])).toEqual(ids);
    expect(await listTxns(db, u1, "2026-01-01", "2026-12-31")).toEqual([]);
  });

  it("the same batchId for different users are independent", async () => {
    await insertTxns(db, u1, "shared", [row()]);
    const ids2 = await insertTxns(db, u2, "shared", [row()]);
    expect((await listTxns(db, u2, "2026-01-01", "2026-12-31")).map((t) => t.id)).toEqual(ids2);
  });

  it("is scoped per user for reads and writes", async () => {
    const [id] = await insertTxns(db, u1, "b1", [row()]);
    expect(await listTxns(db, u2, "2026-01-01", "2026-12-31")).toEqual([]);
    await softDeleteTxn(db, u2, id); // wrong user: no effect
    expect(await listTxns(db, u1, "2026-01-01", "2026-12-31")).toHaveLength(1);
  });

  it("resolves nature: override wins over category nature", async () => {
    await insertTxns(db, u1, "b1", [
      row({ categoryId: cat.shopping, natureOverride: "fixed" }),
      row({ categoryId: cat.shopping }),
      row({ categoryId: cat.rent }),
    ]);
    const t = await listTxns(db, u1, "2026-01-01", "2026-12-31");
    expect(t.map((x) => x.nature)).toEqual(["fixed", "variable", "fixed"]);
    expect(t.map((x) => x.essential)).toEqual([false, false, true]);
  });

  it("date range is inclusive and ordered by date then id", async () => {
    await insertTxns(db, u1, "b1", [
      row({ date: "2026-03-12" }),
      row({ date: "2026-03-10" }),
      row({ date: "2026-03-10" }),
      row({ date: "2026-03-09" }),
      row({ date: "2026-03-13" }),
    ]);
    const t = await listTxns(db, u1, "2026-03-10", "2026-03-12");
    expect(t.map((x) => x.date)).toEqual(["2026-03-10", "2026-03-10", "2026-03-12"]);
    expect(t[0].id).toBeLessThan(t[1].id);
    expect(t[0]).toMatchObject({ amount: 5000, type: "expense", categoryId: cat.groceries, merchantNorm: "carrefour", source: "form" });
  });

  it.each([0, -5, 12.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects amount %s", async (amount) => {
    await expect(insertTxns(db, u1, "bad", [row({ amount })])).rejects.toThrow();
    expect(await listTxns(db, u1, "2026-01-01", "2026-12-31")).toEqual([]);
  });

  it("rejects a bad batch atomically and a bad date or long note", async () => {
    await expect(insertTxns(db, u1, "b", [row(), row({ amount: 0 })])).rejects.toThrow();
    expect(await listTxns(db, u1, "2026-01-01", "2026-12-31")).toEqual([]);
    await expect(insertTxns(db, u1, "b", [row({ date: "10/03/2026" })])).rejects.toThrow();
    await expect(insertTxns(db, u1, "b", [row({ note: "x".repeat(201) })])).rejects.toThrow();
  });

  it("empty batch inserts nothing", async () => {
    expect(await insertTxns(db, u1, "e", [])).toEqual([]);
  });
});

describe("ensureSalary", () => {
  it("is idempotent per user and cycle", async () => {
    const c = cycleFor("2026-03-28", 25);
    await ensureSalary(db, u1, c);
    await ensureSalary(db, u1, c);
    const t = (await listTxns(db, u1, c.start, c.end)).filter((x) => x.source === "salary");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ date: c.start, amount: 1_000_000, type: "income", categoryId: cat.salary });
  });

  it("adds one per cycle and none for other users", async () => {
    const c1 = cycleFor("2026-03-28", 25);
    const c2 = cycleFor("2026-04-28", 25);
    await ensureSalary(db, u1, c1);
    await ensureSalary(db, u1, c2);
    expect(await listTxns(db, u1, "2026-01-01", "2026-12-31")).toHaveLength(2);
    expect(await listTxns(db, u2, "2026-01-01", "2026-12-31")).toEqual([]);
  });

  it("does not duplicate a seeded salary row using the same batch id", async () => {
    const c = cycleFor("2026-03-28", 25);
    await insertTxns(db, u1, "salary:" + c.start, [
      row({ date: c.start, type: "income", categoryId: cat.salary, source: "seed" }),
    ]);
    await ensureSalary(db, u1, c);
    expect(await listTxns(db, u1, c.start, c.end)).toHaveLength(1);
  });
});

describe("fixed items and goals", () => {
  it("upserts and lists fixed items per user", async () => {
    const id = await upsertFixedItem(db, u1, { name: "Rent", categoryId: cat.rent, expectedAmount: 400_000 });
    await upsertFixedItem(db, u1, { id, name: "Rent", categoryId: cat.rent, expectedAmount: 450_000 });
    await upsertFixedItem(db, u2, { name: "Gym", categoryId: cat.subscriptions, expectedAmount: 10_000 });
    expect(await listFixedItems(db, u1)).toEqual([
      { id, name: "Rent", categoryId: cat.rent, expectedAmount: 450_000 },
    ]);
  });

  it("cannot update another user's fixed item", async () => {
    const id = await upsertFixedItem(db, u1, { name: "Rent", categoryId: cat.rent, expectedAmount: 1 });
    await expect(upsertFixedItem(db, u2, { id, name: "x", categoryId: cat.rent, expectedAmount: 2 })).rejects.toThrow();
    expect((await listFixedItems(db, u1))[0].expectedAmount).toBe(1);
  });

  it("upserts and lists goals per user", async () => {
    const id = await upsertGoal(db, u1, { name: "Laptop", target: 3_000_000, saved: 0, deadline: "2026-12-01", monthlyContribution: 200_000 });
    await upsertGoal(db, u1, { id, name: "Laptop", target: 3_000_000, saved: 500_000, deadline: "2026-12-01", monthlyContribution: 200_000 });
    expect(await listGoals(db, u1)).toEqual([
      {
        id,
        name: "Laptop",
        target: 3_000_000,
        saved: 500_000,
        deadline: "2026-12-01",
        monthlyContribution: 200_000,
        savingsChannelId: null,
        savingsConvertedAt: null,
      },
    ]);
    expect(await listGoals(db, u2)).toEqual([]);
  });
});

describe("merchant memory, findings, feedback, targets", () => {
  it("remembers a merchant category, last write wins, per user", async () => {
    expect(await getMerchantMemory(db, u1, "uber")).toBeNull();
    await setMerchantMemory(db, u1, "uber", cat.transport_fuel);
    await setMerchantMemory(db, u1, "uber", cat.eating_out);
    expect(await getMerchantMemory(db, u1, "uber")).toBe(cat.eating_out);
    expect(await getMerchantMemory(db, u2, "uber")).toBeNull();
  });

  it("stores finding state, overwriting per key", async () => {
    await setFindingState(db, u1, { findingKey: "f1", status: "snoozed", untilCycle: "2026-04-25" });
    await setFindingState(db, u1, { findingKey: "f1", status: "accepted" });
    await setFindingState(db, u1, { findingKey: "f2", status: "dismissed" });
    const s = await getFindingStates(db, u1);
    expect(s).toHaveLength(2);
    expect(s.find((x) => x.findingKey === "f1")).toEqual({ findingKey: "f1", status: "accepted", untilCycle: null });
    expect(await getFindingStates(db, u2)).toEqual([]);
  });

  it("increments not-helpful feedback per finding type", async () => {
    await incrementFeedback(db, u1, "anomaly");
    await incrementFeedback(db, u1, "anomaly");
    await incrementFeedback(db, u1, "subscription");
    expect(await getFeedback(db, u1)).toEqual({ anomaly: 2, subscription: 1 });
    expect(await getFeedback(db, u2)).toEqual({});
  });

  it("inserts and lists targets per user", async () => {
    const id = await insertTarget(db, u1, {
      findingKey: "f1",
      kind: "category_cap",
      categoryId: cat.eating_out,
      amount: 100_000,
      fromCycle: "2026-03-25",
    });
    expect(await listTargets(db, u1)).toEqual([
      { id, findingKey: "f1", kind: "category_cap", categoryId: cat.eating_out, amount: 100_000, fromCycle: "2026-03-25", createdOn: null },
    ]);
    expect(await listTargets(db, u2)).toEqual([]);
  });
});

describe("parse context reads", () => {
  it("lists merchant memory as merchantNorm -> category key, per user", async () => {
    await setMerchantMemory(db, u1, "uber", cat.transport_fuel);
    await setMerchantMemory(db, u1, "carrefour", cat.shopping);
    await setMerchantMemory(db, u2, "zara", cat.shopping);
    expect(await listMerchantMemoryKeys(db, u1)).toEqual({ uber: "transport_fuel", carrefour: "shopping" });
    expect(await listMerchantMemoryKeys(db, u2)).toEqual({ zara: "shopping" });
  });

  it("lists recent txns with category key and created time, excluding deleted and other users", async () => {
    const before = Date.now() - 2_000;
    const [, b] = await insertTxns(db, u1, "b1", [row({ amount: 1000 }), row({ amount: 2000, categoryId: cat.eating_out })]);
    await insertTxns(db, u2, "b2", [row({ amount: 3000 })]);
    await softDeleteTxn(db, u1, b);
    const recent = await listRecentTxns(db, u1, before);
    expect(recent.map((r) => [r.amount, r.categoryKey])).toEqual([[1000, "groceries"]]);
    expect(recent[0].createdAtMs).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
    expect(recent[0].createdAtMs % 1000).toBe(0);
    expect(await listRecentTxns(db, u1, Date.now() + 60_000)).toEqual([]);
  });
});

describe("auth identity", () => {
  // Fresh db: the file-level beforeEach already creates two legacy users.
  let adb: Db;
  const mona = { name: "Mona", language: "ar" as const, salary: 1_000_000, payDay: 25 };
  beforeEach(async () => {
    adb = await getDb(":memory:");
    await migrate(adb);
  });

  it("createUserForAuthAccount creates once per authAccountId", async () => {
    const a = await createUserForAuthAccount(adb, "auth-a", mona);
    const again = await createUserForAuthAccount(adb, "auth-a", { ...mona, name: "Other" });
    expect(again).toBe(a);
    expect(await countRows(adb, "users")).toBe(1);
  });

  it("parallel createUserForAuthAccount leaves one row", async () => {
    const ids = await Promise.all([createUserForAuthAccount(adb, "auth-a", mona), createUserForAuthAccount(adb, "auth-a", mona)]);
    expect(ids[0]).toBe(ids[1]);
    expect(await countRows(adb, "users")).toBe(1);
  });

  it("userIdByAuthAccountId maps only its own authAccountId", async () => {
    const a = await createUserForAuthAccount(adb, "auth-a", mona);
    await createUser(adb, mona); // legacy row, no authAccountId
    expect(await userIdByAuthAccountId(adb, "auth-a")).toBe(a);
    expect(await userIdByAuthAccountId(adb, "auth-b")).toBeNull();
  });
});

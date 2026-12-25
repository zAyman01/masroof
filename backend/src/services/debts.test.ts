import { beforeEach, describe, expect, it } from "vitest";
import { safeToSpend } from "@masroof/domain/formulas";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, listTxns, updateUser } from "../db/repo";
import {
  channelOverview,
  deleteChannelAwareTxn,
  restoreChannelAwareTxn,
} from "./channel-ledger";
import { DebtValidationError } from "./debt-state";
import {
  createPersonalDebt,
  DebtConflictError,
  DebtNotFoundError,
  listDebts,
  listLinkableDebtExpenses,
  linkDebtExpense,
  payPersonalDebt,
  previewDebtRepayment,
  syncDebtRepaymentAmount,
  undoDebtRepayment,
  unlinkDebtRepayment,
  updatePersonalDebt,
  type NewPersonalDebtInput,
} from "./debts";
import { schedulePersonalDebt } from "./debt-schedule";
import { buildSnapshot } from "./ledger";

const TODAY = "2027-01-10"; // payday 25 -> cycle 2026-12-25 .. 2027-01-24
let db: Db;
let userId: number;
let cash: number;
let rentId: number;
let shoppingId: number;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  const categories = await getCategories(db, userId);
  rentId = categories.find((category) => category.key === "rent")!.id;
  shoppingId = categories.find((category) => category.key === "shopping")!.id;
  // The salary lands on Cash, so the channel has money to spend.
  await buildSnapshot(db, userId, TODAY);
});

function debt(over: Partial<NewPersonalDebtInput> = {}) {
  return createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 800_000, ...over });
}

let batch = 0;
function repay(debtId: number, over: Partial<{ amount: number; date: string; batchId: string; categoryId: number; spendingChannelId: number | null }> = {}) {
  batch += 1;
  return payPersonalDebt(
    db,
    userId,
    debtId,
    {
      amount: 120_000,
      date: TODAY,
      categoryId: shoppingId,
      spendingChannelId: cash,
      batchId: `repay-${batch}`,
      ...over,
    },
    TODAY,
  );
}

/** An expense the user recorded on their own, outside the debt. */
async function ownExpense(over: Partial<{ amount: number; date: string; categoryId: number; batchId: string }> = {}) {
  batch += 1;
  const [id] = await db.insertTxns(userId, over.batchId ?? `own-${batch}`, [
    {
      date: over.date ?? TODAY,
      amount: over.amount ?? 120_000,
      type: "expense",
      categoryId: over.categoryId ?? shoppingId,
      spendingChannelId: cash,
      merchantNorm: "sibling",
      note: "",
      source: "form",
    },
  ]);
  return id!;
}

async function cashRemaining(): Promise<number> {
  const overview = await channelOverview(db, userId, TODAY, TODAY);
  return overview.channels.find((channel) => channel.channelId === cash)!.remaining;
}

describe("a personal debt", () => {
  it("is created without recording any funds", async () => {
    const before = await cashRemaining();
    const created = await debt();

    expect(created).toMatchObject({
      name: "Ahmed",
      originalAmount: 800_000,
      paidAmount: 0,
      remainingAmount: 800_000,
      settled: false,
      repayments: [],
    });
    // No expense, no income and no channel movement: only the record of what is owed.
    expect(await cashRemaining()).toBe(before);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(0);
  });

  it("has no invented date, count or reserve", async () => {
    const created = await debt();
    expect(Object.keys(created)).not.toContain("nextDue");
    expect(Object.keys(created)).not.toContain("remainingCount");
    expect(Object.keys(created)).not.toContain("lastDueDate");

    const view = await listDebts(db, userId, TODAY);
    expect(view.reservedThisCycle).toBe(0);
    expect(view.totalOwed).toBe(800_000);
    expect(view.debts[0]).toMatchObject({ remainingAmount: 800_000 });
  });

  it("leaves the budget alone while it is owed", async () => {
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    await debt();
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.available).toBe(before.available);
    expect(after.debt).toBe(0);
  });

  it("needs a name and a positive amount", async () => {
    await expect(debt({ name: "  " })).rejects.toBeInstanceOf(DebtValidationError);
    await expect(debt({ originalAmount: 0 })).rejects.toBeInstanceOf(DebtValidationError);
  });
});

describe("repaying a debt", () => {
  it("records one expense and leaves EGP 6,800 with no reserve for the rest", async () => {
    const created = await debt();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    const cash = await cashRemaining();

    const repayment = await repay(created.id);

    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]).toMatchObject({ originalAmount: 800_000, paidAmount: 120_000, remainingAmount: 680_000 });
    expect(view.reservedThisCycle).toBe(0);
    expect(view.paidThisCycle).toBe(120_000);
    // The money left the budget once, and the channel was charged once.
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.available).toBe(before.available - 120_000);
    expect(after.debt).toBe(120_000);
    expect(await cashRemaining()).toBe(cash - 120_000);
    expect(repayment.replayed).toBe(false);
  });

  it("counts the repayment once in a fixed category", async () => {
    const created = await debt();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    await repay(created.id, { categoryId: rentId });

    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    // The reserve of the category is untouched and the money is gone once.
    expect(after.fixed).toBe(before.fixed);
    expect(after.variable).toBe(before.variable);
    expect(after.debt).toBe(120_000);
    expect(after.available).toBe(before.available - 120_000);
  });

  it("counts the repayment once in a variable category", async () => {
    const created = await debt();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    await repay(created.id, { categoryId: shoppingId });

    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.variable).toBe(before.variable);
    expect(after.debt).toBe(120_000);
    expect(after.available).toBe(before.available - 120_000);
  });

  it("refuses a repayment above what the debt still owes", async () => {
    const created = await debt();
    await expect(repay(created.id, { amount: 800_001 })).rejects.toBeInstanceOf(DebtValidationError);
    await expect(repay(created.id, { amount: 0 })).rejects.toBeInstanceOf(DebtValidationError);
    expect((await listDebts(db, userId, TODAY)).debts[0]!.remainingAmount).toBe(800_000);
  });

  it("refuses a repayment dated in the future", async () => {
    const created = await debt();
    await expect(repay(created.id, { date: "2027-02-01" })).rejects.toBeInstanceOf(DebtValidationError);
  });

  it("refuses a debt that is not this user's", async () => {
    await expect(repay(9999)).rejects.toBeInstanceOf(DebtNotFoundError);
  });

  it("is safe to retry: the same batch pays once", async () => {
    const created = await debt();
    const first = await repay(created.id, { batchId: "repay-once" });
    const second = await repay(created.id, { batchId: "repay-once" });

    expect(second.replayed).toBe(true);
    expect(second.repaymentId).toBe(first.repaymentId);
    expect(second.transactionId).toBe(first.transactionId);
    expect((await listDebts(db, userId, TODAY)).debts[0]!.remainingAmount).toBe(680_000);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(1);
  });

  it("refuses a batch that was already used for another record", async () => {
    const created = await debt();
    const other = await ownExpense({ batchId: "shared-batch" });

    await expect(repay(created.id, { batchId: "shared-batch" })).rejects.toBeInstanceOf(DebtValidationError);
    // The other record was not attached to the debt.
    expect((await listDebts(db, userId, TODAY)).debts[0]!.repayments).toHaveLength(0);
    expect(await db.getPersonalDebtRepaymentByTransaction(userId, other)).toBeNull();
  });

  it("rolls back when the channel has no money for it", async () => {
    const created = await debt();
    const cash = await cashRemaining();

    await expect(repay(created.id, { amount: cash + 1 })).rejects.toThrow();
    // Nothing was written: no expense, no repayment, and the debt is untouched.
    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]!.remainingAmount).toBe(800_000);
    expect(view.debts[0]!.repayments).toHaveLength(0);
    expect(await cashRemaining()).toBe(cash);
  });
});

describe("the preview", () => {
  it("answers what the repayment would do, and writes nothing", async () => {
    const created = await debt();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));

    const preview = await previewDebtRepayment(
      db,
      userId,
      created.id,
      { amount: 120_000, date: TODAY, categoryId: shoppingId },
      TODAY,
    );

    expect(preview).toMatchObject({
      debtId: created.id,
      amount: 120_000,
      remainingBefore: 800_000,
      remainingAfter: 680_000,
      defaultCategoryId: shoppingId,
      defaultChannelId: cash,
    });
    expect(preview.safeToSpendAfter.available).toBe(before.available - 120_000);
    expect(preview.safeToSpendBefore.available).toBe(before.available);
    // Nothing was written.
    expect((await listDebts(db, userId, TODAY)).debts[0]!.paidAmount).toBe(0);
  });

  it("refuses an amount above what the debt still owes", async () => {
    const created = await debt();
    await expect(
      previewDebtRepayment(db, userId, created.id, { amount: 900_000, date: TODAY }, TODAY),
    ).rejects.toBeInstanceOf(DebtValidationError);
  });
});

describe("linking an expense the user already recorded", () => {
  it("reduces the debt by the whole expense and does not charge the channel again", async () => {
    const created = await debt();
    const expense = await ownExpense({ amount: 120_000 });
    const cash = await cashRemaining();

    const repayment = await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    expect(repayment.replayed).toBe(false);
    expect(repayment.amount).toBe(120_000);
    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]).toMatchObject({ paidAmount: 120_000, remainingAmount: 680_000 });
    // The channel was charged when the expense was recorded, not again by the link.
    expect(await cashRemaining()).toBe(cash);
  });

  it("keeps the expense's own fields", async () => {
    const created = await debt();
    const expense = await ownExpense({ amount: 120_000, categoryId: rentId });
    await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    const repayment = (await listDebts(db, userId, TODAY)).debts[0]!.repayments[0]!;
    expect(repayment.amount).toBe(120_000);
    expect(repayment.categoryId).toBe(rentId);
    expect(repayment.date).toBe(TODAY);
    expect(repayment.channelName).toBe("Cash");
  });

  it("refuses an expense that is more than the debt still owes", async () => {
    const created = await debt();
    const expense = await ownExpense({ amount: 900_000 });
    await expect(linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY)).rejects.toBeInstanceOf(
      DebtValidationError,
    );
    expect((await listDebts(db, userId, TODAY)).debts[0]!.repayments).toHaveLength(0);
  });

  it("refuses an expense that already pays something else", async () => {
    const created = await debt();
    const other = await debt({ name: "Sara" });
    const expense = await ownExpense();
    await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    await expect(linkDebtExpense(db, userId, other.id, { transactionId: expense }, TODAY)).rejects.toBeInstanceOf(
      DebtConflictError,
    );
  });

  it("returns the same link when the same link is asked for again", async () => {
    const created = await debt();
    const expense = await ownExpense();
    const first = await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);
    const second = await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    expect(second.replayed).toBe(true);
    expect(second.repaymentId).toBe(first.repaymentId);
    expect((await listDebts(db, userId, TODAY)).debts[0]!.repayments).toHaveLength(1);
  });

  it("refuses a record that is not an expense of this user", async () => {
    const created = await debt();
    await expect(linkDebtExpense(db, userId, created.id, { transactionId: 9999 }, TODAY)).rejects.toBeInstanceOf(
      DebtNotFoundError,
    );
  });
});

describe("the picker", () => {
  it("offers the user's own live expenses", async () => {
    const created = await debt();
    const expense = await ownExpense({ amount: 120_000 });

    const view = await listLinkableDebtExpenses(db, userId, created.id, {}, TODAY);
    expect(view.remaining).toBe(800_000);
    expect(view.expenses.map((candidate) => candidate.id)).toContain(expense);
    expect(view.expenses.find((candidate) => candidate.id === expense)!.fits).toBe(true);
  });

  it("leaves out the expenses that already pay something", async () => {
    const created = await debt();
    const other = await debt({ name: "Sara" });
    const expense = await ownExpense();
    await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    const view = await listLinkableDebtExpenses(db, userId, other.id, {}, TODAY);
    expect(view.expenses.map((candidate) => candidate.id)).not.toContain(expense);
  });

  it("leaves out the expenses the user deleted", async () => {
    const created = await debt();
    const expense = await ownExpense();
    await deleteChannelAwareTxn(db, userId, expense);

    const view = await listLinkableDebtExpenses(db, userId, created.id, {}, TODAY);
    expect(view.expenses.map((candidate) => candidate.id)).not.toContain(expense);
  });

  it("says what does not fit what the debt still owes", async () => {
    const created = await debt();
    await ownExpense({ amount: 900_000 });
    const view = await listLinkableDebtExpenses(db, userId, created.id, {}, TODAY);
    expect(view.expenses.every((candidate) => candidate.fits === false)).toBe(true);
  });

  it("leaves out the expenses dated in the future: they are not paid yet", async () => {
    const created = await debt();
    const ahead = await ownExpense({ date: "2027-02-01" });

    const view = await listLinkableDebtExpenses(db, userId, created.id, {}, TODAY);
    expect(view.expenses.map((candidate) => candidate.id)).not.toContain(ahead);
  });

  it("refuses to link an expense dated in the future", async () => {
    const created = await debt();
    const ahead = await ownExpense({ date: "2027-02-01" });

    await expect(linkDebtExpense(db, userId, created.id, { transactionId: ahead }, TODAY)).rejects.toBeInstanceOf(
      DebtValidationError,
    );
    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({
      paidAmount: 0,
      remainingAmount: 800_000,
    });
  });
});

describe("undo and unlink", () => {
  it("undoes a recorded repayment: the link and the expense go together", async () => {
    const created = await debt();
    const repayment = await repay(created.id);

    expect(await undoDebtRepayment(db, userId, repayment.repaymentId, TODAY)).toBe(true);

    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]).toMatchObject({ paidAmount: 0, remainingAmount: 800_000 });
    expect(view.debts[0]!.repayments).toHaveLength(0);
    // The expense the debt created is gone: the Ledger's Undo brings it back as ordinary spending.
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(0);
  });

  it("undoes a link without touching the expense", async () => {
    const created = await debt();
    const expense = await ownExpense();
    const repayment = await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    expect(await undoDebtRepayment(db, userId, repayment.repaymentId, TODAY)).toBe(true);

    expect((await listDebts(db, userId, TODAY)).debts[0]!.remainingAmount).toBe(800_000);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(1);
  });

  it("unlinks a repayment and keeps the expense as ordinary spending", async () => {
    const created = await debt();
    const expense = await ownExpense();
    const repayment = await linkDebtExpense(db, userId, created.id, { transactionId: expense }, TODAY);

    expect(await unlinkDebtRepayment(db, userId, repayment.repaymentId)).toBe(true);

    expect((await listDebts(db, userId, TODAY)).debts[0]!.remainingAmount).toBe(800_000);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(1);
  });
});

describe("before the migration", () => {
  /**
   * A database whose debt tables are not there yet, the way a server that has not run the
   * migration is: the catalog says the tables are missing.
   */
  function withoutDebtTables(base: Db): Db {
    const wrap = (inner: Db): Db =>
      new Proxy(inner, {
        get(target, property, receiver) {
          if (property === "columnExists") {
            return async (table: string, column: string) =>
              table.startsWith("personal_debt") ? false : target.columnExists(table, column);
          }
          if (property === "transaction") {
            return async (fn: (tx: Db) => unknown) => target.transaction((tx) => fn(wrap(tx)));
          }
          const value = Reflect.get(target, property, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) as Db;
    return wrap(base);
  }

  it("reads as if no debt was ever created", async () => {
    const before = withoutDebtTables(db);
    const view = await listDebts(before, userId, TODAY);
    expect(view.debts).toEqual([]);
    expect(view.reservedThisCycle).toBe(0);
  });

  it("refuses to create a debt", async () => {
    const before = withoutDebtTables(db);
    await expect(createPersonalDebt(before, userId, { name: "Ahmed", originalAmount: 800_000 })).rejects.toBeInstanceOf(
      DebtValidationError,
    );
  });

  it("refuses to record a repayment", async () => {
    const before = withoutDebtTables(db);
    await expect(
      payPersonalDebt(before, userId, 1, {
        amount: 120_000,
        date: TODAY,
        categoryId: shoppingId,
        spendingChannelId: cash,
        batchId: "before-migration",
      }, TODAY),
    ).rejects.toBeInstanceOf(DebtValidationError);
  });

  it("refuses to link an expense", async () => {
    const before = withoutDebtTables(db);
    await expect(linkDebtExpense(before, userId, 1, { transactionId: 1 }, TODAY)).rejects.toBeInstanceOf(
      DebtValidationError,
    );
  });
});

describe("the Ledger flow", () => {
  it("follows the repayment when its expense is corrected", async () => {
    const created = await debt();
    const repayment = await repay(created.id, { amount: 120_000 });

    await syncDebtRepaymentAmount(db, userId, repayment.transactionId, 60_000);

    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({
      paidAmount: 60_000,
      remainingAmount: 740_000,
    });
  });

  it("refuses a correction that would pay more than the debt was owed", async () => {
    const created = await debt();
    const repayment = await repay(created.id, { amount: 120_000 });

    await expect(syncDebtRepaymentAmount(db, userId, repayment.transactionId, 900_000)).rejects.toBeInstanceOf(
      DebtValidationError,
    );
    expect((await listDebts(db, userId, TODAY)).debts[0]!.paidAmount).toBe(120_000);
  });

  it("leaves an ordinary expense alone", async () => {
    const expense = await ownExpense();
    await expect(syncDebtRepaymentAmount(db, userId, expense, 900_000)).resolves.toBeUndefined();
  });

  it("counts a deleted repayment no more, and brings it back with a restore", async () => {
    const created = await debt();
    const repayment = await repay(created.id, { amount: 120_000 });

    await deleteChannelAwareTxn(db, userId, repayment.transactionId);
    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({
      paidAmount: 0,
      remainingAmount: 800_000,
    });

    expect(await restoreChannelAwareTxn(db, userId, repayment.transactionId)).toBe(true);
    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({
      paidAmount: 120_000,
      remainingAmount: 680_000,
    });
  });

  it("refuses a restore that would pay more than the debt was owed", async () => {
    const created = await debt();
    const first = await repay(created.id, { amount: 700_000, batchId: "first-repay" });
    const second = await repay(created.id, { amount: 100_000, batchId: "second-repay" });

    await deleteChannelAwareTxn(db, userId, second.transactionId);
    // The first repayment grows while the second one is away: the restored one would overpay.
    await syncDebtRepaymentAmount(db, userId, first.transactionId, 750_000);
    await expect(restoreChannelAwareTxn(db, userId, second.transactionId)).rejects.toBeInstanceOf(
      DebtValidationError,
    );
    // The refused restore left the expense deleted and the debt as it was.
    expect(await db.getTxn(userId, second.transactionId)).toBeNull();
    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({
      paidAmount: 750_000,
      remainingAmount: 50_000,
    });
  });
});

describe("a debt's repay-by reminder", () => {
  it("refuses to lower a debt below its still-standing schedule", async () => {
    const created = await debt();
    await schedulePersonalDebt(
      db,
      userId,
      created.id,
      {
        schedule: [
          { dueDate: "2027-01-20", plannedAmount: 400_000 },
          { dueDate: "2027-02-20", plannedAmount: 400_000 },
        ],
        total: 800_000,
        finishDate: "2027-02-20",
      },
      TODAY,
    );

    await expect(
      updatePersonalDebt(db, userId, created.id, { originalAmount: 500_000 }, TODAY),
    ).rejects.toThrow("amount is below the outstanding scheduled dues");
    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({ originalAmount: 800_000 });
    await repay(created.id);
    await expect(updatePersonalDebt(db, userId, created.id, { originalAmount: 799_999 }, TODAY))
      .rejects.toThrow("amount is below the outstanding scheduled dues");
    await updatePersonalDebt(db, userId, created.id, { originalAmount: 900_000 }, TODAY);
    expect((await listDebts(db, userId, TODAY)).debts[0]).toMatchObject({
      remainingAmount: 780_000,
      schedule: { unpaidAmount: 680_000 },
    });
  });

  it("stores an optional date, allows one that already passed, and clears it", async () => {
    const created = await createPersonalDebt(db, userId, {
      name: "Ahmed",
      originalAmount: 800_000,
      repayByDate: "2026-12-01",
    });
    expect(created.repayByDate).toBe("2026-12-01");

    const moved = await updatePersonalDebt(db, userId, created.id, { repayByDate: "2027-02-01" }, TODAY);
    expect(moved.repayByDate).toBe("2027-02-01");

    const cleared = await updatePersonalDebt(db, userId, created.id, { repayByDate: null }, TODAY);
    expect(cleared.repayByDate).toBeNull();
    expect((await listDebts(db, userId, TODAY)).debts[0]!.repayByDate).toBeNull();
  });

  it("never reserves money or moves Safe-to-Spend", async () => {
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    const created = await createPersonalDebt(db, userId, {
      name: "Ahmed",
      originalAmount: 800_000,
      repayByDate: "2026-12-01",
    });
    const view = await listDebts(db, userId, TODAY);
    expect(view.reservedThisCycle).toBe(0);
    expect(view.nextDue).toBeNull();
    expect(view.debts[0]!.schedule).toBeNull();
    expect(safeToSpend(await buildSnapshot(db, userId, TODAY))).toEqual(before);

    await updatePersonalDebt(db, userId, created.id, { repayByDate: "2027-01-11" }, TODAY);
    const after = await listDebts(db, userId, TODAY);
    expect(after.reservedThisCycle).toBe(0);
    expect(safeToSpend(await buildSnapshot(db, userId, TODAY))).toEqual(before);
  });

  it("refuses an impossible date and an amount below what was already repaid", async () => {
    const created = await debt();
    await expect(
      createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 100, repayByDate: "2027-02-30" }),
    ).rejects.toBeInstanceOf(DebtValidationError);
    await expect(
      updatePersonalDebt(db, userId, created.id, { repayByDate: "not-a-date" }, TODAY),
    ).rejects.toBeInstanceOf(DebtValidationError);
    await repay(created.id, { amount: 120_000 });
    await expect(
      updatePersonalDebt(db, userId, created.id, { originalAmount: 100_000 }, TODAY),
    ).rejects.toBeInstanceOf(DebtValidationError);
    await expect(
      updatePersonalDebt(db, userId, 9999, { name: "Nobody" }, TODAY),
    ).rejects.toBeInstanceOf(DebtNotFoundError);
  });
});

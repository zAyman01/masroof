import { projectChannelCycle } from "@masroof/domain/channel-ledger";
import { completedCycles, cycleFor } from "@masroof/domain/cycle";
import { describe, expect, it } from "vitest";
import { createUser, ensureSalary, getUser, listTxns } from "../db/repo";
import { MemoryDb } from "../db/memory";
import { getCategories } from "../db/categories";
import {
  ChannelLedgerConflict,
  channelOverview,
  deleteChannelAwareTxn,
  findRecoverableIncome,
  insertChannelAwareTxns,
  insertChannelTransfer,
  recoverIncomeReceivingChannel,
  renameSpendingChannel,
  replaceSpendingChannels,
  saveChannelSetup,
  saveRecurringChannelSplit,
  undoChannelAwareTxns,
  updateChannelAwareTxn,
} from "./channel-ledger";
import { createGoal, contributeToGoal } from "./goals";
import { todayCairo } from "../lib/today";

const today = todayCairo();
const cycle = cycleFor(today, 1);

async function setup(channelNames = ["Cash", "Spending", "Savings"]) {
  const db = new MemoryDb();
  await db.seedCategories();
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 0, payDay: 1 });
  await replaceSpendingChannels(db, userId, channelNames);
  const channels = await db.listSpendingChannels(userId);
  const categories = await getCategories(db);
  return { db, userId, channels, incomeCategory: categories.find((c) => c.key === "salary")!, expenseCategory: categories.find((c) => c.key === "other")! };
}

function idFor(channels: Array<{ id: number; kindName: string }>, kindName: string): number {
  return channels.find((channel) => channel.kindName === kindName)!.id;
}

describe("Channel Ledger invariants", () => {
  it("replays a full salary split without counting income or transfers twice", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const spending = idFor(channels, "Spending");
    const savings = idFor(channels, "Savings");

    await insertChannelAwareTxns(db, userId, "salary-batch", [
      { date: today, amount: 3000, type: "income", categoryId: incomeCategory.id, spendingChannelId: spending, merchantNorm: "salary", note: "", source: "salary" },
    ]);
    await insertChannelTransfer(db, userId, { date: today, amount: 1000, fromChannelId: spending, toChannelId: cash, batchId: "to-cash" });
    await insertChannelTransfer(db, userId, { date: today, amount: 500, fromChannelId: spending, toChannelId: savings, batchId: "to-savings" });
    await insertChannelAwareTxns(db, userId, "cash-expense", [
      { date: today, amount: 200, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);
    await insertChannelAwareTxns(db, userId, "spending-expense", [
      { date: today, amount: 400, type: "expense", categoryId: expenseCategory.id, spendingChannelId: spending, merchantNorm: "", note: "", source: "form" },
    ]);
    await insertChannelTransfer(db, userId, { date: today, amount: 300, fromChannelId: savings, toChannelId: spending, batchId: "from-savings" });

    const projection = projectChannelCycle(
      channels.map((channel) => channel.id),
      await listTxns(db, userId, cycle.start, cycle.end),
      (await db.listChannelTransfers(userId, cycle.start, cycle.end)).map((transfer) => ({
        id: transfer.id,
        amount: transfer.amount,
        fromChannelId: transfer.fromChannelId,
        toChannelId: transfer.toChannelId,
      })),
    );

    expect(projection.channels.find((channel) => channel.channelId === cash)?.remaining).toBe(800);
    expect(projection.channels.find((channel) => channel.channelId === spending)?.remaining).toBe(1400);
    expect(projection.channels.find((channel) => channel.channelId === savings)?.remaining).toBe(200);
    expect(projection.totalIncome).toBe(3000);
    expect(projection.totalExpenses).toBe(600);
    expect(projection.totalRemaining).toBe(2400);
  });

  it("rejects insufficient expense without saving it", async () => {
    const { db, userId, channels, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");

    await expect(
      insertChannelAwareTxns(db, userId, "overdraw", [
        { date: today, amount: 100, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
      ]),
    ).rejects.toBeInstanceOf(ChannelLedgerConflict);

    expect(await listTxns(db, userId, cycle.start, cycle.end)).toHaveLength(0);
  });

  it("rejects retroactive income removal when replay would overdraw", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const incomeIds = await insertChannelAwareTxns(db, userId, "income", [
      { date: today, amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);
    await insertChannelAwareTxns(db, userId, "expense", [
      { date: today, amount: 50, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);

    await expect(deleteChannelAwareTxn(db, userId, incomeIds[0]!)).rejects.toBeInstanceOf(ChannelLedgerConflict);
    await expect(updateChannelAwareTxn(db, userId, incomeIds[0]!, { amount: 25 })).rejects.toBeInstanceOf(ChannelLedgerConflict);
  });

  it("serializes concurrent channel spending so only recorded inflow can fund one claim", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    await insertChannelAwareTxns(db, userId, "income", [
      { date: today, amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);

    const attempts = await Promise.allSettled([
      insertChannelAwareTxns(db, userId, "expense-a", [
        { date: today, amount: 75, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
      ]),
      insertChannelAwareTxns(db, userId, "expense-b", [
        { date: today, amount: 75, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
      ]),
    ]);

    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
  });

  it("atomically undoes saved and restores deleted records in Telegram-style undo", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const incomeAndExpense = await insertChannelAwareTxns(db, userId, "telegram-batch", [
      { date: today, amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "text" },
      { date: today, amount: 50, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "text" },
    ]);

    await expect(undoChannelAwareTxns(db, userId, [incomeAndExpense[0]!], [])).rejects.toBeInstanceOf(ChannelLedgerConflict);
    expect((await db.getTxnChannelState(userId, incomeAndExpense[0]!))?.deletedAt).toBeNull();

    await undoChannelAwareTxns(db, userId, incomeAndExpense, []);
    expect(await db.getTxnChannelState(userId, incomeAndExpense[0]!)).toMatchObject({ deletedAt: expect.any(Number) });
    expect(await db.getTxnChannelState(userId, incomeAndExpense[1]!)).toMatchObject({ deletedAt: expect.any(Number) });

    await undoChannelAwareTxns(db, userId, [], incomeAndExpense);
    expect(await db.getTxnChannelState(userId, incomeAndExpense[0]!)).toMatchObject({ deletedAt: null });
    expect(await db.getTxnChannelState(userId, incomeAndExpense[1]!)).toMatchObject({ deletedAt: null });
  });

  it("rejects stale edits when an expected revision was supplied", async () => {
    const { db, userId, expenseCategory } = await setup();
    const ids = await db.insertTxns(userId, "legacy", [
      { date: today, amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);
    const id = ids[0]!;

    expect(await updateChannelAwareTxn(db, userId, id, { note: "first", expectedRevision: 1 })).toBe(true);
    await expect(updateChannelAwareTxn(db, userId, id, { note: "stale", expectedRevision: 1 })).rejects.toMatchObject({ reason: "stale_record" });
    expect(await updateChannelAwareTxn(db, userId, id, { note: "fresh", expectedRevision: 2 })).toBe(true);
  });

  it("moves a legacy unassigned record only when channel replay remains valid", async () => {
    const { db, userId, channels, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const ids = await db.insertTxns(userId, "legacy", [
      { date: today, amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);

    await expect(updateChannelAwareTxn(db, userId, ids[0]!, { spendingChannelId: cash })).rejects.toBeInstanceOf(ChannelLedgerConflict);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31"))[0]?.spendingChannelId).toBeNull();
  });

  it("records a new record without a channel against the last-used channel, never Unassigned", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    await insertChannelAwareTxns(db, userId, "seed-income", [
      { date: today, amount: 500, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "seed", note: "", source: "form" },
    ]);
    await db.updateUser(userId, { lastSpendingChannelId: cash });

    await insertChannelAwareTxns(db, userId, "no-channel", [
      { date: today, amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);

    const saved = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((transaction) => transaction.type === "expense");
    expect(saved).toMatchObject([{ spendingChannelId: cash }]);
  });

  it("falls back to the income source when no channel was used before", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const source = idFor(channels, "Spending");
    await insertChannelAwareTxns(db, userId, "seed-income", [
      { date: today, amount: 500, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "seed", note: "", source: "form" },
    ]);
    await db.updateUser(userId, { incomeReceivingChannelId: source });

    const ids = await insertChannelAwareTxns(db, userId, "no-channel", [
      { date: today, amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);

    expect((await db.getTxnChannelState(userId, ids[0]!))?.spendingChannelId).toBe(source);
  });
});

describe("Income Split allocation", () => {
  async function setupWithSource(income: number) {
    const base = await setup();
    const { db, userId, channels, incomeCategory } = base;
    const source = idFor(channels, "Spending");
    await db.updateUser(userId, { incomeReceivingChannelId: source });
    await insertChannelAwareTxns(db, userId, "income", [
      { date: today, amount: income, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "salary", note: "", source: "salary" },
    ]);
    return { ...base, source };
  }

  it("derives the percentage split into the current cycle and snapshots it without transfers", async () => {
    const { db, userId, channels, source } = await setupWithSource(1001);
    const cash = idFor(channels, "Cash");
    const savings = idFor(channels, "Savings");

    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "percentage",
      destinations: [{ channelId: cash, shareBasisPoints: 3333 }, { channelId: savings, shareBasisPoints: 3334 }],
    });

    const overview = await channelOverview(db, userId, today, today);
    const byId = new Map(overview.channels.map((channel) => [channel.channelId, channel]));
    expect(byId.get(cash)).toMatchObject({ applied: 333, requested: 333 });
    expect(byId.get(savings)).toMatchObject({ applied: 333, requested: 333 });
    expect(overview.allocation.allocated).toBe(666);
    expect(overview.allocation.sourceRetained).toBe(335);
    expect(await db.listChannelTransfers(userId, cycle.start, cycle.end)).toHaveLength(0);
    expect(await db.listChannelAllocations(userId, cycle.start)).toHaveLength(2);
  });

  it("applies flat amounts proportionally when the cycle income cannot fund them", async () => {
    const { db, userId, channels, source } = await setupWithSource(4000);
    const cash = idFor(channels, "Cash");
    const savings = idFor(channels, "Savings");

    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "flat_amount",
      destinations: [{ channelId: cash, flatAmount: 5000 }, { channelId: savings, flatAmount: 4000 }],
    });

    const overview = await channelOverview(db, userId, today, today);
    const byId = new Map(overview.channels.map((channel) => [channel.channelId, channel]));
    expect(byId.get(cash)).toMatchObject({ requested: 5000, applied: 2222 });
    expect(byId.get(savings)).toMatchObject({ requested: 4000, applied: 1777 });
    expect(overview.allocation.requested).toBe(9000);
    expect(overview.allocation.allocated).toBe(3999);
  });

  it("re-derives the current cycle when income changes", async () => {
    const { db, userId, channels, source, incomeCategory } = await setupWithSource(4000);
    const cash = idFor(channels, "Cash");
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "flat_amount",
      destinations: [{ channelId: cash, flatAmount: 2000 }],
    });
    expect((await channelOverview(db, userId, today, today)).allocation.allocated).toBe(2000);

    await insertChannelAwareTxns(db, userId, "raise", [
      { date: today, amount: 1000, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "bonus", note: "", source: "form" },
    ]);
    expect((await channelOverview(db, userId, today, today)).allocation.allocated).toBe(2000);
  });

  it("rejects a split edit that would overdraw the source", async () => {
    const { db, userId, channels, source, expenseCategory } = await setupWithSource(1000);
    const cash = idFor(channels, "Cash");
    await insertChannelAwareTxns(db, userId, "rent", [
      { date: today, amount: 900, type: "expense", categoryId: expenseCategory.id, spendingChannelId: source, merchantNorm: "", note: "", source: "form" },
    ]);

    await expect(
      saveRecurringChannelSplit(db, userId, { sourceChannelId: source, mode: "percentage", destinations: [{ channelId: cash, shareBasisPoints: 5000 }] }),
    ).rejects.toMatchObject({ reason: "insufficient_channel_funds" });
  });

  it("keeps a past cycle's frozen snapshot instead of re-deriving it", async () => {
    const { db, userId, channels, source } = await setupWithSource(1000);
    const cash = idFor(channels, "Cash");
    const past = completedCycles(today, 1, 1)[0]!;

    await db.replaceChannelAllocations(userId, past.start, [
      { sourceChannelId: source, channelId: cash, mode: "flat_amount", requestedAmount: 123, appliedAmount: 123 },
    ]);
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "flat_amount",
      destinations: [{ channelId: cash, flatAmount: 900 }],
    });

    const overview = await channelOverview(db, userId, past.start, today);
    expect(overview.channels.find((channel) => channel.channelId === cash)).toMatchObject({ applied: 123, requested: 123 });
  });
});

describe("Channel setup + Income Receiving Channel recovery", () => {
  it("saves Payroll Visa + percentage split atomically with persistent income source", async () => {
    const { db, userId } = await setup([]);
    const saved = await saveChannelSetup(db, userId, {
      kindNames: ["Payroll Visa", "Cash", "Savings"],
      incomeReceivingChannelKindName: "Payroll Visa",
      incomeSplit: {
        mode: "percentage",
        destinations: [{ kindName: "Cash", shareBasisPoints: 3000 }, { kindName: "Savings", shareBasisPoints: 2000 }],
      },
    });

    const sourceId = saved.incomeReceivingChannelId!;
    expect(saved.spendingChannels.find((channel) => channel.id === sourceId)?.kindName).toBe("Payroll Visa");
    expect((await getUser(db, userId)).incomeReceivingChannelId).toBe(sourceId);
    expect(await db.listRecurringChannelSplits(userId)).toMatchObject([
      {
        sourceChannelId: sourceId,
        mode: "percentage",
        destinations: expect.arrayContaining([
          expect.objectContaining({ shareBasisPoints: 3000 }),
          expect.objectContaining({ shareBasisPoints: 2000 }),
        ]),
      },
    ]);
  });

  it("requires the income receiving channel, keeps the source when the split is disabled, and adopts unassigned income", async () => {
    const { db, userId, incomeCategory } = await setup([]);
    const legacySalary = await db.insertTxns(userId, "legacy-salary", [
      { date: today, amount: 3000, type: "income", categoryId: incomeCategory.id, merchantNorm: "salary", note: "", source: "salary" },
    ]);

    await expect(
      saveChannelSetup(db, userId, { kindNames: ["Payroll Visa"], incomeReceivingChannelKindName: "", incomeSplit: null }),
    ).rejects.toMatchObject({ name: "ChannelTransferValidationError" });

    const saved = await saveChannelSetup(db, userId, {
      kindNames: ["Payroll Visa", "Cash"],
      incomeReceivingChannelKindName: "Payroll Visa",
      incomeSplit: { mode: "flat_amount", destinations: [{ kindName: "Cash", flatAmount: 5000 }] },
    });
    expect(await db.listRecurringChannelSplits(userId)).toHaveLength(1);
    expect((await db.getTxnChannelState(userId, legacySalary[0]!))?.spendingChannelId).toBe(saved.incomeReceivingChannelId);

    await saveChannelSetup(db, userId, { kindNames: ["Payroll Visa", "Cash"], incomeReceivingChannelKindName: "Payroll Visa", incomeSplit: null });
    expect(await db.listRecurringChannelSplits(userId)).toHaveLength(0);
    expect((await getUser(db, userId)).incomeReceivingChannelId).not.toBeNull();
  });

  it("rejects incomplete source/destination and rolls back earlier changes", async () => {
    const { db, userId } = await setup([]);
    await expect(
      saveChannelSetup(db, userId, { kindNames: ["Payroll Visa"], incomeReceivingChannelKindName: "Payroll Visa", incomeSplit: null }),
    ).resolves.toMatchObject({ incomeReceivingChannelId: expect.any(Number) });

    const before = await getUser(db, userId);
    await expect(
      saveChannelSetup(db, userId, {
        kindNames: ["Payroll Visa", "Cash", "Savings"],
        incomeReceivingChannelKindName: "Payroll Visa",
        incomeSplit: { mode: "percentage", destinations: [{ kindName: "Cash", shareBasisPoints: 6000 }, { kindName: "Savings", shareBasisPoints: 5000 }] },
      }),
    ).rejects.toMatchObject({ name: "ChannelTransferValidationError" });

    expect(await getUser(db, userId)).toEqual(before);
    expect((await db.listSpendingChannels(userId, true)).map((channel) => channel.kindName)).toEqual(["Payroll Visa"]);
  });

  it("recovers existing currently unassigned income without creating duplicate income", async () => {
    const { db, userId, incomeCategory } = await setup([]);
    const incomeIds = await db.insertTxns(userId, "existing-salary", [
      { date: today, amount: 3000, type: "income", categoryId: incomeCategory.id, merchantNorm: "salary", note: "", source: "salary" },
    ]);
    const recoverable = await findRecoverableIncome(db, userId, today);
    expect(recoverable.map((income) => income.id)).toContain(incomeIds[0]!);

    await recoverIncomeReceivingChannel(db, userId, incomeIds[0]!, await createSourceChannel(db, userId), today);
    expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toHaveLength(1);
    expect((await listTxns(db, userId, today, today))[0]?.spendingChannelId).not.toBeNull();
    await expect(recoverIncomeReceivingChannel(db, userId, incomeIds[0]!, (await getUser(db, userId)).incomeReceivingChannelId!, today)).rejects.toMatchObject({
      name: "ChannelTransferValidationError",
    });
  });

  it("rejects recovery for expenses", async () => {
    const { db, userId, expenseCategory } = await setup([]);
    const expenseIds = await db.insertTxns(userId, "expense", [
      { date: today, amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);
    const sourceChannelId = await createSourceChannel(db, userId);
    await expect(recoverIncomeReceivingChannel(db, userId, expenseIds[0]!, sourceChannelId, today)).rejects.toMatchObject({ name: "ChannelTransferValidationError" });
  });

  it("reconciles income source + recurring references when replacing selected kinds", async () => {
    const { db, userId } = await setup([]);
    await saveChannelSetup(db, userId, {
      kindNames: ["Payroll Visa", "Cash", "Savings"],
      incomeReceivingChannelKindName: "Payroll Visa",
      incomeSplit: { mode: "percentage", destinations: [{ kindName: "Cash", shareBasisPoints: 5000 }, { kindName: "Savings", shareBasisPoints: 5000 }] },
    });

    await replaceSpendingChannels(db, userId, ["Cash"]);

    expect((await getUser(db, userId)).incomeReceivingChannelId).toBeNull();
    expect(await db.listRecurringChannelSplits(userId)).toHaveLength(0);
    expect(await db.listSpendingChannels(userId, true)).toMatchObject([expect.objectContaining({ kindName: "Cash" })]);
  });

  it("applies Income Receiving Channel to newly created salary but not retroactively to existing salary", async () => {
    const { db, userId, incomeCategory } = await setup([]);
    const legacyCycle = cycleFor(today, 1);
    await db.insertTxns(userId, `salary:${legacyCycle.start}`, [
      { date: legacyCycle.start, amount: 3000, type: "income", categoryId: incomeCategory.id, merchantNorm: "salary", note: "", source: "salary" },
    ]);

    const sourceChannelId = await createSourceChannel(db, userId);
    await db.updateUser(userId, { incomeReceivingChannelId: sourceChannelId, salary: 3000 });
    await ensureSalary(db, userId, legacyCycle);
    const existingSalary = (await listTxns(db, userId, legacyCycle.start, legacyCycle.end)).find((transaction) => transaction.type === "income");
    expect(existingSalary?.spendingChannelId).toBeNull();

    const future = cycleFor(`${Number(today.slice(0, 4)) + 1}-01-01`, 1);
    await ensureSalary(db, userId, future);
    const newSalary = (await listTxns(db, userId, future.start, future.end)).find((transaction) => transaction.type === "income");
    expect(newSalary?.spendingChannelId).toBe(sourceChannelId);
  });
});

describe("Goal claims against a Savings channel", () => {
  async function setupWithSavingsMoney() {
    const base = await setup(["Payroll", "Cash", "Savings"]);
    const { db, userId, channels, incomeCategory } = base;
    const source = idFor(channels, "Payroll");
    const savings = idFor(channels, "Savings");
    await db.updateUser(userId, { incomeReceivingChannelId: source });
    await insertChannelAwareTxns(db, userId, "income", [
      { date: today, amount: 10000, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "salary", note: "", source: "salary" },
    ]);
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "flat_amount",
      destinations: [{ channelId: savings, flatAmount: 5000 }],
    });
    return { ...base, source, savings };
  }

  const deadline = `${Number(today.slice(0, 4)) + 1}-01-01`;

  it("claims existing savings first and transfers only the shortfall", async () => {
    const { db, userId, savings, source } = await setupWithSavingsMoney();
    const goal = await createGoal(db, userId, today, {
      name: "Laptop",
      target: 20000,
      saved: 0,
      deadline,
      monthlyContribution: 0,
      savingsChannelId: savings,
    });

    const result = await contributeToGoal(db, userId, today, goal.id, 6000, "goal-1");
    expect(result).toMatchObject({ claimed: 5000, transferred: 1000 });

    const overview = await channelOverview(db, userId, today, today);
    expect(overview.goals.find((candidate) => candidate.id === goal.id)?.saved).toBe(6000);
    expect(overview.savings.actual).toBe(6000);
    expect(overview.savings.claimed).toBe(6000);
    expect(overview.savings.unattributed).toBe(0);
    expect(overview.channels.find((channel) => channel.channelId === source)?.remaining).toBe(4000);
  });

  it("rejects a contribution above the goal target and to an archived channel", async () => {
    const { db, userId, savings } = await setupWithSavingsMoney();
    const goal = await createGoal(db, userId, today, {
      name: "Mobile",
      target: 1000,
      saved: 0,
      deadline,
      monthlyContribution: 0,
      savingsChannelId: savings,
    });

    await expect(contributeToGoal(db, userId, today, goal.id, 2000, "too-much")).rejects.toMatchObject({ name: "GoalValidationError" });
    await db.setSpendingChannelArchived(userId, savings, true);
    await expect(contributeToGoal(db, userId, today, goal.id, 100, "archived")).rejects.toMatchObject({ name: "GoalValidationError" });
  });

  it("records an existing saved balance as an opening entry at creation", async () => {
    const { db, userId, savings } = await setupWithSavingsMoney();
    await createGoal(db, userId, today, {
      name: "Camera",
      target: 10000,
      saved: 2000,
      deadline,
      monthlyContribution: 0,
      savingsChannelId: savings,
    });

    const openings = await db.listChannelOpenings(userId);
    expect(openings).toMatchObject([{ channelId: savings, amount: 2000 }]);
    const overview = await channelOverview(db, userId, today, today);
    expect(overview.savings.actual).toBe(7000);
    expect(overview.savings.claimed).toBe(2000);
  });

  it("renames a channel in place and keeps its records attached", async () => {
    const { db, userId, channels, incomeCategory } = await setup();
    const cash = idFor(channels, "Cash");
    await insertChannelAwareTxns(db, userId, "income", [
      { date: today, amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);

    const renamed = await renameSpendingChannel(db, userId, cash, "Wallet");
    expect(renamed).toMatchObject({ id: cash, kindName: "Wallet", normalizedKindName: "wallet" });
    expect((await listTxns(db, userId, cycle.start, cycle.end)).every((txn) => txn.spendingChannelId === cash)).toBe(true);
  });

  it("rejects renaming a channel onto another channel's name", async () => {
    const { db, userId, channels } = await setup();
    const cash = idFor(channels, "Cash");

    await expect(renameSpendingChannel(db, userId, cash, "spending")).rejects.toMatchObject({ name: "ChannelTransferValidationError" });
  });
});

async function createSourceChannel(db: MemoryDb, userId: number): Promise<number> {
  const existing = (await db.listSpendingChannels(userId, true)).find((channel) => channel.kindName === "Payroll Visa");
  return existing?.id ?? db.createSpendingChannel(userId, "Payroll Visa", "payroll visa").then((channel) => channel.id);
}

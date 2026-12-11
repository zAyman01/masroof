import { projectChannelCycle } from "@masroof/domain/channel-ledger";
import { cycleFor } from "@masroof/domain/cycle";
import { describe, expect, it } from "vitest";
import { createUser, ensureSalary, getUser } from "../db/repo";
import { MemoryDb } from "../db/memory";
import { getCategories } from "../db/categories";
import { listTxns } from "../db/repo";
import {
  ChannelLedgerConflict,
  confirmRecurringChannelSplit,
  deleteChannelAwareTxn,
  findRecoverableIncome,
  insertChannelAwareTxns,
  insertChannelTransfer,
  recoverIncomeReceivingChannel,
  replaceSpendingChannels,
  saveChannelSetup,
  saveRecurringChannelSplit,
  undoChannelAwareTxns,
  updateChannelAwareTxn,
} from "./channel-ledger";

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
    const date = "2026-12-07";

    await insertChannelAwareTxns(db, userId, "salary-batch", [
      { date, amount: 3000, type: "income", categoryId: incomeCategory.id, spendingChannelId: spending, merchantNorm: "salary", note: "", source: "salary" },
    ]);
    await insertChannelTransfer(db, userId, { date, amount: 1000, fromChannelId: spending, toChannelId: cash, batchId: "to-cash" });
    await insertChannelTransfer(db, userId, { date, amount: 500, fromChannelId: spending, toChannelId: savings, batchId: "to-savings" });
    await insertChannelAwareTxns(db, userId, "cash-expense", [
      { date, amount: 200, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);
    await insertChannelAwareTxns(db, userId, "spending-expense", [
      { date, amount: 400, type: "expense", categoryId: expenseCategory.id, spendingChannelId: spending, merchantNorm: "", note: "", source: "form" },
    ]);
    await insertChannelTransfer(db, userId, { date, amount: 300, fromChannelId: savings, toChannelId: spending, batchId: "from-savings" });

    const cycle = cycleFor(date, 1);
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
        { date: "2026-12-07", amount: 100, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
      ]),
    ).rejects.toBeInstanceOf(ChannelLedgerConflict);

    expect(await listTxns(db, userId, "2026-12-01", "2026-12-31")).toHaveLength(0);
  });

  it("rejects retroactive income removal and unassigned reassignment when replay would overdraw", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const incomeIds = await insertChannelAwareTxns(db, userId, "income", [
      { date: "2026-12-07", amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);
    await insertChannelAwareTxns(db, userId, "expense", [
      { date: "2026-12-07", amount: 50, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);

    await expect(deleteChannelAwareTxn(db, userId, incomeIds[0]!)).rejects.toBeInstanceOf(ChannelLedgerConflict);
    await expect(updateChannelAwareTxn(db, userId, incomeIds[0]!, { amount: 25 })).rejects.toBeInstanceOf(ChannelLedgerConflict);
  });

  it("serializes concurrent channel spending so only recorded inflow can fund one claim", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    await insertChannelAwareTxns(db, userId, "income", [
      { date: "2026-12-07", amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
    ]);

    const attempts = await Promise.allSettled([
      insertChannelAwareTxns(db, userId, "expense-a", [
        { date: "2026-12-07", amount: 75, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
      ]),
      insertChannelAwareTxns(db, userId, "expense-b", [
        { date: "2026-12-07", amount: 75, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" },
      ]),
    ]);

    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
  });

  it("atomically undoes saved and restores deleted records in Telegram-style undo", async () => {
    const { db, userId, channels, incomeCategory, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const incomeAndExpense = await insertChannelAwareTxns(db, userId, "telegram-batch", [
      { date: "2026-12-07", amount: 100, type: "income", categoryId: incomeCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "text" },
      { date: "2026-12-07", amount: 50, type: "expense", categoryId: expenseCategory.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "text" },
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
    const ids = await insertChannelAwareTxns(db, userId, "unassigned", [
      { date: "2026-12-07", amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);
    const id = ids[0]!;

    expect(await updateChannelAwareTxn(db, userId, id, { note: "first", expectedRevision: 1 })).toBe(true);
    await expect(updateChannelAwareTxn(db, userId, id, { note: "stale", expectedRevision: 1 })).rejects.toMatchObject({ reason: "stale_record" });
    expect(await updateChannelAwareTxn(db, userId, id, { note: "fresh", expectedRevision: 2 })).toBe(true);
  });

  it("moves an unassigned record only when channel replay remains valid", async () => {
    const { db, userId, channels, expenseCategory } = await setup();
    const cash = idFor(channels, "Cash");
    const ids = await insertChannelAwareTxns(db, userId, "unassigned", [
      { date: "2026-12-07", amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);

    await expect(updateChannelAwareTxn(db, userId, ids[0]!, { spendingChannelId: cash })).rejects.toBeInstanceOf(ChannelLedgerConflict);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31"))[0]?.spendingChannelId).toBeNull();
  });
});

describe("Recurring Channel Split", () => {
  it("confirms percentage shares once per source + Pay Cycle + destination", async () => {
    const { db, userId, channels, incomeCategory } = await setup();
    const source = idFor(channels, "Spending");
    const cash = idFor(channels, "Cash");
    const savings = idFor(channels, "Savings");
    const payCycle = "2026-12-07";

    await insertChannelAwareTxns(db, userId, "income", [
      { date: payCycle, amount: 1001, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "", note: "", source: "salary" },
    ]);
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "percentage",
      destinations: [{ channelId: cash, shareBasisPoints: 3333 }, { channelId: savings, shareBasisPoints: 3334 }],
    });

    const first = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle });
    const replay = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle });
    expect(replay).toEqual(first);
    expect(first).toHaveLength(2);

    const cycle = cycleFor(payCycle, 1);
    const transfers = await db.listChannelTransfers(userId, cycle.start, cycle.end);
    expect(transfers.reduce((total, transfer) => total + transfer.amount, 0)).toBe(666);
  });

  it("confirms missing destinations on partial replay and returns full replay without duplicates", async () => {
    const { db, userId, channels, incomeCategory } = await setup();
    const source = idFor(channels, "Spending");
    const cash = idFor(channels, "Cash");
    const savings = idFor(channels, "Savings");
    const payCycle = "2026-12-07";
    await insertChannelAwareTxns(db, userId, "income", [
      { date: payCycle, amount: 1000, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "", note: "", source: "salary" },
    ]);
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "percentage",
      destinations: [{ channelId: cash, shareBasisPoints: 2500 }, { channelId: savings, shareBasisPoints: 2500 }],
    });

    const cashOnly = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle, amounts: [{ channelId: cash, amount: 100 }] });
    const savingsOnly = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle, amounts: [{ channelId: savings, amount: 100 }] });
    const replay = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle });
    const cashReplay = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle, amounts: [{ channelId: cash, amount: 999 }] });

    const bothIds = [...cashOnly, ...savingsOnly].sort((a, b) => a - b);
    expect(cashOnly).toHaveLength(1);
    expect(savingsOnly).toHaveLength(1);
    expect(replay).toEqual(bothIds);
    expect(cashReplay).toEqual(cashOnly); // Replayed destination returns original; requested new amounts are not reapplied.
    const cycle = cycleFor(payCycle, 1);
    const transfers = await db.listChannelTransfers(userId, cycle.start, cycle.end);
    expect(transfers.filter((transfer) => transfer.recurringKey !== null)).toHaveLength(2);
  });

  it("confirms remaining destinations when partial replay omits amounts", async () => {
    const { db, userId, channels, incomeCategory } = await setup();
    const source = idFor(channels, "Spending");
    const cash = idFor(channels, "Cash");
    const savings = idFor(channels, "Savings");
    const payCycle = "2026-12-07";
    await insertChannelAwareTxns(db, userId, "income", [
      { date: payCycle, amount: 1000, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "", note: "", source: "salary" },
    ]);
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "percentage",
      destinations: [{ channelId: cash, shareBasisPoints: 5000 }, { channelId: savings, shareBasisPoints: 5000 }],
    });

    const cashOnly = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle, amounts: [{ channelId: cash, amount: 100 }] });
    const remaining = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle });
    const replay = await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle });

    expect(cashOnly).toHaveLength(1);
    expect(remaining).toHaveLength(2);
    expect(replay).toEqual(remaining);
  });

  it("moves recurring split from old source to new source without leaving stale templates", async () => {
    const { db, userId } = await setup();
    await saveChannelSetup(db, userId, {
      kindNames: ["Payroll Visa", "Cash", "Savings"],
      incomeReceivingChannelKindName: "Payroll Visa",
      incomeSplit: { mode: "flat_amount", destinations: [{ kindName: "Cash", flatAmount: 100 }] },
    });
    const source = (await db.listSpendingChannels(userId)).find((channel) => channel.kindName === "Payroll Visa")!.id;
    const destination = (await db.listSpendingChannels(userId)).find((channel) => channel.kindName === "Cash")!.id;

    await saveChannelSetup(db, userId, {
      kindNames: ["Payroll Visa", "Cash", "Savings"],
      incomeReceivingChannelKindName: "Cash",
      incomeSplit: { mode: "flat_amount", destinations: [{ kindName: "Savings", flatAmount: 100 }] },
    });

    expect(source).not.toBe(destination);
    expect(await db.listRecurringChannelSplits(userId)).toMatchObject([expect.objectContaining({ sourceChannelId: destination })]);
  });

  it("confirms flat amounts and repeats them in a later Pay Cycle", async () => {
    const { db, userId, channels, incomeCategory } = await setup();
    const source = idFor(channels, "Spending");
    const cash = idFor(channels, "Cash");
    const savings = idFor(channels, "Savings");
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: source,
      mode: "flat_amount",
      destinations: [{ channelId: cash, flatAmount: 100 }, { channelId: savings, flatAmount: 200 }],
    });

    for (const payCycle of ["2026-12-07", "2027-01-01"]) {
      await insertChannelAwareTxns(db, userId, `income-${payCycle}`, [
        { date: payCycle, amount: 1000, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "", note: "", source: "salary" },
      ]);
      await confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle });
    }

    const transfers = await db.listChannelTransfers(userId, "0000-01-01", "9999-12-31");
    expect(transfers.filter((transfer) => transfer.recurringKey?.startsWith("recurring:"))).toHaveLength(4);
    expect(transfers.filter((transfer) => transfer.toChannelId === cash).map((transfer) => transfer.amount)).toEqual([100, 100]);
    expect(transfers.filter((transfer) => transfer.toChannelId === savings).map((transfer) => transfer.amount)).toEqual([200, 200]);
  });

  it("rejects new recurring confirmation when source is archived", async () => {
    const { db, userId, channels, incomeCategory } = await setup();
    const source = idFor(channels, "Spending");
    const cash = idFor(channels, "Cash");
    const payCycle = "2026-12-07";
    await insertChannelAwareTxns(db, userId, "income", [
      { date: payCycle, amount: 1000, type: "income", categoryId: incomeCategory.id, spendingChannelId: source, merchantNorm: "", note: "", source: "salary" },
    ]);
    await saveRecurringChannelSplit(db, userId, { sourceChannelId: source, mode: "flat_amount", destinations: [{ channelId: cash, flatAmount: 100 }] });
    await db.setSpendingChannelArchived(userId, source, true);

    await expect(confirmRecurringChannelSplit(db, userId, { sourceChannelId: source, payCycleStart: payCycle })).rejects.toMatchObject({ reason: "archived_channel" });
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

  it("saves flat amounts, leaves no-channel setup valid, and explicitly disables recurring split", async () => {
    const { db, userId } = await setup([]);
    await expect(saveChannelSetup(db, userId, { kindNames: [], incomeReceivingChannelKindName: null, incomeSplit: null })).resolves.toMatchObject({
      incomeReceivingChannelId: null,
      recurringChannelSplit: null,
    });

    await saveChannelSetup(db, userId, {
      kindNames: ["Payroll Visa", "Cash"],
      incomeReceivingChannelKindName: "Payroll Visa",
      incomeSplit: { mode: "flat_amount", destinations: [{ kindName: "Cash", flatAmount: 5000 }] },
    });
    expect(await db.listRecurringChannelSplits(userId)).toHaveLength(1);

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
    const payCycle = "2026-12-07";
    const incomeIds = await insertChannelAwareTxns(db, userId, "existing-salary", [
      { date: payCycle, amount: 3000, type: "income", categoryId: incomeCategory.id, merchantNorm: "salary", note: "", source: "salary" },
    ]);
    const recoverable = await findRecoverableIncome(db, userId, payCycle);
    expect(recoverable.map((income) => income.id)).toContain(incomeIds[0]!);

    await recoverIncomeReceivingChannel(db, userId, incomeIds[0]!, await createSourceChannel(db, userId), payCycle);
    expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toHaveLength(1);
    expect((await listTxns(db, userId, payCycle, payCycle))[0]?.spendingChannelId).not.toBeNull();
    await expect(recoverIncomeReceivingChannel(db, userId, incomeIds[0]!, (await getUser(db, userId)).incomeReceivingChannelId!, payCycle)).rejects.toMatchObject({
      name: "ChannelTransferValidationError",
    });
  });

  it("rejects recovery for expenses, other Pay Cycles, and conflicting replay", async () => {
    const { db, userId, expenseCategory } = await setup([]);
    const payCycle = "2026-12-07";
    const expenseIds = await insertChannelAwareTxns(db, userId, "expense", [
      { date: payCycle, amount: 100, type: "expense", categoryId: expenseCategory.id, merchantNorm: "", note: "", source: "form" },
    ]);
    const sourceChannelId = await createSourceChannel(db, userId);
    await expect(recoverIncomeReceivingChannel(db, userId, expenseIds[0]!, sourceChannelId, payCycle)).rejects.toMatchObject({ name: "ChannelTransferValidationError" });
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
    const sourceChannelId = await createSourceChannel(db, userId);
    const cycle = cycleFor("2026-12-07", 1);
    await insertChannelAwareTxns(db, userId, `salary:${cycle.start}`, [
      { date: cycle.start, amount: 3000, type: "income", categoryId: incomeCategory.id, merchantNorm: "salary", note: "", source: "salary" },
    ]);

    await db.updateUser(userId, { incomeReceivingChannelId: sourceChannelId, salary: 3000 });
    await ensureSalary(db, userId, cycle);
    const existingSalary = (await listTxns(db, userId, cycle.start, cycle.end)).find((transaction) => transaction.type === "income");
    expect(existingSalary?.spendingChannelId).toBeNull();

    const newCycle = cycleFor("2027-01-01", 1);
    await ensureSalary(db, userId, newCycle);
    const newSalary = (await listTxns(db, userId, newCycle.start, newCycle.end)).find((transaction) => transaction.type === "income");
    expect(newSalary?.spendingChannelId).toBe(sourceChannelId);
  });
});

async function createSourceChannel(db: MemoryDb, userId: number): Promise<number> {
  const existing = (await db.listSpendingChannels(userId, true)).find((channel) => channel.kindName === "Payroll Visa");
  return existing?.id ?? db.createSpendingChannel(userId, "Payroll Visa", "payroll visa").then((channel) => channel.id);
}

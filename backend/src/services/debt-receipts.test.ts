import { beforeEach, describe, expect, it } from "vitest";
import { safeToSpend } from "@masroof/domain/formulas";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, listBorrowedMoneyReceipts, listTxns, updateUser } from "../db/repo";
import {
  channelOverview,
  ChannelLedgerConflict,
  insertChannelAwareTxns,
  saveRecurringChannelSplit,
} from "./channel-ledger";
import { createPersonalDebt, DebtConflictError, DebtNotFoundError, listDebts } from "./debts";
import { linkDebtDeposit, convertDebtReceipt, listDebtDeposits, deleteDebtReceipt, editDebtReceipt, recordDebtReceipt, restoreDebtReceipt } from "./debt-receipts";
import { buildSnapshot } from "./ledger";

// Payday 25: the cycle of TODAY runs 2026-12-25 .. 2027-01-24; the one before it ends 2026-12-24.
const TODAY = "2027-01-10";
const PREVIOUS_CYCLE_DATE = "2026-12-20";
let db: Db;
let userId: number;
let cash: number;
let shoppingId: number;
let batch = 0;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  shoppingId = (await getCategories(db, userId)).find((category) => category.key === "shopping")!.id;
  // The salary lands on Cash, so the channel has money to spend.
  await buildSnapshot(db, userId, TODAY);
});

async function debt(originalAmount = 800_000): Promise<number> {
  return (await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount })).id;
}

async function record(
  debtId: number,
  over: Partial<{ amount: number; date: string; spendingChannelId: number | null; note: string | null; requestId: string }> = {},
) {
  batch += 1;
  return recordDebtReceipt(
    db,
    userId,
    debtId,
    {
      amount: 800_000,
      date: TODAY,
      spendingChannelId: cash,
      requestId: `receipt-${batch}`,
      ...over,
    },
    TODAY,
  );
}

/** One channel of one cycle, as /channels shows it. */
async function channel(date = TODAY) {
  const overview = await channelOverview(db, userId, date, TODAY);
  return { overview, row: overview.channels.find((channel) => channel.channelId === cash)! };
}

async function safe() {
  return safeToSpend(await buildSnapshot(db, userId, TODAY)).available;
}

async function deposit(date = TODAY) {
  const category = (await getCategories(db, userId)).find((row) => row.kind === "income")!;
  const [id] = await insertChannelAwareTxns(db, userId, "deposit-" + ++batch, [{
    date,
    amount: 800_000,
    type: "income",
    categoryId: category.id,
    spendingChannelId: cash,
    merchantNorm: "Ahmed",
    note: "for tuition",
    source: "form",
  }]);
  return id!;
}

describe("whole-deposit debt receipts", () => {
  it("keeps the original EGP 8,000 deposit and credits it only once throughout corrections", async () => {
    const before = await safe();
    const transactionId = await deposit();
    const original = await db.getTxn(userId, transactionId);
    await spend(100);
    const debtId = await debt();
    const input = { transactionId, requestId: "match" };
    expect(await listDebtDeposits(db, userId, TODAY)).toEqual([
      expect.objectContaining({ id: transactionId, amount: 800_000, note: "for tuition", channelName: "Cash" }),
    ]);
    const deposited = await channel();
    const { receipt } = await linkDebtDeposit(db, userId, debtId, input, TODAY);
    expect(receipt.transactionId).toBe(transactionId);
    expect((await linkDebtDeposit(db, userId, debtId, input, TODAY)).replayed).toBe(true);
    await expect(linkDebtDeposit(db, userId, await debt(), { transactionId, requestId: "other" }, TODAY))
      .rejects.toThrow(DebtConflictError);
    expect(await listDebtDeposits(db, userId, TODAY)).toEqual([]);
    expect((await channel()).row.remaining).toBe(deposited.row.remaining);
    expect((await channel()).overview.totals.income).toBe(deposited.overview.totals.income - 800_000);
    expect(await safe()).toBe(before - 100);
    expect(await db.getTxn(userId, transactionId)).toBeNull();
    await editDebtReceipt(db, userId, receipt.id, { amount: 750_000 }, TODAY);
    await deleteDebtReceipt(db, userId, receipt.id, TODAY);
    expect((await channel()).row.borrowedIn).toBe(0);
    await restoreDebtReceipt(db, userId, receipt.id, TODAY);
    expect((await channel()).row.borrowedIn).toBe(750_000);
    await convertDebtReceipt(db, userId, receipt.id, TODAY);
    await convertDebtReceipt(db, userId, receipt.id, TODAY);
    expect(await db.getTxn(userId, transactionId)).toEqual({ ...original, amount: 750_000 });
    expect(await restoreDebtReceipt(db, userId, receipt.id, TODAY)).toBe(false);
    expect((await channel()).row.remaining).toBe(deposited.row.remaining - 50_000);
    expect((await listDebts(db, userId, TODAY)).debts.find((row) => row.id === debtId)?.receipts).toEqual([]);
  });

  it("keeps both salary splits unchanged when an extra deposit is reclassified", async () => {
    const bank = (await db.createSpendingChannel(userId, "Bank", "bank")).id;
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: cash,
      mode: "percentage",
      destinations: [{ channelId: bank, shareBasisPoints: 5000 }],
    }, TODAY);
    const old = await deposit(PREVIOUS_CYCLE_DATE);
    const previous = await channelOverview(db, userId, PREVIOUS_CYCLE_DATE, PREVIOUS_CYCLE_DATE);
    const frozen = await db.listChannelAllocations(userId, previous.payCycle.start);
    expect(frozen.length).toBeGreaterThan(0);
    await linkDebtDeposit(db, userId, await debt(), { transactionId: old, requestId: "old" }, TODAY);
    expect(await db.listChannelAllocations(userId, previous.payCycle.start)).toEqual(frozen);
    const transactionId = await deposit();
    const bankBalance = async () => (await channel()).overview.channels.find((row) => row.channelId === bank)!.remaining;
    const before = await bankBalance();
    const { receipt } = await linkDebtDeposit(db, userId, await debt(), { transactionId, requestId: "current" }, TODAY);
    expect(before).toBe(500_000);
    expect(await bankBalance()).toBe(before);
    await convertDebtReceipt(db, userId, receipt.id, TODAY);
    expect(await bankBalance()).toBe(before);
  });

  it("rejects conversion if spending exceeds the retained salary plus the deposit", async () => {
    const bank = (await db.createSpendingChannel(userId, "Bank", "bank")).id;
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: cash,
      mode: "percentage",
      destinations: [{ channelId: bank, shareBasisPoints: 5000 }],
    }, TODAY);
    const transactionId = await deposit();
    const { receipt } = await linkDebtDeposit(db, userId, await debt(), { transactionId, requestId: "link" }, TODAY);
    await db.insertTxns(userId, "already-spent", [{
      date: TODAY, amount: 1_300_001, type: "expense", categoryId: shoppingId, spendingChannelId: cash,
      merchantNorm: "shop", note: "", source: "form",
    }]);
    const before = await channel();
    await expect(convertDebtReceipt(db, userId, receipt.id, TODAY)).rejects.toThrow(ChannelLedgerConflict);
    expect(await channel()).toEqual(before);
    expect(await db.getTxn(userId, transactionId)).toBeNull();
    expect((await listBorrowedMoneyReceipts(db, userId))[0]?.transactionId).toBe(transactionId);
  });

  it("rolls back a link when the split destination has spent the allocation", async () => {
    const bank = (await db.createSpendingChannel(userId, "Bank", "bank")).id;
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: cash,
      mode: "percentage",
      destinations: [{ channelId: bank, shareBasisPoints: 5000 }],
    }, TODAY);
    const transactionId = await deposit();
    await db.insertTxns(userId, "bank-expense", [{
      date: TODAY, amount: 800_000, type: "expense", categoryId: shoppingId, spendingChannelId: bank,
      merchantNorm: "shop", note: "", source: "form",
    }]);
    const before = await channel();
    await expect(linkDebtDeposit(db, userId, await debt(), { transactionId, requestId: "bad" }, TODAY))
      .rejects.toThrow(ChannelLedgerConflict);
    expect(await channel()).toEqual(before);
    expect(await db.getTxn(userId, transactionId)).toBeTruthy();
    expect(await listBorrowedMoneyReceipts(db, userId)).toEqual([]);
  });
});

async function spend(amount: number): Promise<void> {
  batch += 1;
  await insertChannelAwareTxns(db, userId, `spend-${batch}`, [
    {
      date: TODAY,
      amount,
      type: "expense",
      categoryId: shoppingId,
      spendingChannelId: cash,
      merchantNorm: "shop",
      note: "",
      source: "form",
    },
  ]);
}

describe("a Borrowed-Money Receipt", () => {
  it("records EGP 8,000 in Cash once: channel money rises, income and Safe-to-Spend do not", async () => {
    const debtId = await debt();
    const before = await channel();
    const safeBefore = await safe();
    const owedBefore = (await listDebts(db, userId, TODAY)).debts.find((debt) => debt.id === debtId)!;

    const { receipt } = await record(debtId);

    expect(receipt).toMatchObject({
      debtId,
      amount: 800_000,
      date: TODAY,
      channelId: cash,
      channelName: "Cash",
      deleted: false,
    });
    expect((await channel()).row.remaining).toBe(before.row.remaining + 800_000);
    expect((await channel()).row.borrowedIn).toBe(800_000);
    // Not income: the income total, the income received and Safe-to-Spend stay exactly as they were.
    expect((await channel()).overview.totals.income).toBe(before.overview.totals.income);
    expect((await channel()).overview.totals.expenses).toBe(before.overview.totals.expenses);
    expect((await channel()).row.incomeReceived).toBe(before.row.incomeReceived);
    expect(await safe()).toBe(safeBefore);

    // The debt keeps its amount and its repayment history.
    const owedAfter = (await listDebts(db, userId, TODAY)).debts.find((debt) => debt.id === debtId)!;
    expect(owedAfter.originalAmount).toBe(owedBefore.originalAmount);
    expect(owedAfter.remainingAmount).toBe(owedBefore.remainingAmount);
    expect(owedAfter.repayments).toEqual([]);
    expect(owedAfter.receipts).toHaveLength(1);
  });

  it("moves the inflow between Pay Cycles when its date is corrected, replaying both", async () => {
    const debtId = await debt();
    const { receipt } = await record(debtId);
    const currentBefore = await channel(TODAY);
    const previousBefore = await channel(PREVIOUS_CYCLE_DATE);

    await editDebtReceipt(db, userId, receipt.id, { date: PREVIOUS_CYCLE_DATE }, TODAY);

    // The old cycle loses it and the new one gains it: once, never twice.
    expect((await channel(TODAY)).row.borrowedIn).toBe(0);
    expect((await channel(TODAY)).row.remaining).toBe(currentBefore.row.remaining - 800_000);
    expect((await channel(PREVIOUS_CYCLE_DATE)).row.borrowedIn).toBe(800_000);
    expect((await channel(PREVIOUS_CYCLE_DATE)).row.remaining).toBe(previousBefore.row.remaining + 800_000);
    // Neither cycle's income changed.
    expect((await channel(TODAY)).overview.totals.income).toBe(currentBefore.overview.totals.income);
    expect((await channel(PREVIOUS_CYCLE_DATE)).overview.totals.income).toBe(previousBefore.overview.totals.income);
  });

  it("moves the inflow between channels when its channel is corrected", async () => {
    const bank = (await db.createSpendingChannel(userId, "Bank", "bank")).id;
    const debtId = await debt();
    const { receipt } = await record(debtId);
    const cashBefore = (await channel()).row.remaining;

    await editDebtReceipt(db, userId, receipt.id, { spendingChannelId: bank }, TODAY);

    const overview = await channelOverview(db, userId, TODAY, TODAY);
    expect(overview.channels.find((row) => row.channelId === cash)!.remaining).toBe(cashBefore - 800_000);
    expect(overview.channels.find((row) => row.channelId === bank)!.borrowedIn).toBe(800_000);
    expect((await listBorrowedMoneyReceipts(db, userId))[0]!.channelId).toBe(bank);
  });

  it("keeps a nonempty Income Split and a closed cycle's frozen allocations when the date moves across payday", async () => {
    const savings = (await db.createSpendingChannel(userId, "Savings", "savings")).id;
    await saveRecurringChannelSplit(db, userId, {
      sourceChannelId: cash,
      mode: "percentage",
      destinations: [{ channelId: savings, shareBasisPoints: 5000 }],
    }, TODAY);
    // The previous cycle had income of its own, so its allocation is derived there and frozen.
    const salaryId = (await getCategories(db, userId)).find((category) => category.key === "salary")!.id;
    batch += 1;
    await insertChannelAwareTxns(db, userId, `old-income-${batch}`, [
      {
        date: PREVIOUS_CYCLE_DATE,
        amount: 1_000_000,
        type: "income",
        categoryId: salaryId,
        spendingChannelId: cash,
        merchantNorm: "salary",
        note: "",
        source: "form",
      },
    ]);
    const previous = await channelOverview(db, userId, PREVIOUS_CYCLE_DATE, PREVIOUS_CYCLE_DATE);
    const frozenRows = await db.listChannelAllocations(userId, previous.payCycle.start);
    expect(frozenRows.length).toBeGreaterThan(0);
    const current = await channelOverview(db, userId, TODAY, TODAY);
    const currentRows = await db.listChannelAllocations(userId, current.payCycle.start);
    expect(currentRows.length).toBeGreaterThan(0);

    const { receipt } = await record(await debt());
    await editDebtReceipt(db, userId, receipt.id, { date: PREVIOUS_CYCLE_DATE }, TODAY);

    // The closed cycle keeps its rows verbatim, and the current cycle re-derives to the same ones:
    // the receipt is channel money, never income the split distributes.
    expect(await db.listChannelAllocations(userId, previous.payCycle.start)).toEqual(frozenRows);
    expect(await db.listChannelAllocations(userId, current.payCycle.start)).toEqual(currentRows);
  });

  it("rolls back a cross-payday move that would leave the old cycle short", async () => {
    const debtId = await debt();
    const { receipt } = await record(debtId);
    // The receipt's money was spent: taking it out of its cycle would overdraw Cash there.
    await spend(1_500_000);
    const currentBefore = await channel(TODAY);
    const previousBefore = await channel(PREVIOUS_CYCLE_DATE);

    await expect(
      editDebtReceipt(db, userId, receipt.id, { date: PREVIOUS_CYCLE_DATE }, TODAY),
    ).rejects.toBeInstanceOf(ChannelLedgerConflict);

    // Nothing moved: the receipt keeps its date, and both cycles keep their money.
    expect((await listBorrowedMoneyReceipts(db, userId))[0]!.date).toBe(TODAY);
    expect((await channel(TODAY)).row.remaining).toBe(currentBefore.row.remaining);
    expect((await channel(PREVIOUS_CYCLE_DATE)).row.remaining).toBe(previousBefore.row.remaining);
  });

  it("rejects a replayed request that names a different explicit channel", async () => {
    const bank = (await db.createSpendingChannel(userId, "Bank", "bank")).id;
    const debtId = await debt();
    await record(debtId, { requestId: "fixed-request", spendingChannelId: cash });

    await expect(
      record(debtId, { requestId: "fixed-request", spendingChannelId: bank }),
    ).rejects.toBeInstanceOf(DebtConflictError);

    // The same request with the same channel is still the first receipt.
    const replay = await record(debtId, { requestId: "fixed-request", spendingChannelId: cash });
    expect(replay.replayed).toBe(true);
    expect(replay.receipt.channelId).toBe(cash);
  });

  it("refuses an edit, a delete or an undo that would leave the channel short, and changes nothing", async () => {
    const debtId = await debt();
    const { receipt } = await record(debtId);
    // The channel's money was spent: taking the receipt away would overdraw it.
    await spend(1_500_000);
    const remaining = (await channel()).row.remaining;

    await expect(
      editDebtReceipt(db, userId, receipt.id, { amount: 100_000 }, TODAY),
    ).rejects.toBeInstanceOf(ChannelLedgerConflict);
    await expect(deleteDebtReceipt(db, userId, receipt.id, TODAY)).rejects.toBeInstanceOf(ChannelLedgerConflict);

    const stored = (await listBorrowedMoneyReceipts(db, userId))[0]!;
    expect(stored).toMatchObject({ amount: 800_000, deletedAt: null });
    expect((await channel()).row.remaining).toBe(remaining);
  });

  it("keeps one live receipt per debt, and a replayed request returns the first one", async () => {
    const debtId = await debt();
    const first = await record(debtId, { requestId: "same-request" });

    const replay = await record(debtId, { requestId: "same-request" });
    expect(replay.replayed).toBe(true);
    expect(replay.receipt.id).toBe(first.receipt.id);
    expect(await listBorrowedMoneyReceipts(db, userId)).toHaveLength(1);

    await expect(record(debtId)).rejects.toBeInstanceOf(DebtConflictError);
    expect(await listBorrowedMoneyReceipts(db, userId)).toHaveLength(1);
  });

  it("soft-deletes and restores through the normal controls, one receipt of each debt", async () => {
    const debtId = await debt();
    const { receipt } = await record(debtId);
    const before = (await channel()).row.remaining;

    expect(await deleteDebtReceipt(db, userId, receipt.id, TODAY)).toBe(true);
    expect((await channel()).row.remaining).toBe(before - 800_000);
    // Deleting again writes nothing new.
    expect(await deleteDebtReceipt(db, userId, receipt.id, TODAY)).toBe(true);
    expect((await listDebts(db, userId, TODAY)).debts[0]!.receipts[0]!.deleted).toBe(true);

    // A deleted receipt no longer holds the debt, so another one may be recorded.
    const second = await record(debtId);
    await expect(restoreDebtReceipt(db, userId, receipt.id, TODAY)).rejects.toBeInstanceOf(DebtConflictError);

    // Removing the second one lets the first come back.
    await deleteDebtReceipt(db, userId, second.receipt.id, TODAY);
    expect(await restoreDebtReceipt(db, userId, receipt.id, TODAY)).toBe(true);
    expect((await channel()).row.remaining).toBe(before);
  });

  it("lands in the existing default channel, and is Unassigned only when there are no channels", async () => {
    const debtId = await debt();
    const { receipt } = await record(debtId, { spendingChannelId: null });
    expect(receipt.channelId).toBe(cash);

    const otherUser = await createUser(db, { name: "Ali", language: "en", salary: 0, payDay: 25 });
    const otherDebt = (await createPersonalDebt(db, otherUser, { name: "Sara", originalAmount: 100_000 })).id;
    const unassigned = await recordDebtReceipt(
      db,
      otherUser,
      otherDebt,
      { amount: 100_000, date: TODAY, requestId: "no-channel" },
      TODAY,
    );
    expect(unassigned.receipt.channelId).toBeNull();
    expect(unassigned.receipt.channelName).toBeNull();
  });

  it("never touches another user's debt, channel or receipt", async () => {
    const otherUser = await createUser(db, { name: "Ali", language: "en", salary: 0, payDay: 25 });
    const otherDebt = (await createPersonalDebt(db, otherUser, { name: "Sara", originalAmount: 100_000 })).id;
    const otherChannel = (await db.createSpendingChannel(otherUser, "Wallet", "wallet")).id;

    await expect(record(otherDebt)).rejects.toBeInstanceOf(DebtNotFoundError);
    await expect(record(await debt(), { spendingChannelId: otherChannel })).rejects.toBeInstanceOf(ChannelLedgerConflict);

    const otherReceipt = await recordDebtReceipt(
      db,
      otherUser,
      otherDebt,
      { amount: 100_000, date: TODAY, spendingChannelId: otherChannel, requestId: "other" },
      TODAY,
    );
    expect(await listBorrowedMoneyReceipts(db, userId)).toHaveLength(0);
    expect(await deleteDebtReceipt(db, userId, otherReceipt.receipt.id, TODAY)).toBe(false);
  });

  it("leaves the Ledger's income and expense rows alone", async () => {
    const debtId = await debt();
    const txnsBefore = await listTxns(db, userId, "0000-01-01", "9999-12-31");
    await record(debtId);
    expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toEqual(txnsBefore);
  });
});

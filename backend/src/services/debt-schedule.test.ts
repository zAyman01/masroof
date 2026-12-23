import { beforeEach, describe, expect, it } from "vitest";
import { cycleFor } from "@masroof/domain/cycle";
import { debtImpact } from "@masroof/domain/debts";
import { safeToSpend } from "@masroof/domain/formulas";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, listPersonalDebtSchedules, listTxns, updateUser } from "../db/repo";
import { channelOverview } from "./channel-ledger";
import { DebtConflictError, DebtValidationError } from "./debt-state";
import { schedulePersonalDebt, waivePersonalDebtDates } from "./debt-schedule";
import { createPersonalDebt, listDebts, payPersonalDebt, undoDebtRepayment } from "./debts";
import { buildSnapshot } from "./ledger";

const TODAY = "2027-01-10"; // payday 25 -> cycle 2026-12-25 .. 2027-01-24
let db: Db;
let userId: number;
let cash: number;
let shoppingId: number;
let debtId: number;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  const categories = await getCategories(db, userId);
  shoppingId = categories.find((category) => category.key === "shopping")!.id;
  await buildSnapshot(db, userId, TODAY);
  const created = await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 800_000 });
  debtId = created.id;
});

let batch = 0;

/** The EGP 1,200 repayment the example starts from. */
async function repay(over: Partial<{ amount: number; date: string }> = {}) {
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

/** The agreed schedule of the example: four EGP 1,500 dues and the final EGP 800. */
const DUES = [
  { dueDate: "2027-01-15", plannedAmount: 150_000 },
  { dueDate: "2027-02-15", plannedAmount: 150_000 },
  { dueDate: "2027-03-15", plannedAmount: 150_000 },
  { dueDate: "2027-04-15", plannedAmount: 150_000 },
  { dueDate: "2027-05-15", plannedAmount: 80_000 },
];

async function schedule(over: Partial<{ dues: typeof DUES; total: number; finishDate: string }> = {}) {
  const dues = over.dues ?? DUES;
  return schedulePersonalDebt(
    db,
    userId,
    debtId,
    {
      schedule: dues,
      total: over.total ?? dues.reduce((sum, due) => sum + due.plannedAmount, 0),
      finishDate: over.finishDate ?? dues[dues.length - 1]!.dueDate,
    },
    TODAY,
  );
}

async function cashRemaining(): Promise<number> {
  const overview = await channelOverview(db, userId, TODAY, TODAY);
  return overview.channels.find((channel) => channel.channelId === cash)!.remaining;
}

async function expenses(): Promise<number> {
  return (await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense").length;
}

describe("a scheduled personal debt", () => {
  it("keeps the original debt and its payment history, and writes no money", async () => {
    await repay();
    const cashBefore = await cashRemaining();
    const expensesBefore = await expenses();

    await schedule();

    const view = await listDebts(db, userId, TODAY);
    const debt = view.debts[0]!;
    expect(debt.originalAmount).toBe(800_000);
    expect(debt.paidAmount).toBe(120_000);
    expect(debt.remainingAmount).toBe(680_000);
    expect(debt.repayments).toHaveLength(1);
    // The schedule covers exactly what was left, and it records no funds at all.
    expect(debt.schedule!.total).toBe(680_000);
    expect(debt.schedule!.rows).toHaveLength(5);
    expect(await cashRemaining()).toBe(cashBefore);
    expect(await expenses()).toBe(expensesBefore);
    expect(view.debts).toHaveLength(1);
  });

  it("reserves the dues that are due by the cycle's end", async () => {
    await repay();
    await schedule();

    const view = await listDebts(db, userId, TODAY);
    // The EGP 1,500 due on 15 Jan falls in this Pay Cycle; the rest are later.
    expect(view.reservedThisCycle).toBe(150_000);
    expect(view.paidThisCycle).toBe(120_000);
    expect(view.nextDue).toEqual({
      debtId,
      debtName: "Ahmed",
      dueDate: "2027-01-15",
      amount: 150_000,
    });

    const snapshot = await buildSnapshot(db, userId, TODAY);
    // The EGP 1,200 paid is the actual, and the EGP 1,500 due is held separately.
    expect(safeToSpend(snapshot).debt).toBe(120_000);
    expect(safeToSpend(snapshot).debtReserved).toBe(150_000);
  });

  it("replaces the reserve with the payment once, and the total stays flat", async () => {
    await repay();
    await schedule();
    const before = (await listDebts(db, userId, TODAY)).reservedThisCycle;

    // The payment is recorded after the agreement, on the same day: the link order says so.
    await repay({ amount: 150_000 });

    const view = await listDebts(db, userId, TODAY);
    expect(view.reservedThisCycle).toBe(0);
    expect(view.paidThisCycle).toBe(270_000);
    // The money is held once: the reserve it replaced is gone and the actual took its place.
    expect(view.paidThisCycle).toBe(before + 120_000);
  });

  it("keeps the part of a due that is still unpaid reserved", async () => {
    await repay();
    await schedule();

    await repay({ amount: 50_000 });

    const view = await listDebts(db, userId, TODAY);
    expect(view.reservedThisCycle).toBe(100_000);
  });

  it("keeps a partial payment on the date it paid when that date is waived", async () => {
    await repay();
    await schedule();
    const first = (await listDebts(db, userId, TODAY)).debts[0]!.schedule!.rows.find((row) => row.sequence === 1)!;

    // EGP 500 of the first EGP 1,500 due is paid, then the lender drops that date the same day.
    await repay({ amount: 50_000 });
    await waivePersonalDebtDates(db, userId, debtId, [first.id], TODAY);

    const rows = (await listDebts(db, userId, TODAY)).debts[0]!.schedule!.rows;
    expect(rows.find((row) => row.sequence === 1)!.waived).toBe(true);
    // The payment came before the waiver, so it keeps the date it paid: the next due stays whole.
    expect(rows.find((row) => row.sequence === 2)!.unpaidAmount).toBe(150_000);
  });

  it("moves a payment made after a waiver to the next date", async () => {
    await repay();
    await schedule();
    const first = (await listDebts(db, userId, TODAY)).debts[0]!.schedule!.rows.find((row) => row.sequence === 1)!;

    // The date is dropped first, then EGP 500 is paid the same day.
    await waivePersonalDebtDates(db, userId, debtId, [first.id], TODAY);
    await repay({ amount: 50_000 });

    const rows = (await listDebts(db, userId, TODAY)).debts[0]!.schedule!.rows;
    // The payment came after the waiver, so it pays the next EGP 1,500 due instead of the dropped one.
    expect(rows.find((row) => row.sequence === 2)!.unpaidAmount).toBe(100_000);
  });

  it("refuses a schedule whose total does not match its dates", async () => {
    await repay();
    await expect(schedule({ total: 679_999 })).rejects.toBeInstanceOf(DebtValidationError);
    expect((await listDebts(db, userId, TODAY)).debts[0]!.schedule).toBeNull();
  });

  it("refuses a schedule whose total is stale", async () => {
    await repay();
    // The debt changed under the review: the EGP 1,500 due no longer adds up to what is left.
    await repay({ amount: 20_000 });
    await expect(schedule()).rejects.toBeInstanceOf(DebtConflictError);
    expect((await listDebts(db, userId, TODAY)).debts[0]!.schedule).toBeNull();
  });

  it("refuses a finish date that does not match the last due", async () => {
    await repay();
    await expect(schedule({ finishDate: "2027-06-15" })).rejects.toBeInstanceOf(DebtValidationError);
  });

  it("never agrees two schedules while the first still stands", async () => {
    await repay();
    await schedule();
    await expect(schedule()).rejects.toBeInstanceOf(DebtConflictError);
    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]!.schedule!.rows).toHaveLength(5);
  });

  it("agrees again after every date was waived, keeping the old agreement", async () => {
    await repay();
    await schedule();
    const view = await listDebts(db, userId, TODAY);
    const firstRowIds = view.debts[0]!.schedule!.rows.map((row) => row.id);
    await waivePersonalDebtDates(db, userId, debtId, firstRowIds, TODAY);

    // The debt is flexible again: the same EGP 6,800 can be agreed again.
    await schedule();

    const after = await listDebts(db, userId, TODAY);
    const scheduleView = after.debts[0]!.schedule!;
    expect(scheduleView.flexible).toBe(false);
    expect(scheduleView.rows).toHaveLength(5);
    // The rows are new: the old agreement kept its own.
    expect(scheduleView.rows.some((row) => firstRowIds.includes(row.id))).toBe(false);
    expect(after.debts[0]!.remainingAmount).toBe(680_000);
  });

  it("returns to flexible when a due is settled and the rest waived, and agrees again", async () => {
    // EGP 3,000 in two dues of EGP 1,500.
    const mine = await createPersonalDebt(db, userId, { name: "Sibling", originalAmount: 300_000 });
    await schedulePersonalDebt(
      db,
      userId,
      mine.id,
      {
        schedule: [
          { dueDate: "2027-01-15", plannedAmount: 150_000 },
          { dueDate: "2027-02-15", plannedAmount: 150_000 },
        ],
        total: 300_000,
        finishDate: "2027-02-15",
      },
      TODAY,
    );
    // Pay the first due, then waive the second: the settled one can never be waived.
    await payPersonalDebt(
      db,
      userId,
      mine.id,
      { amount: 150_000, date: TODAY, categoryId: shoppingId, spendingChannelId: cash, batchId: "sibling-1" },
      TODAY,
    );
    const paid = (await listDebts(db, userId, TODAY)).debts.find((debt) => debt.id === mine.id)!;
    const second = paid.schedule!.rows.find((row) => row.status !== "settled")!;
    await waivePersonalDebtDates(db, userId, mine.id, [second.id], TODAY);

    const flexible = (await listDebts(db, userId, TODAY)).debts.find((debt) => debt.id === mine.id)!;
    // Nothing is left unpaid and unwaived, so the debt is flexible again.
    expect(flexible.schedule!.flexible).toBe(true);
    expect(flexible.remainingAmount).toBe(150_000);
    expect((await listDebts(db, userId, TODAY)).reservedThisCycle).toBe(0);

    // A fresh agreement for the EGP 1,500 that is left is allowed.
    await schedulePersonalDebt(
      db,
      userId,
      mine.id,
      {
        schedule: [{ dueDate: "2027-01-20", plannedAmount: 150_000 }],
        total: 150_000,
        finishDate: "2027-01-20",
      },
      TODAY,
    );

    const after = (await listDebts(db, userId, TODAY)).debts.find((debt) => debt.id === mine.id)!;
    expect(after.schedule!.rows).toHaveLength(1);
    expect(after.schedule!.unpaidAmount).toBe(150_000);
    // The old rows are history, so the reserve is the new due once, not twice.
    expect((await listDebts(db, userId, TODAY)).reservedThisCycle).toBe(150_000);
    // Both agreements are kept: the finished one is the dated history of the debt.
    expect(await listPersonalDebtSchedules(db, userId)).toHaveLength(2);
  });

  it("keeps a missed due overdue", async () => {
    await repay();
    await schedule({ dues: [{ dueDate: "2026-12-01", plannedAmount: 680_000 }], total: 680_000, finishDate: "2026-12-01" });

    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]!.schedule!.overdue).toBe(true);
    expect(view.debts[0]!.schedule!.nextDue).toEqual({ dueDate: "2026-12-01", amount: 680_000 });
    // The overdue due keeps reserving in the open cycle.
    expect(view.reservedThisCycle).toBe(680_000);
  });

  it("leaves a cycle that closed before the agreement exactly as it was", async () => {
    await repay();
    await schedule();

    const snapshot = await buildSnapshot(db, userId, TODAY);
    const closed = cycleFor("2026-12-15", 25);
    // The agreement came after that cycle closed, so it reserved nothing for this debt.
    expect(debtImpact(snapshot.debts, closed, TODAY).reserve).toBe(0);
    expect(safeToSpend(snapshot).debt).toBe(120_000);
    expect(safeToSpend(snapshot).debtReserved).toBe(150_000);
  });

  it("never counts another debt's repayments", async () => {
    await repay();
    await schedule();
    const other = await createPersonalDebt(db, userId, { name: "Mona", originalAmount: 400_000 });
    await payPersonalDebt(
      db,
      userId,
      other.id,
      { amount: 300_000, date: TODAY, categoryId: shoppingId, spendingChannelId: cash, batchId: "other-repay" },
      TODAY,
    );

    const view = await listDebts(db, userId, TODAY);
    const mine = view.debts.find((debt) => debt.id === debtId)!;
    // The other debt's repayment never touches this debt's dues.
    expect(mine.remainingAmount).toBe(680_000);
    expect(mine.schedule!.nextDue).toEqual({ dueDate: "2027-01-15", amount: 150_000 });
    expect(view.reservedThisCycle).toBe(150_000);
  });

  it("brings the reserve back when a payment is undone", async () => {
    await repay();
    await schedule();
    await repay({ amount: 150_000 });
    expect((await listDebts(db, userId, TODAY)).reservedThisCycle).toBe(0);

    const view = await listDebts(db, userId, TODAY);
    const repayment = view.debts[0]!.repayments.find((row) => row.amount === 150_000)!;
    await undoDebtRepayment(db, userId, repayment.id, TODAY);

    // The correction lands everywhere at once: the due reserves again and the debt is owed again.
    const after = await listDebts(db, userId, TODAY);
    expect(after.reservedThisCycle).toBe(150_000);
    expect(after.debts[0]!.remainingAmount).toBe(680_000);
  });
});

describe("the lender waives a date", () => {
  it("releases the reserve and keeps the debt and its payments", async () => {
    await repay();
    await schedule();
    const view = await listDebts(db, userId, TODAY);
    const first = view.debts[0]!.schedule!.rows[0]!;

    await waivePersonalDebtDates(db, userId, debtId, [first.id], TODAY);

    const after = await listDebts(db, userId, TODAY);
    expect(after.reservedThisCycle).toBe(0);
    expect(after.debts[0]!.remainingAmount).toBe(680_000);
    expect(after.debts[0]!.paidAmount).toBe(120_000);
    expect(after.debts[0]!.repayments).toHaveLength(1);
    // The waived date keeps its row: the history of the agreement stays.
    expect(after.debts[0]!.schedule!.rows.find((row) => row.id === first.id)!.waived).toBe(true);
  });

  it("returns the debt to flexible repayment when every remaining date is waived", async () => {
    await repay();
    await schedule();
    const view = await listDebts(db, userId, TODAY);
    const ids = view.debts[0]!.schedule!.rows.map((row) => row.id);

    await waivePersonalDebtDates(db, userId, debtId, ids, TODAY);

    const after = await listDebts(db, userId, TODAY);
    expect(after.reservedThisCycle).toBe(0);
    expect(after.debts[0]!.schedule!.flexible).toBe(true);
    expect(after.debts[0]!.remainingAmount).toBe(680_000);
    expect(after.nextDue).toBeNull();
  });

  it("waives an overdue date too", async () => {
    await repay();
    await schedule({ dues: [{ dueDate: "2026-12-01", plannedAmount: 680_000 }], total: 680_000, finishDate: "2026-12-01" });
    const view = await listDebts(db, userId, TODAY);
    const row = view.debts[0]!.schedule!.rows[0]!;

    await waivePersonalDebtDates(db, userId, debtId, [row.id], TODAY);

    const after = await listDebts(db, userId, TODAY);
    expect(after.reservedThisCycle).toBe(0);
    expect(after.debts[0]!.remainingAmount).toBe(680_000);
  });

  it("never writes the same waiver twice", async () => {
    await repay();
    await schedule();
    const view = await listDebts(db, userId, TODAY);
    const row = view.debts[0]!.schedule!.rows[0]!;

    await waivePersonalDebtDates(db, userId, debtId, [row.id], TODAY);
    const changed = await waivePersonalDebtDates(db, userId, debtId, [row.id], TODAY);

    expect(changed).toBe(0);
  });

  it("refuses to waive a settled date: nothing is left to release", async () => {
    await repay();
    await schedule();
    // A payment settles the first due of EGP 1,500.
    await repay({ amount: 150_000 });
    const view = await listDebts(db, userId, TODAY);
    const settled = view.debts[0]!.schedule!.rows.find((row) => row.status === "settled")!;

    await expect(waivePersonalDebtDates(db, userId, debtId, [settled.id], TODAY)).rejects.toBeInstanceOf(
      DebtValidationError,
    );
    // The waiver wrote nothing: the debt keeps the balance its payment left.
    const after = await listDebts(db, userId, TODAY);
    expect(after.debts[0]!.remainingAmount).toBe(530_000);
    expect(after.debts[0]!.schedule!.rows.find((row) => row.id === settled.id)!.waived).toBe(false);
  });

  it("refuses a date that is not part of the standing agreement", async () => {
    await repay();
    await schedule();
    const view = await listDebts(db, userId, TODAY);
    const firstRowIds = view.debts[0]!.schedule!.rows.map((row) => row.id);
    await waivePersonalDebtDates(db, userId, debtId, firstRowIds, TODAY);
    await schedule();

    // The old agreement's dates are history: the new one is the only one that can be waived.
    await expect(
      waivePersonalDebtDates(db, userId, debtId, [firstRowIds[0]!], TODAY),
    ).rejects.toBeInstanceOf(DebtValidationError);
  });
});

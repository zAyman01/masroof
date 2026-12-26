import { beforeEach, describe, expect, it, vi } from "vitest";
import { cycleFor } from "@masroof/domain/cycle";
import { safeToSpend } from "@masroof/domain/formulas";
import { installmentImpact } from "@masroof/domain/installments";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import {
  createUser,
  deleteInstallmentSettlementAllocations,
  ensureSalary,
  getInstallmentPaymentWithOrigin,
  getUser,
  listInstallmentPayments,
  listInstallmentSettlementAllocations,
  listInstallmentSettlements,
  listTxns,
  updateUser,
  upsertFixedItem,
} from "../db/repo";
import { ChannelLedgerConflict, channelOverview, deleteChannelAwareTxn, restoreChannelAwareTxn, updateChannelAwareTxn } from "./channel-ledger";
import { loadInstallmentsState } from "./installment-state";
import {
  cancelInstallmentPlan,
  createInstallmentPlan,
  deleteInstallmentPlan,
  InstallmentConflictError,
  InstallmentNotFoundError,
  InstallmentValidationError,
  linkInstallmentExpense,
  listDaftar,
  listLinkableExpenses,
  payInstallment,
  previewInstallmentCancellation,
  previewInstallmentPayment,
  previewInstallmentRestore,
  previewInstallmentSettlement,
  restoreInstallmentPlan,
  settleInstallmentPlan,
  syncInstallmentPaymentAmount,
  undoInstallmentPayment,
  undoInstallmentSettlement,
  unlinkInstallmentPayment,
  unlinkInstallmentSettlement,
  updateInstallmentPlan,
  type NewInstallmentPlanInput,
} from "./installments";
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

function plan(over: Partial<NewInstallmentPlanInput> = {}) {
  return createInstallmentPlan(db, userId, TODAY, {
    name: "Phone",
    categoryId: shoppingId,
    monthlyAmount: 150_000,
    nextDueDate: "2027-01-24",
    paymentsRemaining: 3,
    ...over,
  });
}

let batch = 0;
function pay(planId: number, over: Partial<{ amount: number; date: string; batchId: string; spendingChannelId: number | null; categoryId: number }> = {}) {
  batch += 1;
  return payInstallment(db, userId, planId, {
    amount: 150_000,
    date: TODAY,
    batchId: `payment-${batch}`,
    categoryId: shoppingId,
    spendingChannelId: cash,
    ...over,
  }, TODAY);
}

async function cashRemaining(): Promise<number> {
  const overview = await channelOverview(db, userId, TODAY, TODAY);
  return overview.channels.find((channel) => channel.channelId === cash)!.remaining;
}

/** The user's whole schedule, as the budget reads it. */
async function installmentsState() {
  return loadInstallmentsState(db, userId);
}

/** The dated rows of a plan, as the schedule the user reviewed. */
function terms(rows: { id: number; dueDate: string; plannedAmount: number }[]) {
  return rows.map((row) => ({ id: row.id, dueDate: row.dueDate, plannedAmount: row.plannedAmount }));
}

describe("Daftar", () => {
  it("is empty before the first plan", async () => {
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans).toEqual([]);
    expect(daftar.nextDue).toBeNull();
    expect(daftar.reservedThisCycle).toBe(0);
  });

  it("creates a plan with a dated row per payment, its total, remaining amount and dates", async () => {
    const created = await plan();
    expect(created.rows.map((row) => row.dueDate)).toEqual(["2027-01-24", "2027-02-24", "2027-03-24"]);
    expect(created.rows.every((row) => row.plannedAmount === 150_000 && row.status === "unpaid")).toBe(true);
    expect(created).toMatchObject({
      remainingAmount: 450_000,
      remainingCount: 3,
      totalCount: 3,
      paidCount: 0,
      lastDueDate: "2027-03-24",
      completed: false,
      overdue: false,
    });
    expect(created.nextDue).toEqual({ rowId: created.rows[0]!.id, dueDate: "2027-01-24", amount: 150_000 });

    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans).toHaveLength(1);
    expect(daftar.nextDue).toMatchObject({ planId: created.id, planName: "Phone", dueDate: "2027-01-24", amount: 150_000 });
  });

  it("keeps the anchor day across February and back to the 31st", async () => {
    const created = await plan({ nextDueDate: "2027-01-31", paymentsRemaining: 3 });
    expect(created.rows.map((row) => row.dueDate)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });

  it("defaults the category to the first active expense category", async () => {
    const created = await createInstallmentPlan(db, userId, TODAY, {
      name: "Laptop",
      monthlyAmount: 100_000,
      nextDueDate: "2027-01-24",
      paymentsRemaining: 1,
    });
    const first = (await getCategories(db, userId)).find((category) => category.kind === "expense" && !category.archived)!;
    expect(created.categoryId).toBe(first.id);
  });

  it("allows an overdue next due and carries it in the reserve", async () => {
    const created = await plan({ nextDueDate: "2026-12-20", paymentsRemaining: 1 });
    expect(created.overdue).toBe(true);
    expect((await listDaftar(db, userId, TODAY)).reservedThisCycle).toBe(150_000);
  });

  it("puts a due on payday in the next cycle", async () => {
    await plan({ nextDueDate: "2027-01-25", paymentsRemaining: 1 });
    expect((await listDaftar(db, userId, TODAY)).reservedThisCycle).toBe(0);
    expect((await listDaftar(db, userId, "2027-01-25")).reservedThisCycle).toBe(150_000);
  });
});

describe("payment", () => {
  it("leaves the ledger and batch free when review rejects the payment", async () => {
    const created = await plan();
    const input = { amount: 150_000, date: TODAY, batchId: "rejected-review", spendingChannelId: cash };
    const before = await cashRemaining();
    const failure = new Error("review changed");
    await expect(payInstallment(db, userId, created.id, input, TODAY, async (tx) => {
      await tx.insertAssistantConfirmation(userId, input.batchId, "digest");
      throw failure;
    })).rejects.toBe(failure);
    expect(await db.getAssistantConfirmation(userId, input.batchId)).toBeNull();
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(0);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(0);
    expect(await cashRemaining()).toBe(before);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.rows[0]!.status).toBe("unpaid");

    const saved = await payInstallment(db, userId, created.id, input, TODAY);
    expect(saved.replayed).toBe(false);
    // A recorded batch has already passed review. A retry must not consume a second confirmation.
    const review = vi.fn(async () => { throw failure; });
    await expect(payInstallment(db, userId, created.id, input, TODAY, review))
      .resolves.toMatchObject({ paymentId: saved.paymentId, replayed: true });
    expect(review).not.toHaveBeenCalled();
    expect(await cashRemaining()).toBe(before - input.amount);
  });

  it("previews the row, cycle, remaining amount, reserve and Safe-to-Spend", async () => {
    const created = await plan();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    const preview = await previewInstallmentPayment(db, userId, created.id, { date: TODAY }, TODAY);
    expect(preview).toMatchObject({
      rowId: created.rows[0]!.id,
      amount: 150_000,
      unpaidBefore: 150_000,
      rowStatusAfter: "settled",
      remainingAmountBefore: 450_000,
      remainingAmountAfter: 300_000,
      reserveBefore: 150_000,
      reserveAfter: 0,
      defaultCategoryId: shoppingId,
      defaultChannelId: cash,
    });
    expect(preview.cycle.start).toBe("2026-12-25");
    // Actual spending replaces the reserve: Safe-to-Spend does not move.
    expect(preview.safeToSpendAfter.available).toBe(before.available);
  });

  it("saves one linked Ledger expense, debits the channel once, and leaves Safe-to-Spend flat", async () => {
    const created = await plan();
    const snapshot = await buildSnapshot(db, userId, TODAY);
    const before = safeToSpend(snapshot);
    const channelBefore = await cashRemaining();

    const result = await pay(created.id);
    expect(result.replayed).toBe(false);

    const cycle = snapshot.current.cycle;
    const expenses = (await listTxns(db, userId, cycle.start, cycle.end)).filter((txn) => txn.id === result.transactionId);
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ amount: 150_000, type: "expense", categoryId: shoppingId, spendingChannelId: cash, date: TODAY });
    expect(await cashRemaining()).toBe(channelBefore - 150_000);

    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.available).toBe(before.available);
    expect(after.installment).toBe(150_000);

    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]).toMatchObject({ remainingAmount: 300_000, remainingCount: 2, paidCount: 1 });
    expect(daftar.plans[0]!.rows[0]!.status).toBe("settled");
    expect(daftar.reservedThisCycle).toBe(0);
  });

  it("is idempotent per batch: a repeat Confirm returns the same payment", async () => {
    const created = await plan();
    const first = await pay(created.id, { batchId: "same-batch" });
    const channel = await cashRemaining();
    const second = await pay(created.id, { batchId: "same-batch" });
    expect(second).toMatchObject({ paymentId: first.paymentId, transactionId: first.transactionId, replayed: true });
    const other = await db.createSpendingChannel(userId, "Card", "card");
    await expect(pay(created.id, { batchId: "same-batch", spendingChannelId: other.id })).rejects.toThrow("batch already used");
    expect(await cashRemaining()).toBe(channel);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(1);
  });

  it("keeps two same-category plans and a Fixed Cost as separate deductions", async () => {
    await upsertFixedItem(db, userId, { name: "Rent", categoryId: rentId, expectedAmount: 200_000 });
    const phone = await plan({ name: "Phone" });
    await plan({ name: "Fridge", monthlyAmount: 100_000, paymentsRemaining: 2 });

    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(before.fixed).toBe(200_000);
    expect(before.installment).toBe(250_000);
    expect(before.available).toBe(1_000_000 - 200_000 - 250_000);

    const preview = await previewInstallmentPayment(db, userId, phone.id, { date: TODAY }, TODAY);
    expect(preview).toMatchObject({ reserveBefore: 250_000, reserveAfter: 100_000, remainingAmountAfter: 300_000 });
    await pay(phone.id);
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after).toMatchObject(preview.safeToSpendAfter);
    expect(after.fixed).toBe(200_000);
    expect(after.installment).toBe(250_000); // 150k actual + 100k still due on the other plan
    expect(after.available).toBe(before.available);
  });

  it("previews a selected future row without writing salary and keeps another plan's actual spending", async () => {
    const phone = await plan();
    const fridge = await plan({ name: "Fridge", monthlyAmount: 100_000 });
    const today = "2027-01-25";
    const rowId = phone.rows[2]!.id;
    const preview = () => previewInstallmentPayment(db, userId, phone.id, { rowId, date: today }, today);
    expect((await preview()).safeToSpendBefore.available).toBe(500_000);
    expect(await listTxns(db, userId, today, "2027-02-24")).toEqual([]);
    await payInstallment(db, userId, fridge.id, { date: today, amount: 100_000, batchId: "fridge" }, today);
    const projected = await preview();
    expect(projected.safeToSpendAfter.available).toBe(350_000);
    const input = { date: today, amount: 150_000, rowId, batchId: "early" };
    await payInstallment(db, userId, phone.id, input, today);
    expect(safeToSpend(await buildSnapshot(db, userId, today))).toMatchObject(projected.safeToSpendAfter);
    const saved = (await listDaftar(db, userId, today)).plans.find((item) => item.id === phone.id)!;
    expect(saved.rows.map((item) => item.status)).toEqual(["unpaid", "unpaid", "settled"]);
    await expect(payInstallment(db, userId, phone.id, { ...input, rowId: phone.rows[0]!.id }, today)).rejects.toThrow("batch already used");
  });

  it("excludes a paid installment from Fixed Costs category deductions", async () => {
    await upsertFixedItem(db, userId, { name: "Phone bill", categoryId: shoppingId, expectedAmount: 100_000 });
    const created = await plan();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(before.fixed).toBe(100_000);

    await pay(created.id);
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.fixed).toBe(100_000); // not max(100k, 150k paid)
    expect(after.installment).toBe(150_000);
    expect(after.available).toBe(before.available);
  });

  it("rejects a channel that would go negative and changes nothing", async () => {
    const empty = (await db.createSpendingChannel(userId, "Empty", "empty")).id;
    const created = await plan();
    const txnsBefore = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).length;
    let caught: unknown;
    try {
      await pay(created.id, { spendingChannelId: empty });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ChannelLedgerConflict);
    expect((caught as ChannelLedgerConflict).reason).toBe("insufficient_channel_funds");
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).length).toBe(txnsBefore);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(0);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.remainingAmount).toBe(450_000);
  });

  it("undoes a payment: expense reversed, link removed, row reopened, channel restored", async () => {
    const created = await plan();
    const channel = await cashRemaining();
    const result = await pay(created.id);
    expect(await undoInstallmentPayment(db, userId, result.paymentId, TODAY)).toBe(true);
    expect(await cashRemaining()).toBe(channel);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(0);
    expect((await db.getTxnChannelState(userId, result.transactionId))?.deletedAt).not.toBeNull();
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.remainingAmount).toBe(450_000);
  });

  it("undoes a partial payment: the row goes back to unpaid and its reserve comes back", async () => {
    const created = await plan();
    const channel = await cashRemaining();
    const result = await pay(created.id, { amount: 60_000 });
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.rows[0]).toMatchObject({ status: "partially_paid", paidAmount: 60_000 });

    expect(await undoInstallmentPayment(db, userId, result.paymentId, TODAY)).toBe(true);
    expect(await cashRemaining()).toBe(channel);
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "unpaid", paidAmount: 0 });
    expect(daftar.reservedThisCycle).toBe(150_000);
    expect(daftar.paidThisCycle).toBe(0);
  });
});

describe("partial and early payments", () => {
  it("takes a part of the row and keeps the rest reserved", async () => {
    const created = await plan();
    const before = safeToSpend(await buildSnapshot(db, userId, TODAY));
    const preview = await previewInstallmentPayment(db, userId, created.id, { amount: 60_000, date: TODAY }, TODAY);
    expect(preview).toMatchObject({
      rowId: created.rows[0]!.id,
      amount: 60_000,
      unpaidBefore: 150_000,
      unpaidAfter: 90_000,
      rowStatusAfter: "partially_paid",
      remainingAmountBefore: 450_000,
      remainingAmountAfter: 390_000,
      reserveBefore: 150_000,
      reserveAfter: 90_000,
    });
    // The actual spending replaces the reserve it settles: Safe-to-Spend does not move.
    expect(preview.safeToSpendAfter.available).toBe(before.available);

    const result = await pay(created.id, { amount: 60_000 });
    expect(result.amount).toBe(60_000);
    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find((txn) => txn.id === result.transactionId);
    expect(expense).toMatchObject({ amount: 60_000, type: "expense" });

    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]).toMatchObject({ remainingAmount: 390_000, remainingCount: 3, paidCount: 0, completed: false });
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "partially_paid", paidAmount: 60_000 });
    expect(daftar.reservedThisCycle).toBe(90_000);
    expect(daftar.paidThisCycle).toBe(60_000);
    expect(safeToSpend(await buildSnapshot(db, userId, TODAY)).available).toBe(before.available);
  });

  it("refuses more than the row's unpaid amount and changes nothing", async () => {
    const created = await plan();
    const channel = await cashRemaining();
    await expect(pay(created.id, { amount: 150_001 })).rejects.toBeInstanceOf(InstallmentValidationError);
    expect(await cashRemaining()).toBe(channel);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(0);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toEqual([]);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.remainingAmount).toBe(450_000);
  });

  it("keeps the batch free after a refusal, so the user can fix the amount and retry", async () => {
    const created = await plan();
    await expect(pay(created.id, { amount: 150_001, batchId: "retry" })).rejects.toBeInstanceOf(InstallmentValidationError);

    const first = await pay(created.id, { amount: 60_000, batchId: "retry" });
    expect(first.replayed).toBe(false);
    // The same Confirm twice returns the first payment instead of charging the channel twice.
    const again = await pay(created.id, { amount: 60_000, batchId: "retry" });
    expect(again).toMatchObject({ paymentId: first.paymentId, transactionId: first.transactionId, replayed: true });
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(1);
  });

  it("pays a future row early and leaves the other rows alone", async () => {
    const created = await plan();
    const today = "2027-01-25";
    const rowId = created.rows[2]!.id;
    await payInstallment(db, userId, created.id, { rowId, amount: 150_000, date: today, batchId: "early" }, today);

    const daftar = await listDaftar(db, userId, today);
    expect(daftar.plans[0]!.rows.map((row) => row.status)).toEqual(["unpaid", "unpaid", "settled"]);
    expect(daftar.plans[0]!.remainingAmount).toBe(300_000);
    expect(daftar.plans[0]!.nextDue).toEqual({ rowId: created.rows[0]!.id, dueDate: "2027-01-24", amount: 150_000 });
    // The early payment spends this cycle's money now: the row it paid reserves nothing in this
    // cycle, and the two open rows still reserve theirs.
    expect(daftar.paidThisCycle).toBe(150_000);
    expect(daftar.reservedThisCycle).toBe(300_000);

    const state = await installmentsState();
    // The paid row reserves nothing in the cycle it was due in: only the two open rows do.
    expect(installmentImpact(state, cycleFor("2027-03-01", 25), today)).toMatchObject({ actual: 0, reserve: 300_000 });
  });

  it("keeps the closed cycle's reserve when the payment lands after payday", async () => {
    const today = "2027-01-26";
    const created = await plan({ nextDueDate: "2027-01-24", paymentsRemaining: 1 });
    await payInstallment(db, userId, created.id, { amount: 150_000, date: today, batchId: "late" }, today);

    const state = await installmentsState();
    // The closed cycle keeps what it reserved through its end.
    expect(installmentImpact(state, cycleFor("2026-12-25", 25), today)).toMatchObject({ actual: 0, reserve: 150_000 });
    // The payment replaces the overdue reserve in the cycle it was dated in.
    expect(installmentImpact(state, cycleFor(today, 25), today)).toMatchObject({ actual: 150_000, reserve: 0 });
  });

  it("backdates the payment across payday and recomputes both cycles", async () => {
    const today = "2027-01-26";
    const created = await plan({ nextDueDate: "2027-01-24", paymentsRemaining: 1 });
    // The closed cycle has its own salary, so a payment dated inside it can be paid from it.
    await ensureSalary(db, userId, cycleFor("2026-12-25", 25), { user: await getUser(db, userId) });
    await payInstallment(db, userId, created.id, { amount: 150_000, date: "2027-01-23", batchId: "backdated" }, today);

    const state = await installmentsState();
    // The row settles before payday: the closed cycle spends what it reserved, and the new cycle
    // carries no overdue reserve.
    expect(installmentImpact(state, cycleFor("2026-12-25", 25), today)).toMatchObject({ actual: 150_000, reserve: 0 });
    expect(installmentImpact(state, cycleFor(today, 25), today)).toMatchObject({ actual: 0, reserve: 0 });
  });

  it("carries a partial payment across payday: 600 of 1,500 before it, the 900 after it", async () => {
    const today = "2027-01-26";
    const created = await plan({ nextDueDate: "2027-01-24", paymentsRemaining: 1 });
    // The closed cycle has its own salary, so a payment dated inside it can be paid from it.
    await ensureSalary(db, userId, cycleFor("2026-12-25", 25), { user: await getUser(db, userId) });
    const closed = cycleFor("2026-12-25", 25);
    const current = cycleFor(today, 25);

    // 600 of the 1,500 before payday: the row keeps 900 unpaid, and the closed cycle holds the
    // rest of what it reserved.
    await payInstallment(db, userId, created.id, { amount: 60_000, date: "2026-12-30", batchId: "part-before" }, today);
    let state = await installmentsState();
    expect(installmentImpact(state, closed, today)).toMatchObject({ actual: 60_000, reserve: 90_000 });
    // The overdue 900 carries into the new cycle's reserve.
    expect(installmentImpact(state, current, today)).toMatchObject({ actual: 0, reserve: 90_000 });
    const open = await listDaftar(db, userId, today);
    expect(open.plans[0]!.rows[0]).toMatchObject({ status: "partially_paid", paidAmount: 60_000 });
    expect(open.plans[0]!.remainingAmount).toBe(90_000);

    // The rest after payday replaces the overdue reserve in the new cycle, and the closed cycle
    // keeps what it reserved through its end.
    await payInstallment(db, userId, created.id, { amount: 90_000, date: "2027-01-26", batchId: "rest-after" }, today);
    state = await installmentsState();
    expect(installmentImpact(state, closed, today)).toMatchObject({ actual: 60_000, reserve: 90_000 });
    expect(installmentImpact(state, current, today)).toMatchObject({ actual: 90_000, reserve: 0 });
    const settled = await listDaftar(db, userId, today);
    expect(settled.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
    expect(settled.plans[0]!.remainingAmount).toBe(0);
  });
});

describe("entering a schedule", () => {
  it("keeps the anchor day across the short months", async () => {
    const created = await plan({ nextDueDate: "2027-01-31", paymentsRemaining: 6, monthlyAmount: 100_000 });
    expect(created.rows.map((row) => row.dueDate)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
      "2027-06-30",
    ]);
  });

  it("saves the reviewed rows, their total and their last date", async () => {
    const created = await createInstallmentPlan(db, userId, TODAY, {
      name: "Phone",
      categoryId: shoppingId,
      monthlyAmount: 100_000,
      nextDueDate: "2027-01-31",
      paymentsRemaining: 6,
      schedule: [
        { dueDate: "2027-01-31", plannedAmount: 150_000 },
        { dueDate: "2027-02-28", plannedAmount: 100_000 },
        { dueDate: "2027-03-31", plannedAmount: 100_000 },
        { dueDate: "2027-04-30", plannedAmount: 120_000 },
        { dueDate: "2027-05-31", plannedAmount: 100_000 },
        { dueDate: "2027-06-30", plannedAmount: 50_000 },
      ],
    });
    expect(created.rows.map((row) => row.plannedAmount)).toEqual([150_000, 100_000, 100_000, 120_000, 100_000, 50_000]);
    expect(created.remainingAmount).toBe(620_000);
    expect(created.remainingCount).toBe(6);
    expect(created.lastDueDate).toBe("2027-06-30");
    // The dues fall in the Pay Cycle after next: the 31 Jan due is inside the 25 Jan - 24 Feb cycle.
    expect((await listDaftar(db, userId, TODAY)).reservedThisCycle).toBe(0);
    expect((await listDaftar(db, userId, "2027-02-01")).reservedThisCycle).toBe(150_000);
  });

  it("keeps the optional facts and leaves the unknown ones blank", async () => {
    const created = await createInstallmentPlan(db, userId, TODAY, {
      name: "Phone",
      categoryId: shoppingId,
      monthlyAmount: 150_000,
      nextDueDate: "2027-01-24",
      paymentsRemaining: 2,
      provider: "Vodafone",
      purchaseDate: "2026-12-24",
      cashPrice: 600_000,
      financedAmount: 500_000,
      downPaymentAmount: 100_000,
      downPaymentDate: "2026-12-24",
      priorCount: 5,
      priorAmount: 750_000,
      priorLastPaidDate: "2026-10-24",
      notes: "the blue one",
    });
    expect(created).toMatchObject({
      provider: "Vodafone",
      purchaseDate: "2026-12-24",
      cashPrice: 600_000,
      financedAmount: 500_000,
      downPaymentAmount: 100_000,
      downPaymentDate: "2026-12-24",
      priorCount: 5,
      priorAmount: 750_000,
      priorLastPaidDate: "2026-10-24",
      notes: "the blue one",
    });
    const plain = await plan();
    expect(plain).toMatchObject({
      provider: null,
      purchaseDate: null,
      cashPrice: null,
      financedAmount: null,
      downPaymentAmount: null,
      downPaymentDate: null,
      priorCount: null,
      priorAmount: null,
      priorLastPaidDate: null,
      notes: null,
    });
  });

  it("creates no rows, expenses or reserves for the prior progress and the down payment", async () => {
    const created = await createInstallmentPlan(db, userId, TODAY, {
      name: "Phone",
      categoryId: shoppingId,
      monthlyAmount: 150_000,
      nextDueDate: "2027-01-24",
      paymentsRemaining: 2,
      downPaymentAmount: 300_000,
      downPaymentDate: "2026-12-24",
      priorCount: 5,
      priorAmount: 750_000,
      priorLastPaidDate: "2026-10-24",
    });
    expect(created.rows).toHaveLength(2);
    expect(created.remainingAmount).toBe(300_000);
    const expenses = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense");
    expect(expenses).toEqual([]);
    // Only the first due is inside this Pay Cycle: the prior progress and the down payment add nothing.
    expect((await listDaftar(db, userId, TODAY)).reservedThisCycle).toBe(150_000);
  });

  it("refuses a schedule with no amount", async () => {
    const base = {
      name: "Phone",
      categoryId: shoppingId,
      monthlyAmount: 100_000,
      nextDueDate: "2027-01-31",
      paymentsRemaining: 2,
    };
    await expect(
      createInstallmentPlan(db, userId, TODAY, {
        ...base,
        schedule: [{ dueDate: "2027-01-31", plannedAmount: 0 }],
      }),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
  });

  it("reads the schedule in date order", async () => {
    const created = await createInstallmentPlan(db, userId, TODAY, {
      name: "Phone",
      categoryId: shoppingId,
      monthlyAmount: 100_000,
      nextDueDate: "2027-01-31",
      paymentsRemaining: 2,
      schedule: [
        { dueDate: "2027-02-28", plannedAmount: 100_000 },
        { dueDate: "2027-01-31", plannedAmount: 100_000 },
      ],
    });
    expect(created.rows.map((row) => row.dueDate)).toEqual(["2027-01-31", "2027-02-28"]);
  });
});

describe("forward edits", () => {
  it("allows facts-only edits when every remaining row is partly paid without changing its terms", async () => {
    const created = await plan({ paymentsRemaining: 1 });
    const [txnId] = await db.insertTxns(userId, "partly-paid-only", [
      {
        date: TODAY,
        amount: 50_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "phone",
        note: "",
        source: "form",
      },
    ]);
    await db.insertInstallmentPayment(userId, { scheduleId: created.rows[0]!.id, transactionId: txnId, amount: 50_000 });

    const updated = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      { name: "Phone from Ahmed", paidRowIds: [created.rows[0]!.id] },
      TODAY,
    );

    expect(updated.name).toBe("Phone from Ahmed");
    expect(updated.rows).toMatchObject([
      { id: created.rows[0]!.id, dueDate: created.rows[0]!.dueDate, plannedAmount: 150_000, paidAmount: 50_000, status: "partially_paid" },
    ]);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(1);
    await expect(
      updateInstallmentPlan(
        db,
        userId,
        created.id,
        {
          paidRowIds: [created.rows[0]!.id],
          schedule: [{ id: created.rows[0]!.id, dueDate: "2027-02-24", plannedAmount: 150_000 }],
        },
        TODAY,
      ),
    ).rejects.toThrow("paid payment terms cannot be changed");
  });

  it("changes the unpaid payments only and keeps the settled one", async () => {
    const created = await plan({ paymentsRemaining: 3 });
    await pay(created.id);
    const updated = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      {
        schedule: [
          { id: created.rows[1]!.id, dueDate: "2027-02-28", plannedAmount: 200_000 },
          { id: created.rows[2]!.id, dueDate: "2027-03-31", plannedAmount: 200_000 },
        ],
      },
      TODAY,
    );
    expect(updated.rows.map((row) => [row.dueDate, row.plannedAmount, row.status])).toEqual([
      ["2027-01-24", 150_000, "settled"],
      ["2027-02-28", 200_000, "unpaid"],
      ["2027-03-31", 200_000, "unpaid"],
    ]);
    expect(updated.remainingAmount).toBe(400_000);
    expect(updated.nextDue).toEqual({ rowId: created.rows[1]!.id, dueDate: "2027-02-28", amount: 200_000 });
    expect(updated.lastDueDate).toBe("2027-03-31");
    // The moved due now falls in the Pay Cycle after next, so this one reserves nothing.
    expect((await listDaftar(db, userId, TODAY)).reservedThisCycle).toBe(0);
    expect((await listDaftar(db, userId, "2027-03-01")).reservedThisCycle).toBe(200_000);
  });

  it("keeps a partly paid row and its link, even when the paid rows are not next to each other", async () => {
    const created = await plan({ paymentsRemaining: 4 });
    await pay(created.id);
    // A partly paid third row: a fixture, because the service only pays a row in full for now.
    const [txnId] = await db.insertTxns(userId, "partly-paid", [
      {
        date: TODAY,
        amount: 50_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "phone",
        note: "",
        source: "form",
      },
    ]);
    await db.insertInstallmentPayment(userId, { scheduleId: created.rows[2]!.id, transactionId: txnId, amount: 50_000 });

    const updated = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      {
        schedule: [
          { id: created.rows[1]!.id, dueDate: "2027-02-24", plannedAmount: 200_000 },
          { id: created.rows[3]!.id, dueDate: "2027-04-24", plannedAmount: 200_000 },
        ],
      },
      TODAY,
    );
    expect(updated.rows.map((row) => row.status)).toEqual(["settled", "unpaid", "partially_paid", "unpaid"]);
    expect(updated.rows[2]).toMatchObject({ dueDate: "2027-03-24", plannedAmount: 150_000, paidAmount: 50_000 });
    expect(updated.remainingAmount).toBe(500_000);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(2);
  });

  it("refuses to change a row that already has a payment", async () => {
    const created = await plan({ paymentsRemaining: 2 });
    await pay(created.id);
    await expect(
      updateInstallmentPlan(
        db,
        userId,
        created.id,
        { schedule: [{ id: created.rows[0]!.id, dueDate: "2027-01-24", plannedAmount: 200_000 }] },
        TODAY,
      ),
    ).rejects.toThrow("a payment landed while you were editing");
  });

  it("rejects a stale edit when a payment landed while the user was editing", async () => {
    const created = await plan({ paymentsRemaining: 3 });
    // The user opened the plan and read its schedule; then a payment landed on the first row.
    const stale = terms(created.rows);
    await pay(created.id);

    await expect(
      updateInstallmentPlan(
        db,
        userId,
        created.id,
        { schedule: stale.map((row, index) => ({ ...row, plannedAmount: index === 1 ? 200_000 : row.plannedAmount })) },
        TODAY,
      ),
    ).rejects.toThrow("a payment landed while you were editing");

    // The plan the user edited is not the plan in the database: the paid rows are the ones it has.
    await expect(
      updateInstallmentPlan(
        db,
        userId,
        created.id,
        { paidRowIds: [], schedule: stale.slice(1) },
        TODAY,
      ),
    ).rejects.toThrow("the plan changed while you were editing");

    // Nothing was written: the payment and its row are untouched.
    const saved = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(saved.rows.map((row) => row.status)).toEqual(["settled", "unpaid", "unpaid"]);
    expect(saved.remainingAmount).toBe(300_000);
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(1);
  });

  it("accepts an edit whose paid rows still match the plan", async () => {
    const created = await plan({ paymentsRemaining: 3 });
    await pay(created.id);
    const saved = (await listDaftar(db, userId, TODAY)).plans[0]!;
    const paidRowIds = saved.rows.filter((row) => row.status !== "unpaid").map((row) => row.id);
    const updated = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      {
        paidRowIds,
        schedule: saved.rows
          .filter((row) => row.status === "unpaid")
          .map((row) => ({ id: row.id, dueDate: row.dueDate, plannedAmount: 200_000 })),
      },
      TODAY,
    );
    expect(updated.remainingAmount).toBe(400_000);
    expect(updated.rows.map((row) => row.status)).toEqual(["settled", "unpaid", "unpaid"]);
  });

  it("refuses to edit a settled plan", async () => {
    const created = await plan({ paymentsRemaining: 1 });
    await pay(created.id);
    await expect(updateInstallmentPlan(db, userId, created.id, { name: "New name" }, TODAY)).rejects.toThrow("read-only");
  });

  it("adds and drops unpaid payments", async () => {
    const created = await plan({ paymentsRemaining: 3 });
    const added = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      {
        schedule: [
          ...terms(created.rows),
          { dueDate: "2027-04-24", plannedAmount: 150_000 },
        ],
      },
      TODAY,
    );
    expect(added.rows).toHaveLength(4);
    expect(added.lastDueDate).toBe("2027-04-24");
    expect(added.remainingAmount).toBe(600_000);

    const dropped = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      { schedule: terms(added.rows.slice(0, 2)) },
      TODAY,
    );
    expect(dropped.rows).toHaveLength(2);
    expect(dropped.remainingAmount).toBe(300_000);
  });

  it("lets the later change win over the earlier one", async () => {
    const created = await plan({ nextDueDate: "2027-01-31", paymentsRemaining: 6, monthlyAmount: 100_000 });
    const first = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      {
        schedule: [
          { id: created.rows[0]!.id, dueDate: "2027-01-31", plannedAmount: 150_000 },
          { id: created.rows[1]!.id, dueDate: "2027-02-28", plannedAmount: 100_000 },
          { id: created.rows[2]!.id, dueDate: "2027-03-31", plannedAmount: 100_000 },
          { id: created.rows[3]!.id, dueDate: "2027-04-30", plannedAmount: 120_000 },
          { id: created.rows[4]!.id, dueDate: "2027-05-31", plannedAmount: 100_000 },
          { id: created.rows[5]!.id, dueDate: "2027-06-30", plannedAmount: 50_000 },
        ],
      },
      TODAY,
    );
    expect(first.remainingAmount).toBe(620_000);

    const second = await updateInstallmentPlan(
      db,
      userId,
      created.id,
      {
        schedule: [
          { id: created.rows[0]!.id, dueDate: "2027-01-31", plannedAmount: 150_000 },
          { id: created.rows[1]!.id, dueDate: "2027-02-28", plannedAmount: 100_000 },
          { id: created.rows[2]!.id, dueDate: "2027-03-31", plannedAmount: 100_000 },
          { id: created.rows[3]!.id, dueDate: "2027-04-30", plannedAmount: 120_000 },
          { id: created.rows[4]!.id, dueDate: "2027-05-31", plannedAmount: 120_000 },
          { id: created.rows[5]!.id, dueDate: "2027-06-30", plannedAmount: 50_000 },
        ],
      },
      TODAY,
    );
    expect(second.remainingAmount).toBe(640_000);
    expect(second.lastDueDate).toBe("2027-06-30");
  });

  it("changes the default category for later payments only", async () => {
    const created = await plan({ paymentsRemaining: 2 });
    const result = await pay(created.id);
    const updated = await updateInstallmentPlan(db, userId, created.id, { categoryId: rentId }, TODAY);
    expect(updated.categoryId).toBe(rentId);
    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find((txn) => txn.id === result.transactionId);
    expect(expense?.categoryId).toBe(shoppingId);
  });

  it("keeps the optional facts and lets the user clear them", async () => {
    const created = await plan({ provider: "Vodafone", notes: "the blue one" });
    expect(created).toMatchObject({ provider: "Vodafone", notes: "the blue one" });
    const cleared = await updateInstallmentPlan(db, userId, created.id, { provider: null, notes: null }, TODAY);
    expect(cleared).toMatchObject({ provider: null, notes: null });
  });

  it("does not touch another profile's plan", async () => {
    const created = await plan();
    const other = await createUser(db, { name: "Other", language: "en", salary: 500_000, payDay: 1 });
    await expect(updateInstallmentPlan(db, other, created.id, { name: "Taken" }, TODAY)).rejects.toBeInstanceOf(
      InstallmentNotFoundError,
    );
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.name).toBe("Phone");
  });

  it("refuses an edit that would drop a row whose payment is only soft-deleted", async () => {
    const created = await plan({ paymentsRemaining: 2 });
    const payment = await pay(created.id, { amount: 150_000 });
    // The Ledger deletes the expense: the link stays and can come back, so the row may not go.
    await deleteChannelAwareTxn(db, userId, payment.transactionId);

    await expect(
      updateInstallmentPlan(
        db,
        userId,
        created.id,
        { schedule: [{ id: created.rows[1]!.id, dueDate: "2027-02-24", plannedAmount: 150_000 }] },
        TODAY,
      ),
    ).rejects.toBeInstanceOf(InstallmentConflictError);

    // Nothing moved: the row the user dropped is still there.
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.rows).toHaveLength(2);
    expect(view.rows.map((row) => row.dueDate)).toEqual(["2027-01-24", "2027-02-24"]);
  });
});

describe("linking an existing expense", () => {
  it("keeps an expense ordinary when review rejects the link", async () => {
    const created = await plan();
    const transactionId = await expense({ batchId: "rejected-link-review" });
    const before = await cashRemaining();
    const input = { rowId: created.rows[0]!.id, transactionId };
    const failure = new Error("review changed");
    await expect(linkInstallmentExpense(db, userId, created.id, input, async (tx) => {
      await tx.insertAssistantConfirmation(userId, "rejected-link-review", "digest");
      throw failure;
    })).rejects.toBe(failure);
    expect(await db.getAssistantConfirmation(userId, "rejected-link-review")).toBeNull();
    expect(await listInstallmentPayments(db, userId, created.id)).toHaveLength(0);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.rows[0]!.status).toBe("unpaid");
    expect((await db.getTxnChannelState(userId, transactionId))?.deletedAt).toBeNull();
    expect(await cashRemaining()).toBe(before);

    const saved = await linkInstallmentExpense(db, userId, created.id, input);
    expect(saved).toMatchObject({ transactionId, replayed: false });
    // An expense-link retry still checks the reviewed expense, even if this link already exists.
    await expect(linkInstallmentExpense(db, userId, created.id, input, async () => {
      throw failure;
    })).rejects.toBe(failure);
    expect(await listInstallmentPayments(db, userId, created.id)).toMatchObject([{ id: saved.paymentId }]);
    expect(await cashRemaining()).toBe(before);
  });

  /** An ordinary Ledger expense the user recorded before the link. */
  async function expense(over: {
    amount?: number;
    date?: string;
    batchId?: string;
    channelId?: number | null;
    categoryId?: number;
    merchant?: string;
    note?: string;
  } = {}): Promise<number> {
    batch += 1;
    const [id] = await db.insertTxns(userId, over.batchId ?? `expense-${batch}`, [
      {
        date: over.date ?? TODAY,
        amount: over.amount ?? 90_000,
        type: "expense",
        categoryId: over.categoryId ?? shoppingId,
        spendingChannelId: over.channelId === undefined ? cash : over.channelId,
        merchantNorm: over.merchant ?? "phone shop",
        note: over.note ?? "",
        source: "form",
      },
    ]);
    return id;
  }

  it("settles the row with the whole expense and keeps the channel and the other plan's reserve", async () => {
    await upsertFixedItem(db, userId, { name: "Rent", categoryId: rentId, expectedAmount: 200_000 });
    const phone = await plan({ name: "Phone", paymentsRemaining: 1 });
    const fridge = await plan({ name: "Fridge", monthlyAmount: 100_000, paymentsRemaining: 1 });
    const today = "2027-01-15";

    // Income 10,000, rent 2,000, the phone's 1,500 and the fridge's 1,000.
    const before = safeToSpend(await buildSnapshot(db, userId, today));
    expect(before.fixed).toBe(200_000);
    expect(before.installment).toBe(250_000);
    expect(before.available).toBe(550_000);

    // 600 of the phone's 1,500, recorded from the plan.
    await pay(phone.id, { amount: 60_000 });
    expect(safeToSpend(await buildSnapshot(db, userId, today)).available).toBe(550_000);

    // A separate 900 expense, recorded as ordinary spending: it counts twice for a moment.
    const ordinary = await expense({ amount: 90_000, date: "2027-01-15" });
    expect(safeToSpend(await buildSnapshot(db, userId, today)).available).toBe(460_000);

    const channelBefore = await cashRemaining();
    const linked = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    expect(linked).toMatchObject({ amount: 90_000, replayed: false, rowId: phone.rows[0]!.id });

    const after = safeToSpend(await buildSnapshot(db, userId, today));
    // The double count is gone: the phone's impact is 1,500 and the fridge still reserves 1,000.
    expect(after.available).toBe(550_000);
    expect(after.installment).toBe(250_000);
    // The channel is not charged again: the money was already spent.
    expect(await cashRemaining()).toBe(channelBefore);

    const daftar = await listDaftar(db, userId, today);
    const phoneRow = daftar.plans.find((item) => item.id === phone.id)!.rows[0]!;
    expect(phoneRow).toMatchObject({ status: "settled", paidAmount: 150_000 });
    expect(daftar.plans.find((item) => item.id === fridge.id)!.rows[0]).toMatchObject({ status: "unpaid", paidAmount: 0 });
    expect(daftar.reservedThisCycle).toBe(100_000);
  });

  it("keeps the expense's own fields and its channel", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 90_000, date: "2027-01-12", merchant: "souq", note: "the blue one" });
    await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });

    const expenseRow = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).find((txn) => txn.id === ordinary)!;
    expect(expenseRow).toMatchObject({
      date: "2027-01-12",
      amount: 90_000,
      categoryId: shoppingId,
      spendingChannelId: cash,
      merchantNorm: "souq",
      note: "the blue one",
    });
    // The link is what the Ledger shows as the expense's plan.
    const payments = await listInstallmentPayments(db, userId, phone.id);
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ transactionId: ordinary, amount: 90_000 });
    // The origin-aware read tells the link from a payment the plan created.
    expect((await getInstallmentPaymentWithOrigin(db, userId, payments[0]!.id))?.origin).toBe("link");
  });

  it("lists the user's own unlinked expenses with their date, amount, category and channel", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 90_000, date: "2027-01-15" });
    const unassigned = await expense({ amount: 20_000, date: "2027-01-12", channelId: null, merchant: "cash only" });
    await db.insertTxns(userId, "an-income", [
      {
        date: TODAY,
        amount: 50_000,
        type: "income",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "",
        note: "",
        source: "form",
      },
    ]);

    const view = await listLinkableExpenses(db, userId, phone.id, {});
    expect(view.unpaid).toBe(150_000);
    expect(view.expenses.map((candidate) => candidate.id)).toEqual([ordinary, unassigned]);
    expect(view.expenses[0]).toMatchObject({
      date: "2027-01-15",
      amount: 90_000,
      categoryId: shoppingId,
      spendingChannelId: cash,
      channelName: "Cash",
      fits: true,
    });
    // An expense with no channel stays in the list.
    expect(view.expenses[1]).toMatchObject({ spendingChannelId: null, channelName: null });

    // The search and the filters narrow the list down.
    expect((await listLinkableExpenses(db, userId, phone.id, { search: "cash only" })).expenses.map((c) => c.id)).toEqual([unassigned]);
    expect((await listLinkableExpenses(db, userId, phone.id, { channelId: "unassigned" })).expenses.map((c) => c.id)).toEqual([unassigned]);
    expect((await listLinkableExpenses(db, userId, phone.id, { categoryId: rentId })).expenses).toEqual([]);

    // A linked expense leaves the list.
    await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    expect((await listLinkableExpenses(db, userId, phone.id, {})).expenses.map((c) => c.id)).toEqual([unassigned]);
  });

  it("refuses an expense bigger than the row's unpaid amount and changes nothing", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const big = await expense({ amount: 200_000 });
    await expect(linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: big })).rejects.toBeInstanceOf(
      InstallmentValidationError,
    );
    expect(await listInstallmentPayments(db, userId, phone.id)).toHaveLength(0);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.remainingAmount).toBe(150_000);
  });

  it("refuses a settled row and a second link to another row", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const fridge = await plan({ name: "Fridge", monthlyAmount: 100_000, paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 90_000 });
    const link = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });

    // The same link again is the same link, not a second one.
    const again = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    expect(again).toMatchObject({ paymentId: link.paymentId, replayed: true });
    // Another row refuses the same expense.
    await expect(
      linkInstallmentExpense(db, userId, fridge.id, { rowId: fridge.rows[0]!.id, transactionId: ordinary }),
    ).rejects.toBeInstanceOf(InstallmentConflictError);
    expect(await listInstallmentPayments(db, userId)).toHaveLength(1);

    // A settled row takes nothing more.
    await pay(phone.id, { amount: 60_000 });
    expect((await listDaftar(db, userId, TODAY)).plans.find((item) => item.id === phone.id)!.rows[0]).toMatchObject({ status: "settled" });
    const other = await expense({ amount: 10_000 });
    await expect(
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: other }),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
  });

  it("returns the same link when the retry comes after the row settled", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 150_000 });
    const link = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.rows[0]).toMatchObject({ status: "settled" });

    // The row is settled now, but the retry still returns the link it made.
    const again = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    expect(again).toMatchObject({ paymentId: link.paymentId, replayed: true });
    expect(await listInstallmentPayments(db, userId, phone.id)).toHaveLength(1);
  });

  it("lets one of two competing links win and refuses the other", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const first = await expense({ amount: 90_000, batchId: "compete-1" });
    const second = await expense({ amount: 90_000, batchId: "compete-2" });
    const results = await Promise.allSettled([
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: first }),
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: second }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    // The row collects what it plans to collect, and no more.
    const row = (await listDaftar(db, userId, TODAY)).plans[0]!.rows[0]!;
    expect(row.paidAmount).toBeLessThanOrEqual(row.plannedAmount);
    expect(await listInstallmentPayments(db, userId, phone.id)).toHaveLength(1);
  });

  it("does not touch another profile's plan or expense", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const other = await createUser(db, { name: "Ali", language: "en", salary: 500_000, payDay: 1 });
    const [foreign] = await db.insertTxns(other, "ali-expense", [
      {
        date: TODAY,
        amount: 90_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: null,
        merchantNorm: "phone shop",
        note: "",
        source: "form",
      },
    ]);

    await expect(
      linkInstallmentExpense(db, other, phone.id, { rowId: phone.rows[0]!.id, transactionId: foreign }),
    ).rejects.toBeInstanceOf(InstallmentNotFoundError);
    await expect(
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: foreign }),
    ).rejects.toBeInstanceOf(InstallmentNotFoundError);
    await expect(listLinkableExpenses(db, other, phone.id, {})).rejects.toBeInstanceOf(InstallmentNotFoundError);
    expect(await listInstallmentPayments(db, userId, phone.id)).toHaveLength(0);
  });

  it("undoes a link without touching the expense, and a payment with its own expense", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 150_000 });
    const link = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    const channel = await cashRemaining();

    expect(await undoInstallmentPayment(db, userId, link.paymentId, TODAY)).toBe(true);
    // The expense was the user's own record: it stays, and it is ordinary spending again.
    expect((await db.getTxnChannelState(userId, ordinary))?.deletedAt).toBeNull();
    expect(await cashRemaining()).toBe(channel);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.rows[0]).toMatchObject({ status: "unpaid", paidAmount: 0 });

    // A payment the plan created still reverses its own expense.
    const payment = await pay(phone.id);
    expect(await undoInstallmentPayment(db, userId, payment.paymentId, TODAY)).toBe(true);
    expect((await db.getTxnChannelState(userId, payment.transactionId))?.deletedAt).not.toBeNull();
  });

  it("unlinks a payment and keeps the expense as ordinary spending", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 150_000, date: "2027-01-15" });
    const today = "2027-01-15";
    const link = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    const channel = await cashRemaining();
    const linked = safeToSpend(await buildSnapshot(db, userId, today));
    expect(linked.installment).toBe(150_000);

    expect(await unlinkInstallmentPayment(db, userId, link.paymentId)).toBe(true);
    expect(await unlinkInstallmentPayment(db, userId, link.paymentId)).toBe(false);

    const after = safeToSpend(await buildSnapshot(db, userId, today));
    // The row reserves what it owes again, and the expense is ordinary spending again.
    expect(after.installment).toBe(150_000);
    expect(after.available).toBe(linked.available - 150_000);
    // The channel is not touched: the money was spent either way.
    expect(await cashRemaining()).toBe(channel);
    expect((await db.getTxnChannelState(userId, ordinary))?.deletedAt).toBeNull();
    expect((await listDaftar(db, userId, today)).plans[0]!.rows[0]).toMatchObject({ status: "unpaid", paidAmount: 0 });
  });

  it("pages through the candidates so none of them is out of reach", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    // 120 expenses that look alike: the first page holds 100 of them.
    for (let index = 0; index < 120; index += 1) {
      await db.insertTxns(userId, `many-${index}`, [
        {
          date: "2027-01-15",
          amount: 1_000,
          type: "expense",
          categoryId: shoppingId,
          spendingChannelId: cash,
          merchantNorm: "same shop",
          note: "same note",
          source: "form",
        },
      ]);
    }

    const first = await listLinkableExpenses(db, userId, phone.id, {});
    expect(first.expenses).toHaveLength(100);
    expect(first.nextCursor).not.toBeNull();

    const second = await listLinkableExpenses(db, userId, phone.id, { cursor: first.nextCursor! });
    expect(second.expenses).toHaveLength(20);
    expect(second.nextCursor).toBeNull();

    // Every candidate is reachable: the two pages cover them all, and none is repeated.
    const ids = [...first.expenses, ...second.expenses].map((candidate) => candidate.id);
    expect(new Set(ids).size).toBe(120);
  });

  it("refuses a link before the origin column is there, and keeps the payment path working", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 90_000 });
    // The origin column is added by hand: without it a link cannot say where its expense came
    // from, so the link is refused rather than guessed.
    const column = vi.spyOn(db, "columnExists").mockResolvedValue(false);
    await expect(
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary }),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
    expect(await listInstallmentPayments(db, userId, phone.id)).toHaveLength(0);

    // A payment the plan created still works, and its Undo still reverses its expense: without the
    // column no link can exist, so every payment is one the plan created.
    const payment = await pay(phone.id);
    expect(await undoInstallmentPayment(db, userId, payment.paymentId, TODAY)).toBe(true);
    expect((await db.getTxnChannelState(userId, payment.transactionId))?.deletedAt).not.toBeNull();
    column.mockRestore();
  });

  it("tells a link from a payment the plan created", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const ordinary = await expense({ amount: 90_000 });
    const link = await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    const payment = await pay(phone.id, { amount: 10_000 });

    // The ordinary read leaves the origin out, so it works before the column is there.
    const legacy = await listInstallmentPayments(db, userId, phone.id);
    expect(legacy).toHaveLength(2);
    expect(legacy.every((row) => row.origin === undefined)).toBe(true);

    // The origin-aware read tells the two apart.
    expect((await getInstallmentPaymentWithOrigin(db, userId, link.paymentId))?.origin).toBe("link");
    expect((await getInstallmentPaymentWithOrigin(db, userId, payment.paymentId))?.origin).toBe("payment");
  });
});

describe("paying a plan off", () => {
  it("records one expense for the exact sum and settles every row it covers", async () => {
    const phone = await plan();
    const preview = await previewInstallmentSettlement(db, userId, phone.id, { date: TODAY }, TODAY);
    expect(preview.amount).toBe(450_000);
    expect(preview.allocations.map((row) => row.unpaid)).toEqual([150_000, 150_000, 150_000]);

    const channel = await cashRemaining();
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-1" },
      TODAY,
    );
    expect(settled).toMatchObject({ amount: 450_000, replayed: false });
    expect(settled.allocations).toHaveLength(3);

    // One expense, one debit.
    const expenses = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense");
    expect(expenses).toHaveLength(1);
    expect(expenses[0]!.amount).toBe(450_000);
    expect(await cashRemaining()).toBe(channel - 450_000);

    // The plan completes: nothing is left to pay and no row reserves anything.
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.completed).toBe(true);
    expect(view.remainingAmount).toBe(0);
    expect(view.rows.every((row) => row.status === "settled")).toBe(true);
    const state = await installmentsState();
    const impact = installmentImpact(state, cycleFor(TODAY, 25), TODAY);
    expect(impact.actual).toBe(450_000);
    expect(impact.reserve).toBe(0);
  });

  it("covers the unpaid part of a partly paid row and leaves the payment alone", async () => {
    const phone = await plan();
    await pay(phone.id, { amount: 60_000 });
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 390_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-2" },
      TODAY,
    );
    expect(settled.amount).toBe(390_000);
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.rows[0]).toMatchObject({ paidAmount: 150_000, status: "settled" });
    expect(view.paidAmount).toBe(450_000);
  });

  it("undoes the whole allocation set at once: rows, plan, reserve, budget and channel", async () => {
    const phone = await plan();
    await pay(phone.id, { amount: 60_000 });
    const channel = await cashRemaining();
    const budget = safeToSpend(await buildSnapshot(db, userId, TODAY));
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 390_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-3" },
      TODAY,
    );

    expect(await undoInstallmentSettlement(db, userId, settled.settlementId, TODAY)).toBe(true);
    // The expense the plan created is reversed with it.
    expect((await db.getTxnChannelState(userId, settled.transactionId))?.deletedAt).not.toBeNull();
    expect(await listInstallmentSettlements(db, userId, phone.id)).toHaveLength(0);
    // The partly paid row is partly paid again, and the plan is active again.
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.rows[0]).toMatchObject({ paidAmount: 60_000, status: "partially_paid" });
    expect(view.completed).toBe(false);
    expect(view.remainingAmount).toBe(390_000);
    // The channel and the budget are where they were.
    expect(await cashRemaining()).toBe(channel);
    expect(safeToSpend(await buildSnapshot(db, userId, TODAY)).available).toBe(budget.available);
  });

  it("unlinks the whole set and keeps the expense as ordinary spending", async () => {
    const phone = await plan();
    const channel = await cashRemaining();
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-4" },
      TODAY,
    );

    expect(await unlinkInstallmentSettlement(db, userId, settled.settlementId)).toBe(true);
    expect(await unlinkInstallmentSettlement(db, userId, settled.settlementId)).toBe(false);
    // The expense stays: it is ordinary spending again.
    expect((await db.getTxnChannelState(userId, settled.transactionId))?.deletedAt).toBeNull();
    expect(await cashRemaining()).toBe(channel - 450_000);
    // The rows owe what they owe again.
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.remainingAmount).toBe(450_000);
    expect(view.completed).toBe(false);
  });

  it("is retry-safe: the same batch returns the first payoff and debits once", async () => {
    const phone = await plan();
    const first = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-5" },
      TODAY,
    );
    const channel = await cashRemaining();
    const again = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-5" },
      TODAY,
    );
    expect(again.replayed).toBe(true);
    expect(again.settlementId).toBe(first.settlementId);
    expect(await cashRemaining()).toBe(channel);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(1);
  });

  it("rejects conflicting payoff replays without changing either plan or the ledger", async () => {
    const phone = await plan();
    const laptop = await plan({ name: "Laptop" });
    const otherChannel = (await db.createSpendingChannel(userId, "Bank", "bank")).id;
    const input = { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-conflict" };
    const first = await settleInstallmentPlan(db, userId, phone.id, input, TODAY);
    const balance = await cashRemaining();
    const ledger = await listTxns(db, userId, "0000-01-01", "9999-12-31");
    const plans = (await listDaftar(db, userId, TODAY)).plans;
    for (const [planId, changes] of [
      [laptop.id, {}],
      [phone.id, { amount: 400_000 }],
      [phone.id, { date: "2027-01-09" }],
      [phone.id, { spendingChannelId: otherChannel }],
      [phone.id, { categoryId: rentId }],
    ] as const) {
      await expect(settleInstallmentPlan(db, userId, planId, { ...input, ...changes }, TODAY))
        .rejects.toThrow("batch already used");
    }
    expect(await cashRemaining()).toBe(balance);
    expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toEqual(ledger);
    expect((await listDaftar(db, userId, TODAY)).plans).toEqual(plans);
    expect(await listInstallmentSettlements(db, userId, laptop.id)).toHaveLength(0);
    expect(await settleInstallmentPlan(db, userId, phone.id, input, TODAY)).toEqual({ ...first, replayed: true });
  });

  it("rejects a payoff replay after the expense is deleted", async () => {
    const phone = await plan();
    const input = { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-deleted" };
    const first = await settleInstallmentPlan(db, userId, phone.id, input, TODAY);
    await deleteChannelAwareTxn(db, userId, first.transactionId);
    const balance = await cashRemaining();
    await expect(settleInstallmentPlan(db, userId, phone.id, input, TODAY)).rejects.toThrow("batch already used");
    expect(await cashRemaining()).toBe(balance);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.remainingAmount).toBe(450_000);
  });

  it("locks the amount to the exact sum of the remainders", async () => {
    const phone = await plan();
    await expect(
      settleInstallmentPlan(
        db,
        userId,
        phone.id,
        { amount: 400_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-6" },
        TODAY,
      ),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
    expect(await listInstallmentSettlements(db, userId, phone.id)).toHaveLength(0);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(0);
  });

  it("moves the allocations with the expense's date and keeps both cycles whole", async () => {
    const phone = await plan();
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: "2027-01-09", spendingChannelId: cash, batchId: "payoff-7" },
      TODAY,
    );
    const before = await listInstallmentSettlementAllocations(db, userId, settled.settlementId);
    expect(before.every((allocation) => allocation.date === "2027-01-09")).toBe(true);

    // The next cycle has its own income, so the payoff can move across payday.
    await ensureSalary(db, userId, cycleFor("2027-02-02", 25));
    await updateChannelAwareTxn(db, userId, settled.transactionId, { date: "2027-02-02" });
    const after = await listInstallmentSettlementAllocations(db, userId, settled.settlementId);
    expect(after.every((allocation) => allocation.date === "2027-02-02")).toBe(true);

    const state = await installmentsState();
    // The cycle the payoff left keeps the reserve it had.
    const january = installmentImpact(state, cycleFor("2027-01-10", 25), "2027-02-02");
    expect(january.actual).toBe(0);
    expect(january.reserve).toBe(150_000);
    // The cycle it joined carries the spending.
    const february = installmentImpact(state, cycleFor("2027-02-02", 25), "2027-02-02");
    expect(february.actual).toBe(450_000);
    expect(february.reserve).toBe(0);
  });

  it("refuses a payoff of a plan that has no unpaid row", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    await pay(phone.id);
    await expect(
      previewInstallmentSettlement(db, userId, phone.id, { date: TODAY }, TODAY),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
  });

  it("refuses a second payoff of the same plan", async () => {
    const phone = await plan();
    await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-10" },
      TODAY,
    );
    await expect(
      settleInstallmentPlan(
        db,
        userId,
        phone.id,
        { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-11" },
        TODAY,
      ),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
    // One expense and one debit: the second attempt changed nothing.
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(1);
    expect(await listInstallmentSettlements(db, userId, phone.id)).toHaveLength(1);
  });

  it("rejects a channel that would go negative and changes nothing", async () => {
    const empty = (await db.createSpendingChannel(userId, "Empty", "empty")).id;
    const phone = await plan();
    const txnsBefore = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).length;

    await expect(
      settleInstallmentPlan(
        db,
        userId,
        phone.id,
        { amount: 450_000, date: TODAY, spendingChannelId: empty, batchId: "payoff-12" },
        TODAY,
      ),
    ).rejects.toBeInstanceOf(ChannelLedgerConflict);
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).length).toBe(txnsBefore);
    expect(await listInstallmentSettlements(db, userId, phone.id)).toHaveLength(0);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.remainingAmount).toBe(450_000);
  });

  it("brings a deleted payoff back with every allocation, or not at all", async () => {
    const phone = await plan();
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 450_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-8" },
      TODAY,
    );
    // The Ledger deletes the expense: the payoff stops counting and the rows open again.
    await deleteChannelAwareTxn(db, userId, settled.transactionId);
    const deleted = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(deleted.completed).toBe(false);
    expect(deleted.remainingAmount).toBe(450_000);

    // It comes back with every allocation it made.
    expect(await restoreChannelAwareTxn(db, userId, settled.transactionId)).toBe(true);
    const restored = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(restored.completed).toBe(true);
    expect(restored.remainingAmount).toBe(0);
  });

  it("refuses to bring a payoff back when it no longer fits the row it covers", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 150_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-9" },
      TODAY,
    );
    await deleteChannelAwareTxn(db, userId, settled.transactionId);
    // The row is open again and takes a new payment.
    await pay(phone.id, { amount: 150_000 });

    // The payoff does not fit any more: it comes back with none of its allocations.
    await expect(restoreChannelAwareTxn(db, userId, settled.transactionId)).rejects.toBeInstanceOf(
      InstallmentValidationError,
    );
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.remainingAmount).toBe(0);
    expect(view.completed).toBe(true);
  });

  it("does not let a row a payoff settled take a second payment", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 150_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-18" },
      TODAY,
    );

    // The row is settled: the preview and the payment refuse it.
    await expect(
      previewInstallmentPayment(db, userId, phone.id, { rowId: phone.rows[0]!.id, date: TODAY }, TODAY),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
    await expect(pay(phone.id, { amount: 10_000 })).rejects.toBeInstanceOf(InstallmentValidationError);

    // The picker has nothing left for it, and never offers the payoff's own expense.
    const picker = await listLinkableExpenses(db, userId, phone.id, { rowId: phone.rows[0]!.id });
    expect(picker.unpaid).toBe(0);
    expect(picker.expenses.some((candidate) => candidate.id === settled.transactionId)).toBe(false);

    // Linking to it is refused as well.
    batch += 1;
    const [ordinary] = await db.insertTxns(userId, "late-expense", [
      {
        date: TODAY,
        amount: 90_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "phone shop",
        note: "",
        source: "form",
      },
    ]);
    await expect(
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary }),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
  });

  it("counts the payoff in the room a linked payment has", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    batch += 1;
    const [ordinary] = await db.insertTxns(userId, "room-expense", [
      {
        date: TODAY,
        amount: 60_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "phone shop",
        note: "",
        source: "form",
      },
    ]);
    await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary });
    // The payoff covers the rest of the row.
    await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 90_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-19" },
      TODAY,
    );

    // The linked payment cannot grow: the row already collects what it plans.
    await expect(syncInstallmentPaymentAmount(db, userId, ordinary, 100_000)).rejects.toBeInstanceOf(
      InstallmentValidationError,
    );
    // The amount it already has still fits.
    await syncInstallmentPaymentAmount(db, userId, ordinary, 60_000);
  });

  it("refuses to edit a plan a payoff settled, so its rows and allocations stay", async () => {
    const phone = await plan({ paymentsRemaining: 2 });
    await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 300_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-20" },
      TODAY,
    );

    await expect(updateInstallmentPlan(db, userId, phone.id, { name: "Phone 2" }, TODAY)).rejects.toBeInstanceOf(
      InstallmentValidationError,
    );
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.name).toBe("Phone");
    expect(view.rows).toHaveLength(2);
    expect(view.completed).toBe(true);
  });

  it("does not delete a plan whose payment is only soft-deleted", async () => {
    const phone = await plan();
    const payment = await pay(phone.id);
    await deleteChannelAwareTxn(db, userId, payment.transactionId);
    // The link is still there and can come back: the plan is not deleted.
    await expect(deleteInstallmentPlan(db, userId, phone.id)).rejects.toBeInstanceOf(InstallmentValidationError);
    expect((await listDaftar(db, userId, TODAY)).plans).toHaveLength(1);
  });

  it("does not delete a plan whose payoff is only soft-deleted", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 150_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-21" },
      TODAY,
    );
    await deleteChannelAwareTxn(db, userId, settled.transactionId);
    await expect(deleteInstallmentPlan(db, userId, phone.id)).rejects.toBeInstanceOf(InstallmentValidationError);
    expect((await listDaftar(db, userId, TODAY)).plans).toHaveLength(1);
  });

  it("does not bring back a payoff whose allocations do not add up to what it paid", async () => {
    const phone = await plan({ paymentsRemaining: 1 });
    const settled = await settleInstallmentPlan(
      db,
      userId,
      phone.id,
      { amount: 150_000, date: TODAY, spendingChannelId: cash, batchId: "payoff-22" },
      TODAY,
    );
    await deleteChannelAwareTxn(db, userId, settled.transactionId);
    // The allocation is gone: the payoff no longer says what it paid.
    await deleteInstallmentSettlementAllocations(db, userId, settled.settlementId);

    await expect(restoreChannelAwareTxn(db, userId, settled.transactionId)).rejects.toBeInstanceOf(
      InstallmentValidationError,
    );
    expect((await db.getTxnChannelState(userId, settled.transactionId))?.deletedAt).not.toBeNull();
  });
});

describe("cancelling a plan", () => {
  it("previews the unpaid amount and the reserve the cancellation releases", async () => {
    const phone = await plan();
    await pay(phone.id, { amount: 60_000 });
    const preview = await previewInstallmentCancellation(db, userId, phone.id, TODAY);
    expect(preview.unpaidAmount).toBe(390_000);
    expect(preview.paidAmount).toBe(60_000);
    expect(preview.linkedPaymentCount).toBe(1);
    expect(preview.reserveBefore).toBe(90_000);
    expect(preview.reserveAfter).toBe(0);
    expect(preview.safeToSpendAfter.available).toBe(preview.safeToSpendBefore.available + 90_000);
  });

  it("voids only the unpaid remainders, keeps the payments and releases the current reserve", async () => {
    const phone = await plan();
    const payment = await pay(phone.id, { amount: 60_000 });
    const channel = await cashRemaining();

    const cancelled = await cancelInstallmentPlan(db, userId, phone.id, { reason: "bought it cash" }, TODAY);
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.cancelledAt).toBe(TODAY);
    expect(cancelled.cancellationReason).toBe("bought it cash");
    expect(cancelled.cancelledUnpaidAmount).toBe(390_000);
    // The payment stays: its ledger record and its channel effect are untouched.
    expect((await db.getTxnChannelState(userId, payment.transactionId))?.deletedAt).toBeNull();
    expect(await cashRemaining()).toBe(channel);
    // The plan waits in the history: nothing is due any more.
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.nextDue).toBeNull();
    expect(daftar.reservedThisCycle).toBe(0);
    expect(daftar.plans[0]!.remainingAmount).toBe(0);
  });

  it("keeps what a closed cycle reserved and releases what the current cycle reserved", async () => {
    const old = await plan({ nextDueDate: "2026-12-24", paymentsRemaining: 2 });
    const before = installmentImpact(await installmentsState(), cycleFor("2026-12-10", 25), TODAY);
    expect(before.reserve).toBe(150_000);

    await cancelInstallmentPlan(db, userId, old.id, {}, TODAY);
    const state = await installmentsState();
    // The cycle that closed before the cancellation keeps its reserve.
    expect(installmentImpact(state, cycleFor("2026-12-10", 25), TODAY).reserve).toBe(150_000);
    // The current cycle releases it.
    expect(installmentImpact(state, cycleFor(TODAY, 25), TODAY).reserve).toBe(0);
  });

  it("keeps the dated snapshot when an old payment is corrected later", async () => {
    const phone = await plan();
    const payment = await pay(phone.id, { amount: 60_000 });
    await cancelInstallmentPlan(db, userId, phone.id, {}, TODAY);

    await unlinkInstallmentPayment(db, userId, payment.paymentId);
    const view = (await listDaftar(db, userId, TODAY)).plans[0]!;
    expect(view.cancelled).toBe(true);
    expect(view.cancelledUnpaidAmount).toBe(390_000);
    // The correction does not bring the reserve back.
    expect(installmentImpact(await installmentsState(), cycleFor(TODAY, 25), TODAY).reserve).toBe(0);
  });

  it("blocks the cancellation while a linked expense is dated in the future", async () => {
    const phone = await plan();
    batch += 1;
    const [future] = await db.insertTxns(userId, "future-expense", [
      {
        date: "2027-02-01",
        amount: 90_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "phone shop",
        note: "",
        source: "form",
      },
    ]);
    await linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: future });

    const preview = await previewInstallmentCancellation(db, userId, phone.id, TODAY);
    expect(preview.blocked).toMatchObject({ transactionId: future, date: "2027-02-01", amount: 90_000 });
    await expect(cancelInstallmentPlan(db, userId, phone.id, {}, TODAY)).rejects.toBeInstanceOf(InstallmentValidationError);
    expect((await listDaftar(db, userId, TODAY)).plans[0]!.cancelled).toBe(false);

    // The user corrects it and tries again.
    await updateChannelAwareTxn(db, userId, future, { date: "2027-01-09" });
    const cancelled = await cancelInstallmentPlan(db, userId, phone.id, {}, TODAY);
    expect(cancelled.cancelled).toBe(true);
  });

  it("takes no new payment, no new link and no edit while the plan is cancelled", async () => {
    const phone = await plan();
    await cancelInstallmentPlan(db, userId, phone.id, {}, TODAY);
    batch += 1;
    const [ordinary] = await db.insertTxns(userId, "late-expense", [
      {
        date: TODAY,
        amount: 90_000,
        type: "expense",
        categoryId: shoppingId,
        spendingChannelId: cash,
        merchantNorm: "phone shop",
        note: "",
        source: "form",
      },
    ]);

    await expect(pay(phone.id, { amount: 10_000 })).rejects.toBeInstanceOf(InstallmentValidationError);
    await expect(
      linkInstallmentExpense(db, userId, phone.id, { rowId: phone.rows[0]!.id, transactionId: ordinary }),
    ).rejects.toBeInstanceOf(InstallmentValidationError);
    await expect(updateInstallmentPlan(db, userId, phone.id, { name: "Phone 2" }, TODAY)).rejects.toBeInstanceOf(
      InstallmentValidationError,
    );
  });

  it("deletes a plan only when it has no linked payment", async () => {
    const phone = await plan();
    await pay(phone.id);
    await expect(deleteInstallmentPlan(db, userId, phone.id)).rejects.toBeInstanceOf(InstallmentValidationError);
    expect((await listDaftar(db, userId, TODAY)).plans).toHaveLength(1);

    const free = await plan({ name: "Fridge", paymentsRemaining: 1 });
    expect(await deleteInstallmentPlan(db, userId, free.id)).toBe(true);
    expect((await listDaftar(db, userId, TODAY)).plans).toHaveLength(1);
  });
});

describe("restoring a plan", () => {
  it("previews the reserve that comes back and the overdue dues it resumes", async () => {
    const phone = await plan({ nextDueDate: "2026-12-24", paymentsRemaining: 3 });
    await cancelInstallmentPlan(db, userId, phone.id, {}, TODAY);
    const preview = await previewInstallmentRestore(db, userId, phone.id, TODAY);
    expect(preview.unpaidAmount).toBe(450_000);
    expect(preview.overdueAmount).toBe(150_000);
    expect(preview.reserveBefore).toBe(0);
    expect(preview.reserveAfter).toBe(300_000);
    expect(preview.becomesCompleted).toBe(false);
  });

  it("resumes the current and future dues, creates no expense and keeps the plan active", async () => {
    const phone = await plan({ nextDueDate: "2026-12-24", paymentsRemaining: 3 });
    await cancelInstallmentPlan(db, userId, phone.id, {}, TODAY);
    const expensesBefore = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense").length;

    const restored = await restoreInstallmentPlan(db, userId, phone.id, "2027-01-20");
    expect(restored.cancelled).toBe(false);
    expect(restored.cancelledAt).toBeNull();
    expect(restored.remainingAmount).toBe(450_000);
    expect(restored.nextDue?.dueDate).toBe("2026-12-24");
    expect((await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense")).toHaveLength(expensesBefore);
  });

  it("does not bring back a reserve for a cycle that closed while the plan was cancelled", async () => {
    const phone = await plan();
    await cancelInstallmentPlan(db, userId, phone.id, {}, "2027-01-10");
    await restoreInstallmentPlan(db, userId, phone.id, "2027-02-02");

    const state = await installmentsState();
    // The cycle that closed while the plan was cancelled keeps nothing.
    expect(installmentImpact(state, cycleFor("2027-01-10", 25), "2027-02-02").reserve).toBe(0);
    // The current cycle reserves the dues that are due in it again.
    expect(installmentImpact(state, cycleFor("2027-02-02", 25), "2027-02-02").reserve).toBe(300_000);
  });

  it("goes through repeated cancellation periods and keeps each snapshot", async () => {
    const phone = await plan();
    await cancelInstallmentPlan(db, userId, phone.id, { reason: "first" }, "2027-01-10");
    await restoreInstallmentPlan(db, userId, phone.id, "2027-01-20");
    await cancelInstallmentPlan(db, userId, phone.id, { reason: "second" }, "2027-02-01");

    const view = (await listDaftar(db, userId, "2027-02-01")).plans[0]!;
    expect(view.cancelled).toBe(true);
    expect(view.cancellations).toHaveLength(2);
    expect(view.cancellations[0]).toMatchObject({ startedAt: "2027-01-10", endedAt: "2027-01-20", reason: "first" });
    expect(view.cancellations[1]).toMatchObject({ startedAt: "2027-02-01", endedAt: null, reason: "second" });
  });

  it("refuses to restore a plan that is not cancelled", async () => {
    const phone = await plan();
    await expect(previewInstallmentRestore(db, userId, phone.id, TODAY)).rejects.toBeInstanceOf(InstallmentValidationError);
    await expect(restoreInstallmentPlan(db, userId, phone.id, TODAY)).rejects.toBeInstanceOf(InstallmentValidationError);
  });
});

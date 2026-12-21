import { beforeEach, describe, expect, it } from "vitest";
import { safeToSpend } from "@masroof/domain/formulas";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, listInstallmentPayments, listTxns, updateUser, upsertFixedItem } from "../db/repo";
import { ChannelLedgerConflict, channelOverview } from "./channel-ledger";
import {
  createInstallmentPlan,
  listDaftar,
  payInstallment,
  previewInstallmentPayment,
  undoInstallmentPayment,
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
});

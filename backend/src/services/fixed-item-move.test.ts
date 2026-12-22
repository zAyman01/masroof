import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeToSpend } from "@masroof/domain/formulas";
import { fixedTotal } from "@masroof/domain/formulas";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import {
  createUser,
  listFixedItemRetirements,
  listFixedItems,
  listInstallmentPlans,
  listTxns,
  updateUser,
  upsertFixedItem,
} from "../db/repo";
import { channelOverview } from "./channel-ledger";
import { cancelInstallmentPlan, deleteInstallmentPlan } from "./installments";
import {
  moveFixedItemToInstallments,
  previewFixedItemMove,
  type MoveFixedItemInput,
} from "./fixed-item-move";
import { buildSnapshot } from "./ledger";

const TODAY = "2027-01-10"; // payday 25 -> cycle 2026-12-25 .. 2027-01-24
let db: Db;
let userId: number;
let cash: number;
let shoppingId: number;
let groceriesId: number;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  const categories = await getCategories(db, userId);
  shoppingId = categories.find((category) => category.key === "shopping")!.id;
  groceriesId = categories.find((category) => category.key === "groceries")!.id;
  // The salary lands on Cash, so the channel has money to spend.
  await buildSnapshot(db, userId, TODAY);
});

/** A monthly commitment the user wants to move into a plan. */
async function cost(over: { name?: string; categoryId?: number; expected?: number } = {}): Promise<number> {
  return upsertFixedItem(db, userId, {
    name: over.name ?? "Phone",
    categoryId: over.categoryId ?? shoppingId,
    expectedAmount: over.expected ?? 150_000,
  });
}

let request = 0;
/** The request key of one move: the same key twice is one move. */
function key(): string {
  request += 1;
  return `move-${request}`;
}

function moveInput(over: Partial<MoveFixedItemInput> = {}): MoveFixedItemInput {
  return {
    nextDueDate: "2027-01-24",
    paymentsRemaining: 3,
    requestId: key(),
    ...over,
  };
}

async function cashRemaining(): Promise<number> {
  const overview = await channelOverview(db, userId, TODAY, TODAY);
  return overview.channels.find((channel) => channel.channelId === cash)!.remaining;
}

/** An ordinary Ledger expense the user recorded before the move. */
let batch = 0;
async function expense(over: {
  amount?: number;
  date?: string;
  categoryId?: number;
  channelId?: number | null;
  merchant?: string;
} = {}): Promise<number> {
  batch += 1;
  const [id] = await db.insertTxns(userId, `expense-${batch}`, [
    {
      date: over.date ?? TODAY,
      amount: over.amount ?? 150_000,
      type: "expense",
      categoryId: over.categoryId ?? shoppingId,
      spendingChannelId: over.channelId === undefined ? cash : over.channelId,
      merchantNorm: over.merchant ?? "phone shop",
      note: "",
      source: "form",
    },
  ]);
  return id;
}

/** The money the user has left to spend, as the dashboard reads it. */
async function available(): Promise<number> {
  return safeToSpend(await buildSnapshot(db, userId, TODAY)).available;
}

describe("moving a fixed cost into installments", () => {
  it("retires the cost from this cycle onward and activates exactly one plan", async () => {
    const phone = await cost({ expected: 150_000 });
    expect(await available()).toBe(850_000);

    const result = await moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY);
    expect(result).toMatchObject({ replayed: false, paymentId: null, transactionId: null });

    // The cost is gone from the commitments, and one plan took its place.
    expect(await listFixedItems(db, userId)).toEqual([]);
    const plans = await listInstallmentPlans(db, userId);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ name: "Phone", categoryId: shoppingId, monthlyAmount: 150_000, nextDueDate: "2027-01-24" });

    // The reserve moved with it: the same money is still set aside.
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.fixed).toBe(0);
    expect(after.installment).toBe(150_000);
    expect(after.available).toBe(850_000);
  });

  it("keeps the retirement record: the cost's own facts and the cycle it stopped reserving from", async () => {
    const phone = await cost({ name: "Phone", expected: 150_000 });
    await moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY);
    const retirements = await listFixedItemRetirements(db, userId);
    expect(retirements).toHaveLength(1);
    expect(retirements[0]).toMatchObject({
      fixedItemId: phone,
      name: "Phone",
      categoryId: shoppingId,
      expectedAmount: 150_000,
      retiredAt: TODAY,
      retiredFrom: "2026-12-25",
    });
  });

  it("the preview writes nothing", async () => {
    const phone = await cost({ expected: 150_000 });
    const preview = await previewFixedItemMove(db, userId, phone, moveInput(), TODAY);

    expect(preview.fixedTotalBefore).toBe(150_000);
    expect(preview.fixedTotalAfter).toBe(0);
    expect(preview.planReserve).toBe(150_000);
    expect(preview.safeToSpendBefore.available).toBe(850_000);
    expect(preview.safeToSpendAfter.available).toBe(850_000);
    expect(preview.currentDue).toEqual({ dueDate: "2027-01-24", amount: 150_000, unpaid: 150_000 });

    // Nothing was written: the cost is still there and no plan was made.
    expect(await listFixedItems(db, userId)).toHaveLength(1);
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
    expect(await listFixedItemRetirements(db, userId)).toEqual([]);
  });

  it("links the expense the user already recorded, without charging the channel again", async () => {
    const phone = await cost({ expected: 150_000 });
    const paid = await expense({ amount: 150_000, date: TODAY });
    const channelBefore = await cashRemaining();

    const result = await moveFixedItemToInstallments(
      db,
      userId,
      phone,
      moveInput({ payment: { mode: "link", transactionId: paid } }),
      TODAY,
    );
    expect(result.replayed).toBe(false);
    expect(result.transactionId).toBe(paid);

    // The money was already spent: the channel is not charged a second time.
    expect(await cashRemaining()).toBe(channelBefore);
    // The row is settled by the expense that was already there.
    const plans = await listInstallmentPlans(db, userId);
    expect(plans).toHaveLength(1);
    const rows = await db.listScheduledInstallments(userId, plans[0]!.id);
    expect(rows[0]!.dueDate).toBe("2027-01-24");
    const links = await db.listInstallmentPayments(userId);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ transactionId: paid, amount: 150_000 });

    // The reserve became the payment: the same money is still set aside.
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.installment).toBe(150_000);
    expect(after.available).toBe(850_000);
  });

  it("records the actual payment once, and charges the channel once", async () => {
    const phone = await cost({ expected: 150_000 });
    const channelBefore = await cashRemaining();

    const result = await moveFixedItemToInstallments(
      db,
      userId,
      phone,
      moveInput({
        payment: { mode: "record", amount: 150_000, date: TODAY, spendingChannelId: cash },
      }),
      TODAY,
    );
    expect(result.replayed).toBe(false);
    expect(result.transactionId).not.toBeNull();

    // The channel is charged exactly once, for the payment the user made.
    expect(await cashRemaining()).toBe(channelBefore - 150_000);
    const txns = await listTxns(db, userId, TODAY, TODAY);
    expect(txns.filter((txn) => txn.type === "expense")).toHaveLength(1);
    const links = await db.listInstallmentPayments(userId);
    expect(links).toHaveLength(1);
    expect(links[0]!.amount).toBe(150_000);

    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.installment).toBe(150_000);
    expect(after.available).toBe(850_000);
  });

  it("the preview of a linked expense counts it once, like the move does", async () => {
    const phone = await cost({ expected: 150_000 });
    const paid = await expense({ amount: 150_000, date: TODAY });
    const preview = await previewFixedItemMove(
      db,
      userId,
      phone,
      moveInput({ payment: { mode: "link", transactionId: paid } }),
      TODAY,
    );
    // The expense was already recorded, so it is not counted twice: the money is the same before
    // and after the move.
    expect(preview.safeToSpendBefore.available).toBe(850_000);
    expect(preview.safeToSpendAfter.available).toBe(850_000);
    // The due is settled by the expense, so the plan holds no reserve: the payment took its place.
    expect(preview.installmentTotalAfter).toBe(0);
    expect(preview.planReserve).toBe(0);
    // The expense is offered to link, and it fits.
    expect(preview.linkable.map((expense) => expense.id)).toContain(paid);
    expect(preview.linkable.find((expense) => expense.id === paid)!.fits).toBe(true);
  });

  it("the preview of a recorded payment counts it once, like the move does", async () => {
    const phone = await cost({ expected: 150_000 });
    const preview = await previewFixedItemMove(
      db,
      userId,
      phone,
      moveInput({ payment: { mode: "record", amount: 150_000, date: TODAY, spendingChannelId: cash } }),
      TODAY,
    );
    expect(preview.safeToSpendBefore.available).toBe(850_000);
    expect(preview.safeToSpendAfter.available).toBe(850_000);
    // The due is settled by the payment, so nothing is left of it.
    expect(preview.currentDue).toEqual({ dueDate: "2027-01-24", amount: 150_000, unpaid: 0 });
  });

  it("leaves the other fixed costs of the same category alone", async () => {
    const phone = await cost({ name: "Phone", expected: 100_000 });
    await cost({ name: "Fridge", expected: 50_000 });
    expect(await available()).toBe(850_000);

    await moveFixedItemToInstallments(db, userId, phone, moveInput({ monthlyAmount: 100_000 }), TODAY);

    // The fridge still reserves its own money, and the phone's plan reserves the phone's.
    const after = safeToSpend(await buildSnapshot(db, userId, TODAY));
    expect(after.fixed).toBe(50_000);
    expect(after.installment).toBe(100_000);
    expect(after.available).toBe(850_000);
    expect((await listFixedItems(db, userId)).map((item) => item.name)).toEqual(["Fridge"]);
  });

  it("explains the spending of the category that the cost used to cover", async () => {
    const phone = await cost({ name: "Phone", categoryId: groceriesId, expected: 150_000 });
    // 40,000 of ordinary spending in the same category.
    await expense({ amount: 40_000, categoryId: groceriesId, merchant: "market" });
    const preview = await previewFixedItemMove(db, userId, phone, moveInput(), TODAY);
    expect(preview.categorySpent).toBe(40_000);
    // The cost's reserve covered it: before the move the 40,000 costs nothing extra.
    expect(preview.safeToSpendBefore.available).toBe(850_000);
    // Once the cost is gone the spending shows on its own, and the plan reserves the due.
    expect(preview.safeToSpendAfter.available).toBe(810_000);
  });

  it("leaves the expense it links out of the shared category's spending", async () => {
    const phone = await cost({ name: "Phone", categoryId: groceriesId, expected: 150_000 });
    // 40,000 of ordinary spending in the same category, and the 60,000 the user already paid.
    await expense({ amount: 40_000, categoryId: groceriesId, merchant: "market" });
    const paid = await expense({ amount: 60_000, categoryId: groceriesId, merchant: "phone shop" });
    const preview = await previewFixedItemMove(
      db,
      userId,
      phone,
      moveInput({ payment: { mode: "link", transactionId: paid } }),
      TODAY,
    );
    // The linked expense is paid for by the plan: it is not the category's own spending.
    expect(preview.categorySpent).toBe(40_000);
  });

  it("a move that fails changes neither record", async () => {
    // The payment is bigger than the channel holds: the move is refused as a whole.
    const phone = await cost({ expected: 2_000_000 });
    await expect(
      moveFixedItemToInstallments(
        db,
        userId,
        phone,
        moveInput({ payment: { mode: "record", amount: 2_000_000, date: TODAY, spendingChannelId: cash } }),
        TODAY,
      ),
    ).rejects.toThrow();

    expect(await listFixedItems(db, userId)).toHaveLength(1);
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
    expect(await listFixedItemRetirements(db, userId)).toEqual([]);
  });

  it("a retried move does nothing the second time", async () => {
    const phone = await cost({ expected: 150_000 });
    const same = key();
    const input = moveInput({ requestId: same });

    const first = await moveFixedItemToInstallments(db, userId, phone, input, TODAY);
    const channelAfterFirst = await cashRemaining();
    const second = await moveFixedItemToInstallments(db, userId, phone, input, TODAY);

    expect(second).toMatchObject({ replayed: true, planId: first.planId });
    expect(await listInstallmentPlans(db, userId)).toHaveLength(1);
    expect(await listFixedItemRetirements(db, userId)).toHaveLength(1);
    // The channel was charged once, not twice.
    expect(await cashRemaining()).toBe(channelAfterFirst);
  });

  it("a competing move for the same cost is refused", async () => {
    const phone = await cost({ expected: 150_000 });
    await moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY);
    await expect(moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY)).rejects.toThrow();
    expect(await listInstallmentPlans(db, userId)).toHaveLength(1);
  });

  it("a request key used for another cost is refused", async () => {
    const phone = await cost({ name: "Phone", expected: 150_000 });
    const fridge = await cost({ name: "Fridge", expected: 50_000 });
    const same = key();
    await moveFixedItemToInstallments(db, userId, phone, moveInput({ requestId: same }), TODAY);
    await expect(
      moveFixedItemToInstallments(db, userId, fridge, moveInput({ requestId: same }), TODAY),
    ).rejects.toThrow();
    expect(await listInstallmentPlans(db, userId)).toHaveLength(1);
  });

  it("a cost that changed under the form is refused", async () => {
    const phone = await cost({ expected: 150_000 });
    const preview = await previewFixedItemMove(db, userId, phone, moveInput(), TODAY);
    expect(preview.expectedAmount).toBe(150_000);
    // The user changed the cost in another tab.
    await upsertFixedItem(db, userId, { id: phone, name: "Phone", categoryId: shoppingId, expectedAmount: 200_000 });
    await expect(
      moveFixedItemToInstallments(db, userId, phone, moveInput({ expected: { expectedAmount: 150_000 } }), TODAY),
    ).rejects.toThrow();
    expect(await listFixedItems(db, userId)).toHaveLength(1);
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
  });

  it("a first due date before this cycle is refused", async () => {
    const phone = await cost({ expected: 150_000 });
    await expect(
      moveFixedItemToInstallments(db, userId, phone, moveInput({ nextDueDate: "2026-12-01" }), TODAY),
    ).rejects.toThrow();
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
  });

  it("refuses a link to an expense that is not from this cycle", async () => {
    const phone = await cost({ expected: 150_000 });
    const future = await expense({ amount: 150_000, date: "2027-01-20" });
    await expect(
      moveFixedItemToInstallments(db, userId, phone, moveInput({ payment: { mode: "link", transactionId: future } }), TODAY),
    ).rejects.toThrow();
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
  });

  it("the cycles that closed before the move keep the reserve they had", async () => {
    // An expense in the cycle before this one, so the snapshot has a completed cycle.
    await expense({ amount: 30_000, date: "2026-12-01", merchant: "market" });
    const phone = await cost({ expected: 150_000 });
    await moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY);

    const snapshot = await buildSnapshot(db, userId, TODAY);
    const past = snapshot.past[0]!;
    // The completed cycle still reports the cost's reserve.
    expect(fixedTotal(snapshot, past.txns, past.cycle)).toBe(150_000);
    // The current cycle does not.
    expect(fixedTotal(snapshot, snapshot.current.txns, snapshot.current.cycle)).toBe(0);
  });

  it("the retirement record outlives the plan it came from", async () => {
    const phone = await cost({ expected: 150_000 });
    const moved = await moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY);
    // A plan with no payments may be deleted: the cost's history stays.
    expect(await deleteInstallmentPlan(db, userId, moved.planId)).toBe(true);
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
    expect(await listFixedItemRetirements(db, userId)).toHaveLength(1);
  });

  it("the move is one-way: cancelling the plan does not bring the cost back", async () => {
    const phone = await cost({ expected: 150_000 });
    const moved = await moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY);

    await cancelInstallmentPlan(db, userId, moved.planId, {}, TODAY);

    // The cost stays gone, and its record stays: the plan's cancellation changes nothing of it.
    expect(await listFixedItems(db, userId)).toEqual([]);
    expect(await listFixedItemRetirements(db, userId)).toHaveLength(1);
  });

  it("refuses the move while the record's table is missing, and the ordinary reads still work", async () => {
    const phone = await cost({ expected: 150_000 });
    const column = vi.spyOn(db, "columnExists").mockResolvedValue(false);
    await expect(moveFixedItemToInstallments(db, userId, phone, moveInput(), TODAY)).rejects.toThrow();
    column.mockRestore();

    expect(await listFixedItems(db, userId)).toHaveLength(1);
    expect(await listInstallmentPlans(db, userId)).toEqual([]);
    expect(await listFixedItemRetirements(db, userId)).toEqual([]);
  });
});

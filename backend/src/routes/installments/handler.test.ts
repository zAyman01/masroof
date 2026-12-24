import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, updateUser } from "@/db/repo";
import { channelOverview } from "@/services/channel-ledger";
import { buildSnapshot } from "@/services/ledger";
import {
  handleCancelPlan,
  handleDeletePlan,
  handleGetDaftar,
  handleGameya,
  handleGetLinkable,
  handleLinkExpense,
  handlePayInstallment,
  handlePostPlan,
  handlePreviewCancellation,
  handlePreviewPayment,
  handlePreviewRestore,
  handlePreviewSettlement,
  handleRestorePlan,
  handleSettlePlan,
  handleUndoPayment,
  handleUndoSettlement,
  handleUnlinkPayment,
  handleUnlinkSettlement,
  handleUpdatePlan,
  type InstallmentsDeps,
} from "./handler";

const TODAY = "2027-01-10";
let db: Db;
let userId: number | null;
let cash: number;
let categoryId: number;
const deps = (): InstallmentsDeps => ({ getDb: () => db, today: () => TODAY });

function post(body: unknown): Request {
  return new Request("http://localhost/api/installments", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(body: unknown): Request {
  return new Request("http://localhost/api/installments/1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const planBody = () => ({ name: "Phone", categoryId, monthlyAmount: "1,500", nextDueDate: "2027-01-24", paymentsRemaining: 3 });

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = null;
  const owner = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  cash = (await db.createSpendingChannel(owner, "Cash", "cash")).id;
  await updateUser(db, owner, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  categoryId = (await getCategories(db, owner)).find((category) => category.key === "shopping")!.id;
  await buildSnapshot(db, owner, TODAY);
  userId = owner;
});

describe("/api/installments", () => {
  it("credits only net cash and applies the withheld contribution exactly once", async () => {
    const create = {
      name: "Savings circle", frequency: "monthly", regularAmount: 2000, remainingCount: 2,
      nextDueDate: "2027-01-09", expectedGross: 20000, turnDate: "2027-01-10", requestId: "circle",
    };
    const created = await handleGameya(post(create), userId, deps());
    expect(created.status).toBe(201);
    const { plan } = await created.json();
    const id = String(plan.id);
    const payout = {
      date: TODAY, amount: 18000, spendingChannelId: cash, requestId: "cash",
      withheldAmount: 2000, withheldRowId: plan.rows[0].id,
    };
    const before = await buildSnapshot(db, userId!, TODAY);
    const response = await handleGameya(post(payout), userId, deps(), id);
    expect(response.status).toBe(200);
    expect((await response.json()).plan).toMatchObject({
      completed: false, remainingCount: 1, paidAmount: 200000,
      gameya: { received: true, grossReceived: 2000000 },
    });
    expect((await handleGameya(post(payout), userId, deps(), id)).status).toBe(200);
    expect((await handleGameya(post({ ...payout, requestId: "duplicate" }), userId, deps(), id)).status).toBe(400);
    expect(await db.listGameyaPayouts(userId!)).toHaveLength(1);
    const after = await buildSnapshot(db, userId!, TODAY);
    expect(after.installments?.payments).toHaveLength(1);
    expect(after.current.txns).toEqual(before.current.txns);
    expect((await channelOverview(db, userId!, TODAY, TODAY)).channels).toContainEqual(expect.objectContaining({ gameyaIn: 1800000 }));
    expect((await handlePayInstallment(post({ rowId: plan.rows[0].id, amount: 1, date: TODAY, batchId: "twice" }), id, userId, deps())).status).toBe(400);
  });

  it("carries overdue contributions, supports multiple receipts and accepts a shortfall explicitly", async () => {
    const created = await handleGameya(post({
      name: "Friends", frequency: "weekly", regularAmount: 100, remainingCount: 2,
      nextDueDate: "2026-12-23", requestId: "friends", expectedGross: 500,
    }), userId, deps());
    const { plan } = await created.json();
    expect(plan.rows.map((row: { dueDate: string }) => row.dueDate)).toEqual(["2026-12-23", "2026-12-30"]);
    const daftar = async () => (await handleGetDaftar(new Request("http://localhost/?today=" + TODAY), userId, deps())).json();
    expect((await daftar()).reservedThisCycle).toBe(20000);
    const id = String(plan.id);
    const payment = await handlePayInstallment(post({
      rowId: plan.rows[0].id, amount: 100, date: TODAY, spendingChannelId: cash, batchId: "contribution",
    }), id, userId, deps());
    expect(payment.status).toBe(200);
    expect(await daftar()).toMatchObject({ reservedThisCycle: 10000, paidThisCycle: 10000 });
    for (const requestId of ["one", "two"]) {
      expect((await handleGameya(post({ date: TODAY, amount: 200, requestId }), userId, deps(), id)).status).toBe(200);
    }
    const completion = new Request("http://localhost/payout-completion", { method: "POST", body: JSON.stringify({ action: "accept" }) });
    const result = await handleGameya(completion, userId, deps(), id);
    expect((await result.json()).plan).toMatchObject({
      completed: false, remainingCount: 1, gameya: { completedGross: 40000, received: true },
    });
  });

  it("keeps a fully paid circle active until an unknown payout is confirmed or corrected", async () => {
    const created = await handleGameya(post({
      name: "Family", frequency: "monthly", regularAmount: 100, remainingCount: 1,
      nextDueDate: TODAY, requestId: "family",
    }), userId, deps());
    const { plan } = await created.json();
    const id = String(plan.id);
    const complete = (body: unknown) => handleGameya(
      new Request("http://localhost/payout-completion", { method: "POST", body: JSON.stringify(body) }), userId, deps(), id,
    );
    expect((await complete({ action: "complete" })).status).toBe(400);
    const payout = { date: TODAY, amount: 400, withheldRowId: plan.rows[0].id, withheldAmount: 100, requestId: "net" };
    const pending = await handleGameya(post(payout), userId, deps(), id);
    expect((await pending.json()).plan).toMatchObject({ remainingCount: 0, completed: false });
    expect((await (await complete({ action: "complete" })).json()).plan.completed).toBe(true);
    expect((await complete({ action: "correct", expectedGross: 450 })).status).toBe(400);
    const corrected = await complete({ action: "correct", expectedGross: 600 });
    expect((await corrected.json()).plan.completed).toBe(false);
    expect((await handleGameya(post({ ...payout, amount: 1, requestId: "twice" }), userId, deps(), id)).status).toBe(400);
    const last = await handleGameya(post({ date: TODAY, amount: 100, requestId: "rest" }), userId, deps(), id);
    expect((await last.json()).plan.completed).toBe(true);
  });

  it("answers 409 without a profile", async () => {
    expect((await handleGetDaftar(new Request("http://localhost/api/installments"), null, deps())).status).toBe(409);
    expect((await handlePostPlan(post(planBody()), null, deps())).status).toBe(409);
  });

  it("rejects a malformed today override", async () => {
    const res = await handleGetDaftar(new Request("http://localhost/api/installments?today=2027-02-30"), userId, deps());
    expect(res.status).toBe(400);
  });

  it.each([
    ["missing name", { name: undefined }],
    ["empty name", { name: "  " }],
    ["zero amount", { monthlyAmount: 0 }],
    ["bad amount", { monthlyAmount: "abc" }],
    ["bad date", { nextDueDate: "2027-02-30" }],
    ["zero payments", { paymentsRemaining: 0 }],
    ["too many payments", { paymentsRemaining: 601 }],
    ["unknown category", { categoryId: 999 }],
    ["unknown field", { extra: 1 }],
  ])("rejects %s with 400", async (_label, over) => {
    const res = await handlePostPlan(post({ ...planBody(), ...over }), userId, deps());
    expect(res.status).toBe(400);
  });

  it.each([
    ["Phone", "1,500"],
    ["تليفون", "١٥٠٠"],
  ])("creates, lists, previews, pays, replays and undoes a payment for %s", async (name, monthlyAmount) => {
    const created = await handlePostPlan(post({ ...planBody(), name, monthlyAmount }), userId, deps());
    expect(created.status).toBe(201);
    const { plan } = await created.json();
    expect(plan.rows).toHaveLength(3);

    const daftar = await (await handleGetDaftar(new Request("http://localhost/api/installments"), userId, deps())).json();
    expect(daftar.plans).toHaveLength(1);
    expect(daftar.nextDue).toMatchObject({ planId: plan.id, planName: name, dueDate: "2027-01-24", amount: 150_000 });

    const preview = await handlePreviewPayment(post({ date: TODAY }), String(plan.id), userId, deps());
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ rowId: plan.rows[0].id, amount: 150_000, remainingAmountAfter: 300_000 });

    const paymentBody = { amount: monthlyAmount, date: TODAY, batchId: "route-payment", spendingChannelId: cash, categoryId };
    const paid = await handlePayInstallment(post(paymentBody), String(plan.id), userId, deps());
    expect(paid.status).toBe(200);
    const { payment } = await paid.json();

    const replay = await handlePayInstallment(post(paymentBody), String(plan.id), userId, deps());
    expect((await replay.json()).payment).toMatchObject({ paymentId: payment.paymentId, replayed: true });

    const undone = await handleUndoPayment(String(payment.paymentId), userId, deps());
    expect(undone.status).toBe(200);
    expect((await handleUndoPayment(String(payment.paymentId), userId, deps())).status).toBe(404);
  });

  it("answers 404 for a plan that is not the user's", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const other = await createUser(db, { name: "Ali", language: "en", salary: 100_000, payDay: 1 });
    expect((await handlePreviewPayment(post({ date: TODAY }), String(plan.id), other, deps())).status).toBe(404);
    expect((await handlePayInstallment(post({ amount: "1500", date: TODAY, batchId: "x" }), String(plan.id), other, deps())).status).toBe(404);
    expect((await handleUpdatePlan(patch({ name: "Taken" }), String(plan.id), other, deps())).status).toBe(404);
  });

  it("saves the reviewed schedule and changes the unpaid payments later", async () => {
    const created = await handlePostPlan(
      post({
        ...planBody(),
        schedule: [
          { dueDate: "2027-01-24", plannedAmount: "1,500" },
          { dueDate: "2027-02-24", plannedAmount: "1,000" },
          { dueDate: "2027-03-24", plannedAmount: "500" },
        ],
      }),
      userId,
      deps(),
    );
    expect(created.status).toBe(201);
    const { plan } = await created.json();
    expect(plan.rows.map((row: { plannedAmount: number }) => row.plannedAmount)).toEqual([150_000, 100_000, 50_000]);

    const updated = await handleUpdatePlan(
      patch({
        schedule: [
          { id: plan.rows[0].id, dueDate: "2027-01-24", plannedAmount: "1,500" },
          { id: plan.rows[1].id, dueDate: "2027-02-28", plannedAmount: "1,200" },
        ],
      }),
      String(plan.id),
      userId,
      deps(),
    );
    expect(updated.status).toBe(200);
    const { plan: saved } = await updated.json();
    expect(saved.rows.map((row: { dueDate: string }) => row.dueDate)).toEqual(["2027-01-24", "2027-02-28"]);
    expect(saved.remainingAmount).toBe(270_000);
    expect(saved.lastDueDate).toBe("2027-02-28");
  });

  it.each([
    ["a zero amount", { schedule: [{ dueDate: "2027-01-24", plannedAmount: "0" }] }],
    ["a bad date", { schedule: [{ dueDate: "2027-02-30", plannedAmount: "10" }] }],
    ["an empty schedule", { schedule: [] }],
    ["an unknown field", { extra: 1 }],
  ])("rejects %s in an edit with 400", async (_label, body) => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const res = await handleUpdatePlan(patch(body), String(plan.id), userId, deps());
    expect(res.status).toBe(400);
    const daftar = await (await handleGetDaftar(new Request("http://localhost/api/installments"), userId, deps())).json();
    expect(daftar.plans[0].rows).toHaveLength(3);
  });

  it("answers 409 when the plan changed under the editor", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const res = await handleUpdatePlan(
      patch({ paidRowIds: [plan.rows[0].id], schedule: [{ id: plan.rows[1].id, dueDate: "2027-02-24", plannedAmount: "10" }] }),
      String(plan.id),
      userId,
      deps(),
    );
    expect(res.status).toBe(409);
    const daftar = await (await handleGetDaftar(new Request("http://localhost/api/installments"), userId, deps())).json();
    expect(daftar.plans[0].rows).toHaveLength(3);
  });

  it("rejects a payment from a channel without enough money with a typed 409", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const empty = (await db.createSpendingChannel(userId!, "Empty", "empty")).id;
    const res = await handlePayInstallment(
      post({ amount: "1,500", date: TODAY, batchId: "no-funds", spendingChannelId: empty }),
      String(plan.id),
      userId,
      deps(),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "insufficient_channel_funds" });
  });

  it.each([
    ["overpayment", "2,000", TODAY],
    ["future payment", "1,500", "2027-01-11"],
  ])("rejects %s on preview and confirmation", async (_, amount, date) => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    expect((await handlePreviewPayment(post({ amount, date }), String(plan.id), userId, deps())).status).toBe(400);
    expect((await handlePayInstallment(post({ amount, date, batchId: "invalid" }), String(plan.id), userId, deps())).status).toBe(400);
    expect(await db.listInstallmentPayments(userId!)).toEqual([]);
  });

  it("takes a partial payment on preview and confirmation", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const preview = await handlePreviewPayment(post({ amount: "1,000", date: TODAY }), String(plan.id), userId, deps());
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      rowId: plan.rows[0].id,
      amount: 100_000,
      unpaidBefore: 150_000,
      unpaidAfter: 50_000,
      rowStatusAfter: "partially_paid",
      remainingAmountAfter: 350_000,
    });

    const paid = await handlePayInstallment(
      post({ amount: "1,000", date: TODAY, batchId: "partly", spendingChannelId: cash, categoryId }),
      String(plan.id),
      userId,
      deps(),
    );
    expect(paid.status).toBe(200);
    expect((await paid.json()).payment).toMatchObject({ amount: 100_000, replayed: false });

    const daftar = await (await handleGetDaftar(new Request(`http://localhost/api/installments?today=${TODAY}`), userId, deps())).json();
    expect(daftar.plans[0].rows[0]).toMatchObject({ status: "partially_paid", paidAmount: 100_000 });
    expect(daftar.plans[0].remainingAmount).toBe(350_000);
    expect(daftar.reservedThisCycle).toBe(50_000);
  });
});

describe("/api/installments/:id/linkable and /link", () => {
  /** An ordinary expense the user recorded before the link. */
  async function expense(amount: string, batchId: string, date = TODAY): Promise<number> {
    const [id] = await db.insertTxns(userId!, batchId, [
      {
        date,
        amount: Number(amount.replace(",", "")) * 100,
        type: "expense",
        categoryId,
        spendingChannelId: cash,
        merchantNorm: "phone shop",
        note: "",
        source: "form",
      },
    ]);
    return id;
  }

  it("answers 409 without a profile and 400 for a broken id", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);
    expect((await handleGetLinkable(new Request(`http://localhost/api/installments/${rawId}/linkable`), rawId, null, deps())).status).toBe(409);
    expect((await handleGetLinkable(new Request("http://localhost/api/installments/abc/linkable"), "abc", userId, deps())).status).toBe(404);
    expect((await handleGetLinkable(new Request(`http://localhost/api/installments/${rawId}/linkable?rowId=abc`), rawId, userId, deps())).status).toBe(400);
  });

  it("lists the user's unlinked expenses and links one to the row", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);
    const ordinary = await expense("900", "linkable-expense");

    const listed = await handleGetLinkable(new Request(`http://localhost/api/installments/${rawId}/linkable`), rawId, userId, deps());
    expect(listed.status).toBe(200);
    const view = await listed.json();
    expect(view.unpaid).toBe(150_000);
    expect(view.expenses.map((expense: { id: number }) => expense.id)).toEqual([ordinary]);
    expect(view.expenses[0]).toMatchObject({ amount: 90_000, channelName: "Cash", fits: true });

    const linked = await handleLinkExpense(post({ rowId: plan.rows[0].id, transactionId: ordinary }), rawId, userId, deps());
    expect(linked.status).toBe(200);
    const { payment } = await linked.json();
    expect(payment).toMatchObject({ rowId: plan.rows[0].id, amount: 90_000, replayed: false });

    // The linked expense leaves the list.
    const after = await (await handleGetLinkable(new Request(`http://localhost/api/installments/${rawId}/linkable`), rawId, userId, deps())).json();
    expect(after.expenses).toEqual([]);
  });

  it("refuses a second link, an over-allocation and another profile's plan", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const other = await createUser(db, { name: "Ali", language: "en", salary: 100_000, payDay: 1 });
    const ordinary = await expense("900", "double-link");
    const big = await expense("2,000", "too-big");

    expect((await handleLinkExpense(post({ rowId: plan.rows[0].id, transactionId: ordinary }), String(plan.id), userId, deps())).status).toBe(200);
    // The same link again is the same link.
    expect((await handleLinkExpense(post({ rowId: plan.rows[0].id, transactionId: ordinary }), String(plan.id), userId, deps())).status).toBe(200);
    // Another row of the same plan refuses it.
    const second = await (await handlePostPlan(post({ ...planBody(), name: "Fridge" }), userId, deps())).json();
    expect((await handleLinkExpense(post({ rowId: second.plan.rows[0].id, transactionId: ordinary }), String(second.plan.id), userId, deps())).status).toBe(409);
    // An expense bigger than the row's remainder is refused.
    expect((await handleLinkExpense(post({ rowId: plan.rows[0].id, transactionId: big }), String(plan.id), userId, deps())).status).toBe(400);
    // Another profile's plan is not found.
    expect((await handleLinkExpense(post({ rowId: plan.rows[0].id, transactionId: ordinary }), String(plan.id), other, deps())).status).toBe(404);
  });

  it("unlinks a payment and keeps the expense", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const ordinary = await expense("1,500", "unlink-me");
    const { payment } = await (
      await handleLinkExpense(post({ rowId: plan.rows[0].id, transactionId: ordinary }), String(plan.id), userId, deps())
    ).json();

    const unlinked = await handleUnlinkPayment(String(payment.paymentId), userId, deps());
    expect(unlinked.status).toBe(200);
    expect((await handleUnlinkPayment(String(payment.paymentId), userId, deps())).status).toBe(404);
    // The expense is still there, as ordinary spending.
    const expenseRow = (await db.listTxns(userId!, "0000-01-01", "9999-12-31")).find((txn) => txn.id === ordinary)!;
    expect(expenseRow.amount).toBe(150_000);
    const daftar = await (await handleGetDaftar(new Request("http://localhost/api/installments"), userId, deps())).json();
    expect(daftar.plans[0].rows[0]).toMatchObject({ status: "unpaid", paidAmount: 0 });
  });

  it("reads the next page with the cursor", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);
    await expense("900", "cursor-expense");

    const first = await (await handleGetLinkable(new Request(`http://localhost/api/installments/${rawId}/linkable`), rawId, userId, deps())).json();
    expect(first.expenses).toHaveLength(1);
    expect(first.nextCursor).toBeNull();

    // A cursor older than everything leaves nothing: the page starts where the cursor ends.
    const after = await (
      await handleGetLinkable(new Request(`http://localhost/api/installments/${rawId}/linkable?cursor=2020-01-01%7C1`), rawId, userId, deps())
    ).json();
    expect(after.expenses).toEqual([]);
    expect(after.nextCursor).toBeNull();
  });
});

describe("paying off, cancelling and restoring a plan", () => {
  it("previews a payoff, records it once, replays it and undoes it", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);

    const preview = await handlePreviewSettlement(post({ date: TODAY }), rawId, userId, deps());
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ amount: 450_000 });

    const body = { amount: "4,500", date: TODAY, batchId: "route-payoff", spendingChannelId: cash, categoryId };
    const settled = await handleSettlePlan(post(body), rawId, userId, deps());
    expect(settled.status).toBe(200);
    const { settlement } = await settled.json();
    expect(settlement).toMatchObject({ amount: 450_000, replayed: false });

    // The same batch returns the first payoff.
    const replay = await handleSettlePlan(post(body), rawId, userId, deps());
    expect((await replay.json()).settlement).toMatchObject({ settlementId: settlement.settlementId, replayed: true });

    // An amount that is not the exact sum is refused.
    const wrong = await handleSettlePlan(post({ ...body, amount: "4,000", batchId: "route-payoff-2" }), rawId, userId, deps());
    expect(wrong.status).toBe(400);

    const undone = await handleUndoSettlement(String(settlement.settlementId), userId, deps());
    expect(undone.status).toBe(200);
    expect((await handleUndoSettlement(String(settlement.settlementId), userId, deps())).status).toBe(404);

    const daftar = await (await handleGetDaftar(new Request("http://localhost/api/installments"), userId, deps())).json();
    expect(daftar.plans[0].completed).toBe(false);
    expect(daftar.plans[0].remainingAmount).toBe(450_000);
  });

  it("unlinks a payoff and keeps the expense", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);
    const { settlement } = await (
      await handleSettlePlan(post({ amount: "4,500", date: TODAY, batchId: "route-payoff-3" }), rawId, userId, deps())
    ).json();

    const unlinked = await handleUnlinkSettlement(String(settlement.settlementId), userId, deps());
    expect(unlinked.status).toBe(200);
    expect((await handleUnlinkSettlement(String(settlement.settlementId), userId, deps())).status).toBe(404);
    const daftar = await (await handleGetDaftar(new Request("http://localhost/api/installments"), userId, deps())).json();
    expect(daftar.plans[0].remainingAmount).toBe(450_000);
  });

  it("cancels a plan with a reason and restores it again", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);

    const preview = await handlePreviewCancellation(post({}), rawId, userId, deps());
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ unpaidAmount: 450_000, reserveBefore: 150_000, reserveAfter: 0 });

    const cancelled = await handleCancelPlan(post({ reason: "bought it cash" }), rawId, userId, deps());
    expect(cancelled.status).toBe(200);
    expect((await cancelled.json()).plan).toMatchObject({
      cancelled: true,
      cancelledAt: TODAY,
      cancellationReason: "bought it cash",
      cancelledUnpaidAmount: 450_000,
    });

    // A cancelled plan takes no new payment and no new link.
    const paid = await handlePayInstallment(post({ amount: "1,500", date: TODAY, batchId: "route-late" }), rawId, userId, deps());
    expect(paid.status).toBe(400);

    const restorePreview = await handlePreviewRestore(post({}), rawId, userId, deps());
    expect(restorePreview.status).toBe(200);
    expect(await restorePreview.json()).toMatchObject({ unpaidAmount: 450_000, reserveBefore: 0, reserveAfter: 150_000 });

    const restored = await handleRestorePlan(rawId, userId, deps());
    expect(restored.status).toBe(200);
    expect((await restored.json()).plan).toMatchObject({ cancelled: false, remainingAmount: 450_000 });
  });

  it("deletes a plan only when it has no linked payment", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const rawId = String(plan.id);
    await handlePayInstallment(post({ amount: "1,500", date: TODAY, batchId: "route-keep" }), rawId, userId, deps());
    expect((await handleDeletePlan(rawId, userId, deps())).status).toBe(400);

    const { plan: free } = await (
      await handlePostPlan(post({ ...planBody(), name: "Fridge" }), userId, deps())
    ).json();
    expect((await handleDeletePlan(String(free.id), userId, deps())).status).toBe(200);
    expect((await handleDeletePlan(String(free.id), userId, deps())).status).toBe(404);
  });

  it("answers 404 for another profile's plan", async () => {
    const { plan } = await (await handlePostPlan(post(planBody()), userId, deps())).json();
    const other = await createUser(db, { name: "Ali", language: "en", salary: 100_000, payDay: 1 });
    const rawId = String(plan.id);
    expect((await handlePreviewSettlement(post({ date: TODAY }), rawId, other, deps())).status).toBe(404);
    expect((await handlePreviewCancellation(post({}), rawId, other, deps())).status).toBe(404);
    expect((await handleCancelPlan(post({}), rawId, other, deps())).status).toBe(404);
    expect((await handlePreviewRestore(post({}), rawId, other, deps())).status).toBe(404);
    expect((await handleRestorePlan(rawId, other, deps())).status).toBe(404);
    expect((await handleDeletePlan(rawId, other, deps())).status).toBe(404);
  });
});

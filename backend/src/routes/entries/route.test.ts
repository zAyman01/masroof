import { beforeEach, describe, expect, it } from "vitest";
import { cycleFor } from "@masroof/domain/cycle";
import { installmentImpact } from "@masroof/domain/installments";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import {
  createUser,
  ensureSalary,
  getMerchantMemory,
  getUser,
  insertEvidence,
  listEvidenceForTxns,
  listInstallmentPayments,
  listInstallmentSettlementAllocations,
  listInstallmentSettlements,
  listScheduledInstallments,
  listTxns,
  updateUser,
} from "@/db/repo";
import { buildSnapshot } from "@/services/ledger";
import { channelOverview } from "@/services/channel-ledger";
import { createPersonalDebt, listDebts, payPersonalDebt } from "@/services/debts";
import { createInstallmentPlan, listDaftar, payInstallment, settleInstallmentPlan } from "@/services/installments";
import { toInstallmentsState } from "@/services/installment-state";
import { handleDeleteEntry, handlePatchEntry, type EntryDeps } from "./[id]/handler";
import { handleEntries, type EntriesDeps } from "./handler";

let db: Db;
let userId: number;
let cat: Record<string, number>;

const deps = (): EntriesDeps => ({ getDb: () => db, now: () => new Date(Date.UTC(2026, 2, 10, 12)) });

function entry(over: Record<string, unknown> = {}) {
  return {
    draftId: "d0",
    amount: 25000,
    type: "expense",
    categoryKey: "groceries",
    merchantNorm: "carrefour",
    note: "weekly",
    date: "2026-03-10",
    confidence: 0.9,
    flags: [],
    ...over,
  };
}

function post(body: unknown): Request {
  return new Request("http://localhost/api/entries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(body: unknown): Request {
  return new Request("http://localhost/api/entries/1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const rows = () => listTxns(db, userId, "2026-01-01", "2026-12-31");

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  cat = Object.fromEntries((await getCategories(db)).map((c) => [c.key, c.id]));
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
});

describe("POST /api/entries", async () => {
  it.each(["text", "form", "voice"])("offers a correction instead of duplicating salary via %s", async source => {
    await ensureSalary(db, userId, cycleFor("2026-03-10", 25));
    const income = entry({ type: "income", categoryKey: "salary" });
    const save = (categoryKey: string) => handleEntries(post({
      batchId: "extra", source, entries: [{ ...income, categoryKey }],
    }), userId, deps());
    const duplicate = await save("salary");
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: "salary_already_recorded", amount: 1_000_000 });
    expect(await rows()).toHaveLength(1);
    expect((await save("other_income")).status).toBe(200);
    expect(await rows()).toHaveLength(2);
  });
  it("saves a batch and returns ids", async () => {
    const res = await handleEntries(post({ batchId: "b1", entries: [entry(), entry({ amount: 5000 })] }), userId, deps());
    expect(res.status).toBe(200);
    const { ids } = await res.json();
    expect(ids).toHaveLength(2);
    expect((await rows()).map((t) => [t.id, t.amount, t.source])).toEqual([
      [ids[0], 25000, "form"],
      [ids[1], 5000, "form"],
    ]);
  });

  it("same batchId twice gives the same ids and one set of rows (double-tapped Confirm)", async () => {
    const body = { batchId: "dbl", entries: [entry(), entry({ amount: 777 })] };
    const a = await (await handleEntries(post(body), userId, deps())).json();
    const b = await (await handleEntries(post(body), userId, deps())).json();
    expect(b.ids).toEqual(a.ids);
    expect((await rows())).toHaveLength(2);
  });

  it("attaches each receipt photo to every record in the batch, once", async () => {
    const [a, b] = await insertEvidence(db, userId, [
      { storagePath: `${userId}/a.jpg`, mimeType: "image/jpeg", sizeBytes: 10 },
      { storagePath: `${userId}/b.jpg`, mimeType: "image/jpeg", sizeBytes: 10 },
    ]);
    const body = { batchId: "ev", entries: [entry(), entry({ amount: 5000 })], evidenceIds: [a.id, b.id] };
    const first = await (await handleEntries(post(body), userId, deps())).json();
    expect(first.ids).toHaveLength(2);
    expect((await listEvidenceForTxns(db, userId, first.ids))).toHaveLength(4);

    const replay = await (await handleEntries(post(body), userId, deps())).json();
    expect(replay.ids).toEqual(first.ids);
    expect((await listEvidenceForTxns(db, userId, first.ids))).toHaveLength(4);
  });

  it("rejects an unknown or another user's evidence id", async () => {
    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    const [other] = await insertEvidence(db, omar, [{ storagePath: "x/a.jpg", mimeType: "image/jpeg", sizeBytes: 10 }]);
    for (const evidenceIds of [[other.id], [9999]]) {
      const res = await handleEntries(post({ batchId: "ev2", entries: [entry()], evidenceIds }), userId, deps());
      expect(res.status).toBe(400);
    }
    expect((await rows())).toHaveLength(0);
  });

  it("stores the request source", async () => {
    await handleEntries(post({ batchId: "v", source: "voice", entries: [entry()] }), userId, deps());
    expect((await rows())[0].source).toBe("voice");
  });

  it.each([0, -5, 12.5, "250"])("rejects amount %s with 400 and saves nothing", async (amount) => {
    const res = await handleEntries(post({ batchId: "b", entries: [entry(), entry({ amount })] }), userId, deps());
    expect(res.status).toBe(400);
    expect((await rows())).toHaveLength(0);
  });

  it.each([
    ["unknown category", { categoryKey: "nope" }],
    ["income category on expense", { categoryKey: "salary" }],
    ["expense category on income", { type: "income", categoryKey: "groceries" }],
    ["impossible date", { date: "2026-02-30" }],
    ["bad date format", { date: "10/03/2026" }],
    ["long note", { note: "x".repeat(201) }],
    ["long merchant", { merchantNorm: "x".repeat(61) }],
    ["bad type", { type: "transfer" }],
  ])("rejects %s with 400", async (_name, over) => {
    const res = await handleEntries(post({ batchId: "b", entries: [entry(over)] }), userId, deps());
    expect(res.status).toBe(400);
    expect((await rows())).toHaveLength(0);
  });

  it("accepts income with an income category", async () => {
    const res = await handleEntries(post({ batchId: "i", entries: [entry({ type: "income", categoryKey: "other_income" })] }), userId, deps());
    expect(res.status).toBe(200);
  });

  it.each([
    ["empty batchId", { batchId: "", entries: [entry()] }],
    ["long batchId", { batchId: "b".repeat(101), entries: [entry()] }],
    ["no entries", { batchId: "b", entries: [] }],
    ["21 entries", { batchId: "b", entries: Array.from({ length: 21 }, () => entry()) }],
    ["bad source", { batchId: "b", source: "salary", entries: [entry()] }],
    ["not an object", [1, 2]],
  ])("rejects %s with 400", async (_name, body) => {
    const res = await handleEntries(post(body), userId, deps());
    expect(res.status).toBe(400);
  });

  it("rejects invalid JSON with 400", async () => {
    const req = new Request("http://localhost/api/entries", { method: "POST", body: "{nope" });
    expect((await handleEntries(req, userId, deps())).status).toBe(400);
  });

  it("normalizes the merchant server-side", async () => {
    await handleEntries(post({ batchId: "n", entries: [entry({ merchantNorm: "  Carrefour   MAADI " })] }), userId, deps());
    expect((await rows())[0].merchantNorm).toBe("carrefour maadi");
  });

  it("a corrected category writes merchant memory", async () => {
    const res = await handleEntries(
      post({
        batchId: "m",
        entries: [entry({ categoryKey: "eating_out", merchantNorm: "uber" })],
        corrected: [{ merchantNorm: "Uber", categoryKey: "eating_out" }],
      }),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await getMerchantMemory(db, userId, "uber")).toBe(cat.eating_out);
  });

  it("ignores corrections with an empty merchant or unknown category", async () => {
    const res = await handleEntries(
      post({
        batchId: "m2",
        entries: [entry()],
        corrected: [
          { merchantNorm: "  ", categoryKey: "eating_out" },
          { merchantNorm: "talabat", categoryKey: "nope" },
        ],
      }),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await getMerchantMemory(db, userId, "talabat")).toBeNull();
    expect(await getMerchantMemory(db, userId, "")).toBeNull();
  });

  it("returns 409 when there is no profile", async () => {
    const res = await handleEntries(post({ batchId: "b", entries: [entry()] }), null, deps());
    expect(res.status).toBe(409);
  });
});

describe("DELETE / PATCH /api/entries/[id]", () => {
  async function saveOne(): Promise<number> {
    const { ids } = await (await handleEntries(post({ batchId: "u", entries: [entry()] }), userId, deps())).json();
    return ids[0];
  }

  it("DELETE soft-deletes and PATCH restore brings it back", async () => {
    const id = await saveOne();
    const del = await handleDeleteEntry(String(id), userId, deps());
    expect(del.status).toBe(200);
    expect((await rows())).toHaveLength(0);

    const res = await handlePatchEntry(patch({ restore: true }), String(id), userId, deps());
    expect(res.status).toBe(200);
    expect((await rows()).map((t) => t.id)).toEqual([id]);
  });

  it("DELETE twice is idempotent", async () => {
    const id = await saveOne();
    expect((await handleDeleteEntry(String(id), userId, deps())).status).toBe(200);
    expect((await handleDeleteEntry(String(id), userId, deps())).status).toBe(200);
  });

  it("replaying the batch after undo does not resurrect the row", async () => {
    const id = await saveOne();
    await handleDeleteEntry(String(id), userId, deps());
    await handleEntries(post({ batchId: "u", entries: [entry()] }), userId, deps());
    expect((await rows())).toHaveLength(0);
  });

  it("404 for an unknown id", async () => {
    expect((await handleDeleteEntry("9999", userId, deps())).status).toBe(404);
    expect((await handlePatchEntry(patch({ restore: true }), "9999", userId, deps())).status).toBe(404);
  });

  it("404 for a non-numeric id", async () => {
    expect((await handleDeleteEntry("abc", userId, deps())).status).toBe(404);
    expect((await handlePatchEntry(patch({ restore: true }), "1.5", userId, deps())).status).toBe(404);
  });

  it("404 for another user's transaction", async () => {
    const id = await saveOne();
    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    expect((await handleDeleteEntry(String(id), omar, deps())).status).toBe(404);
    expect((await handlePatchEntry(patch({ restore: true }), String(id), omar, deps())).status).toBe(404);
    expect((await rows())).toHaveLength(1);
  });

  it("PATCH rejects invalid patch bodies", async () => {
    const id = await saveOne();
    expect((await handlePatchEntry(patch({ restore: false }), String(id), userId, deps())).status).toBe(400);
    expect((await handlePatchEntry(patch({}), String(id), userId, deps())).status).toBe(400);
    expect((await handlePatchEntry(patch({ amount: -1 }), String(id), userId, deps())).status).toBe(400);
    expect((await handlePatchEntry(patch({ unknownField: 1 }), String(id), userId, deps())).status).toBe(400);
  });

  it("PATCH updates amount, category, date, and note on an owned entry", async () => {
    const id = await saveOne();
    const res = await handlePatchEntry(
      patch({ amount: 315, categoryKey: "eating_out", note: "Lunch with friends", date: "2026-11-28" }),
      String(id),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    const updated = (await rows()).find((t) => t.id === id);
    expect(updated).toMatchObject({ amount: 31_500, note: "Lunch with friends", date: "2026-11-28" });

    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    expect((await handlePatchEntry(patch({ amount: 100 }), String(id), omar, deps())).status).toBe(404);
  });

  it("409 when there is no profile", async () => {
    expect((await handleDeleteEntry("1", null, deps())).status).toBe(409);
  });
});

describe("installment payments in the Ledger", () => {
  const TODAY = "2027-01-10";
  let cash: number;

  beforeEach(async () => {
    cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
    await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
    // The salary lands on Cash, so the channel has money to spend.
    await buildSnapshot(db, userId, TODAY);
  });

  /** A one-payment plan, paid from the plan page. */
  async function paidPlan(today: string, date: string, batchId: string) {
    const created = await createInstallmentPlan(db, userId, today, {
      name: "Phone",
      categoryId: cat.shopping!,
      monthlyAmount: 150_000,
      nextDueDate: "2027-01-24",
      paymentsRemaining: 1,
    });
    const payment = await payInstallment(
      db,
      userId,
      created.id,
      { amount: 150_000, date, batchId, categoryId: cat.shopping!, spendingChannelId: cash },
      today,
    );
    return { plan: created, payment };
  }

  /** The user's whole schedule, as the budget reads it. */
  async function installmentsState() {
    return toInstallmentsState(await listScheduledInstallments(db, userId), await listInstallmentPayments(db, userId));
  }

  /** A one-payment plan, paid off in one expense that covers every row. */
  async function paidOffPlan(today: string, date: string, batchId: string) {
    const created = await createInstallmentPlan(db, userId, today, {
      name: "Phone",
      categoryId: cat.shopping!,
      monthlyAmount: 150_000,
      nextDueDate: "2027-01-24",
      paymentsRemaining: 1,
    });
    const settlement = await settleInstallmentPlan(
      db,
      userId,
      created.id,
      { amount: 150_000, date, batchId, categoryId: cat.shopping!, spendingChannelId: cash },
      today,
    );
    return { plan: created, settlement };
  }

  /** What the Cash channel still holds this cycle. */
  async function cashRemaining(): Promise<number> {
    const overview = await channelOverview(db, userId, TODAY, TODAY);
    return overview.channels.find((channel) => channel.channelId === cash)!.remaining;
  }

  it("reopens the row and the completed plan when the payment is deleted, and puts them back on restore", async () => {
    const { payment } = await paidPlan(TODAY, TODAY, "installment");
    const paid = await listDaftar(db, userId, TODAY);
    expect(paid.plans[0]).toMatchObject({ completed: true, remainingAmount: 0 });
    expect(paid.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
    expect(paid.reservedThisCycle).toBe(0);

    const del = await handleDeleteEntry(String(payment.transactionId), userId, deps());
    expect(del.status).toBe(200);
    const deleted = await listDaftar(db, userId, TODAY);
    expect(deleted.plans[0]).toMatchObject({ completed: false, remainingAmount: 150_000 });
    expect(deleted.plans[0]!.rows[0]).toMatchObject({ status: "unpaid", paidAmount: 0 });
    expect(deleted.reservedThisCycle).toBe(150_000);

    const restore = await handlePatchEntry(patch({ restore: true }), String(payment.transactionId), userId, deps());
    expect(restore.status).toBe(200);
    const restored = await listDaftar(db, userId, TODAY);
    expect(restored.plans[0]).toMatchObject({ completed: true, remainingAmount: 0 });
    expect(restored.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
    expect(restored.reservedThisCycle).toBe(0);
  });

  it("refuses an edit that would exceed the row it pays, and changes nothing", async () => {
    const { payment } = await paidPlan(TODAY, TODAY, "installment");
    const res = await handlePatchEntry(patch({ amount: 2000 }), String(payment.transactionId), userId, deps());
    expect(res.status).toBe(400);

    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find((txn) => txn.id === payment.transactionId);
    expect(expense?.amount).toBe(150_000);
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]).toMatchObject({ completed: true, remainingAmount: 0 });
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
  });

  it("follows an edit that lowers the payment and reopens the row", async () => {
    const { payment } = await paidPlan(TODAY, TODAY, "installment");
    const res = await handlePatchEntry(patch({ amount: 600 }), String(payment.transactionId), userId, deps());
    expect(res.status).toBe(200);

    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find((txn) => txn.id === payment.transactionId);
    expect(expense?.amount).toBe(60_000);
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]).toMatchObject({ completed: false, remainingAmount: 90_000 });
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "partially_paid", paidAmount: 60_000 });
    expect(daftar.reservedThisCycle).toBe(90_000);
  });

  it("moves the payment's cycle when its date is edited, and recomputes both cycles", async () => {
    const today = "2027-01-26";
    // The closed cycle has its own salary, so a payment dated inside it can be paid from it.
    await ensureSalary(db, userId, cycleFor("2026-12-25", 25), { user: await getUser(db, userId) });
    await buildSnapshot(db, userId, today);
    const { payment } = await paidPlan(today, "2027-01-26", "late");
    const closed = cycleFor("2026-12-25", 25);
    const current = cycleFor(today, 25);

    let state = await installmentsState();
    expect(installmentImpact(state, closed, today)).toMatchObject({ actual: 0, reserve: 150_000 });
    expect(installmentImpact(state, current, today)).toMatchObject({ actual: 150_000, reserve: 0 });

    // Back-dating the payment across payday recomputes both cycles.
    const res = await handlePatchEntry(patch({ date: "2027-01-23" }), String(payment.transactionId), userId, deps());
    expect(res.status).toBe(200);
    state = await installmentsState();
    expect(installmentImpact(state, closed, today)).toMatchObject({ actual: 150_000, reserve: 0 });
    expect(installmentImpact(state, current, today)).toMatchObject({ actual: 0, reserve: 0 });
  });

  it("refuses to restore a payment the row was paid again, and debits the channel once", async () => {
    const { plan, payment } = await paidPlan(TODAY, TODAY, "installment");
    // Undo the payment: the row opens again.
    expect((await handleDeleteEntry(String(payment.transactionId), userId, deps())).status).toBe(200);
    // The user pays the reopened row again.
    await payInstallment(
      db,
      userId,
      plan.id,
      { amount: 150_000, date: TODAY, batchId: "again", categoryId: cat.shopping!, spendingChannelId: cash },
      TODAY,
    );
    const channel = await cashRemaining();

    // Restoring the first payment would collect the row twice: it fails and changes nothing.
    const res = await handlePatchEntry(patch({ restore: true }), String(payment.transactionId), userId, deps());
    expect(res.status).toBe(400);
    expect(await cashRemaining()).toBe(channel);
    expect((await db.getTxnChannelState(userId, payment.transactionId))?.deletedAt).not.toBeNull();

    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
    expect(daftar.plans[0]!.remainingAmount).toBe(0);
    expect(await listInstallmentPayments(db, userId)).toHaveLength(2);
  });

  it("refuses to turn a linked installment payment into income", async () => {
    const { payment } = await paidPlan(TODAY, TODAY, "installment");
    const res = await handlePatchEntry(
      patch({ type: "income", categoryKey: "salary" }),
      String(payment.transactionId),
      userId,
      deps(),
    );
    expect(res.status).toBe(400);

    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find((txn) => txn.id === payment.transactionId);
    expect(expense).toMatchObject({ type: "expense", amount: 150_000, categoryId: cat.shopping });
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
  });

  it("rolls back an edit that would leave the channel negative, the allocation included", async () => {
    const { payment } = await paidPlan(TODAY, TODAY, "installment");
    const empty = (await db.createSpendingChannel(userId, "Empty", "empty")).id;
    const res = await handlePatchEntry(
      patch({ amount: 1000, spendingChannelId: empty }),
      String(payment.transactionId),
      userId,
      deps(),
    );
    expect(res.status).toBe(409);

    // Nothing moved: the expense keeps its amount and its channel, and so does the row's allocation.
    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find((txn) => txn.id === payment.transactionId);
    expect(expense).toMatchObject({ amount: 150_000, spendingChannelId: cash });
    expect((await listInstallmentPayments(db, userId)).map((link) => link.amount)).toEqual([150_000]);
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
  });

  it("keeps a payoff an expense and locks its amount", async () => {
    const { settlement } = await paidOffPlan(TODAY, TODAY, "payoff");
    const income = await handlePatchEntry(
      patch({ type: "income", categoryKey: "salary" }),
      String(settlement.transactionId),
      userId,
      deps(),
    );
    expect(income.status).toBe(400);

    // The amount is locked to the remainders the payoff covers: it does not move.
    const amount = await handlePatchEntry(patch({ amount: 1400 }), String(settlement.transactionId), userId, deps());
    expect(amount.status).toBe(400);

    const expense = (await listTxns(db, userId, "2026-12-25", "2027-01-24")).find(
      (txn) => txn.id === settlement.transactionId,
    );
    expect(expense).toMatchObject({ type: "expense", amount: 150_000, categoryId: cat.shopping });
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
  });

  it("moves a payoff with its date and keeps its allocations whole", async () => {
    const { settlement } = await paidOffPlan(TODAY, TODAY, "payoff-date");
    const res = await handlePatchEntry(patch({ date: "2027-01-20" }), String(settlement.transactionId), userId, deps());
    expect(res.status).toBe(200);

    const allocations = await listInstallmentSettlementAllocations(db, userId, settlement.settlementId);
    expect(allocations).toHaveLength(1);
    expect(allocations[0]!.date).toBe("2027-01-20");
    expect(allocations[0]!.amount).toBe(150_000);
  });

  it("brings a deleted payoff back with every allocation, and refuses one that was replaced", async () => {    const { plan, settlement } = await paidOffPlan(TODAY, TODAY, "payoff-restore");
    expect((await handleDeleteEntry(String(settlement.transactionId), userId, deps())).status).toBe(200);
    const deleted = await listDaftar(db, userId, TODAY);
    expect(deleted.plans[0]).toMatchObject({ completed: false, remainingAmount: 150_000 });

    // The row is open again: the user pays it off a second time.
    const second = await settleInstallmentPlan(
      db,
      userId,
      plan.id,
      { amount: 150_000, date: TODAY, categoryId: cat.shopping!, spendingChannelId: cash, batchId: "payoff-replaced" },
      TODAY,
    );

    // The first payoff no longer fits the row: it comes back with none of its allocations.
    const refused = await handlePatchEntry(patch({ restore: true }), String(settlement.transactionId), userId, deps());
    expect(refused.status).toBe(400);
    expect((await db.getTxnChannelState(userId, settlement.transactionId))?.deletedAt).not.toBeNull();

    // The replacement still owns the row.
    const daftar = await listDaftar(db, userId, TODAY);
    expect(daftar.plans[0]!.rows[0]).toMatchObject({ status: "settled", paidAmount: 150_000 });
    expect(daftar.plans[0]!.remainingAmount).toBe(0);
    expect(await listInstallmentSettlements(db, userId)).toHaveLength(2);
    expect(second.settlementId).not.toBe(settlement.settlementId);
  });
});

describe("debt repayments in the Ledger", () => {
  const TODAY = "2027-01-10";
  let cash: number;

  beforeEach(async () => {
    cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
    await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
    // The salary lands on Cash, so the channel has money to spend.
    await buildSnapshot(db, userId, TODAY);
  });

  /** The correction path runs with the server's today, so "the future" is the same everywhere. */
  const entryDeps = (today: string = TODAY): EntryDeps => ({ getDb: () => db, today: () => today });

  /** A debt of EGP 8,000 with one repayment of EGP 1,200. */
  async function paidDebt(today: string, batchId: string, over: { amount?: number; date?: string } = {}) {
    const debt = await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 800_000 });
    const repayment = await payPersonalDebt(
      db,
      userId,
      debt.id,
      {
        amount: over.amount ?? 120_000,
        date: over.date ?? today,
        categoryId: cat.shopping!,
        spendingChannelId: cash,
        batchId,
      },
      today,
    );
    return { debt, repayment };
  }

  /** The repayment's expense, as the Ledger holds it. */
  async function expenseOf(transactionId: number) {
    return (await listTxns(db, userId, "2026-11-01", "2027-02-28")).find((txn) => txn.id === transactionId);
  }

  it("follows the repayment when its amount is corrected", async () => {
    const { repayment } = await paidDebt(TODAY, "debt-amount");
    // The correction sheet sends the amount in EGP: 600 EGP is 60,000 piastres.
    const res = await handlePatchEntry(patch({ amount: 600 }), String(repayment.transactionId), userId, entryDeps());
    expect(res.status).toBe(200);

    expect((await expenseOf(repayment.transactionId))?.amount).toBe(60_000);
    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]).toMatchObject({ paidAmount: 60_000, remainingAmount: 740_000 });
  });

  it("rolls back an edit that would pay more than the debt was owed", async () => {
    const { repayment } = await paidDebt(TODAY, "debt-overpay");
    const res = await handlePatchEntry(patch({ amount: 9_000 }), String(repayment.transactionId), userId, entryDeps());
    expect(res.status).toBe(400);

    // Nothing moved: the expense keeps its amount and so does the debt.
    expect((await expenseOf(repayment.transactionId))?.amount).toBe(120_000);
    const view = await listDebts(db, userId, TODAY);
    expect(view.debts[0]).toMatchObject({ paidAmount: 120_000, remainingAmount: 680_000 });
  });

  it("moves the repayment's cycle when its date is edited, and recomputes both cycles", async () => {
    const today = "2027-01-26";
    // The closed cycle has its own salary, so a repayment dated inside it can be paid from it.
    await ensureSalary(db, userId, cycleFor("2026-12-25", 25), { user: await getUser(db, userId) });
    await buildSnapshot(db, userId, today);
    const { repayment } = await paidDebt(today, "debt-cycle", { date: "2027-01-26" });
    expect((await listDebts(db, userId, today)).paidThisCycle).toBe(120_000);

    // Back-dating the repayment across payday recomputes both cycles.
    const res = await handlePatchEntry(patch({ date: "2027-01-23" }), String(repayment.transactionId), userId, entryDeps(today));
    expect(res.status).toBe(200);

    const view = await listDebts(db, userId, today);
    expect(view.paidThisCycle).toBe(0);
    expect(view.debts[0]).toMatchObject({ paidAmount: 120_000, remainingAmount: 680_000 });
    expect(view.debts[0]!.repayments[0]!.date).toBe("2027-01-23");
  });

  it("refuses to move a debt repayment into the future, and changes nothing", async () => {
    const { repayment } = await paidDebt(TODAY, "debt-future");
    const res = await handlePatchEntry(patch({ date: "2027-02-01" }), String(repayment.transactionId), userId, entryDeps());
    expect(res.status).toBe(400);

    expect((await expenseOf(repayment.transactionId))?.date).toBe(TODAY);
    expect((await listDebts(db, userId, TODAY)).paidThisCycle).toBe(120_000);
  });

  it("still lets an ordinary expense and an installment payment be dated ahead", async () => {
    const [ordinary] = await db.insertTxns(userId, "ordinary-ahead", [
      {
        date: TODAY,
        amount: 10_000,
        type: "expense",
        categoryId: cat.groceries!,
        spendingChannelId: cash,
        merchantNorm: "shop",
        note: "",
        source: "form",
      },
    ]);
    expect((await handlePatchEntry(patch({ date: "2027-01-20" }), String(ordinary), userId, entryDeps())).status).toBe(200);

    const plan = await createInstallmentPlan(db, userId, TODAY, {
      name: "Phone",
      categoryId: cat.shopping!,
      monthlyAmount: 150_000,
      nextDueDate: "2027-01-24",
      paymentsRemaining: 1,
    });
    const payment = await payInstallment(
      db,
      userId,
      plan.id,
      { amount: 150_000, date: TODAY, batchId: "ahead", categoryId: cat.shopping!, spendingChannelId: cash },
      TODAY,
    );
    expect((await handlePatchEntry(patch({ date: "2027-01-20" }), String(payment.transactionId), userId, entryDeps())).status).toBe(200);
  });

  it("keeps a debt repayment an expense", async () => {
    const { repayment } = await paidDebt(TODAY, "debt-income");
    const res = await handlePatchEntry(
      patch({ type: "income", categoryKey: "salary" }),
      String(repayment.transactionId),
      userId,
      entryDeps(),
    );
    expect(res.status).toBe(400);
    expect((await expenseOf(repayment.transactionId))?.type).toBe("expense");
  });
});

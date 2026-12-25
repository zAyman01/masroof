import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, updateUser } from "@/db/repo";
import { buildSnapshot } from "@/services/ledger";
import {
  handleDeleteReceipt,
  handleDeposits,
  handleLinkDeposit,
  handleConvertReceipt,
  handleEditReceipt,
  handleGetDebts,
  handleGetLinkable,
  handleLinkExpense,
  handlePatchDebt,
  handlePayDebt,
  handlePostDebt,
  handlePreviewRepayment,
  handleRecordReceipt,
  handleRestoreReceipt,
  handleScheduleDebt,
  handleUndoRepayment,
  handleUnlinkRepayment,
  handleWaiveDebtDates,
  type DebtsDeps,
} from "./handler";

const TODAY = "2027-01-10";
let db: Db;
let userId: number | null;
let cash: number;
let categoryId: number;
const deps = (): DebtsDeps => ({ getDb: () => db, today: () => TODAY });

function request(path: string, body?: unknown): Request {
  return new Request(`http://localhost/api/debts${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const debtBody = () => ({ name: "Ahmed", originalAmount: "8,000" });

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

describe("/api/debts", () => {
  it("answers 409 without a profile", async () => {
    expect((await handleGetDebts(request(""), null, deps())).status).toBe(409);
    expect((await handlePostDebt(request("", debtBody()), null, deps())).status).toBe(409);
  });

  it("rejects a malformed today override", async () => {
    const res = await handleGetDebts(request("?today=2027-02-30"), userId, deps());
    expect(res.status).toBe(400);
  });

  it.each([
    ["missing name", { name: undefined }],
    ["empty name", { name: "  " }],
    ["zero amount", { originalAmount: 0 }],
    ["bad amount", { originalAmount: "abc" }],
    ["unknown field", { extra: 1 }],
  ])("rejects %s with 400", async (_label, over) => {
    const res = await handlePostDebt(request("", { ...debtBody(), ...over }), userId, deps());
    expect(res.status).toBe(400);
  });

  it("creates a debt and reads it back", async () => {
    const created = await handlePostDebt(request("", debtBody()), userId, deps());
    expect(created.status).toBe(201);
    const body = (await created.json()) as { debt: { id: number; originalAmount: number; remainingAmount: number } };
    expect(body.debt.originalAmount).toBe(800_000);
    expect(body.debt.remainingAmount).toBe(800_000);

    const list = await handleGetDebts(request("?today=2027-01-10"), userId, deps());
    expect(list.status).toBe(200);
    const view = (await list.json()) as { debts: unknown[]; reservedThisCycle: number };
    expect(view.debts).toHaveLength(1);
    expect(view.reservedThisCycle).toBe(0);
  });

  it("records a repayment and answers 404 for a debt that is not there", async () => {
    const created = (await (
      await handlePostDebt(request("", debtBody()), userId, deps())
    ).json()) as { debt: { id: number } };
    const res = await handlePayDebt(
      request(`/${created.debt.id}/repayments`, {
        amount: "1,200",
        date: TODAY,
        categoryId,
        spendingChannelId: cash,
        batchId: "repay-1",
      }),
      created.debt.id.toString(),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { repayment: { amount: number } };
    expect(body.repayment.amount).toBe(120_000);

    const missing = await handlePayDebt(
      request("/9999/repayments", { amount: "1,200", date: TODAY, categoryId, batchId: "repay-2" }),
      "9999",
      userId,
      deps(),
    );
    expect(missing.status).toBe(404);
  });

  it("answers 400 when the repayment is more than the debt still owes", async () => {
    const created = (await (
      await handlePostDebt(request("", debtBody()), userId, deps())
    ).json()) as { debt: { id: number } };
    const res = await handlePayDebt(
      request(`/${created.debt.id}/repayments`, {
        amount: "9,000",
        date: TODAY,
        categoryId,
        batchId: "repay-3",
      }),
      created.debt.id.toString(),
      userId,
      deps(),
    );
    expect(res.status).toBe(400);
  });

  it("previews a repayment without writing anything", async () => {
    const created = (await (
      await handlePostDebt(request("", debtBody()), userId, deps())
    ).json()) as { debt: { id: number } };
    const res = await handlePreviewRepayment(
      request(`/${created.debt.id}/preview`, { amount: "1,200", date: TODAY, categoryId }),
      created.debt.id.toString(),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { remainingBefore: number; remainingAfter: number };
    expect(body.remainingBefore).toBe(800_000);
    expect(body.remainingAfter).toBe(680_000);
  });

  it("offers the expenses to link, and links one of them", async () => {
    const created = (await (
      await handlePostDebt(request("", debtBody()), userId, deps())
    ).json()) as { debt: { id: number } };
    const [expense] = await db.insertTxns(userId!, "own-expense", [
      {
        date: TODAY,
        amount: 120_000,
        type: "expense",
        categoryId,
        spendingChannelId: cash,
        merchantNorm: "sibling",
        note: "",
        source: "form",
      },
    ]);

    const picker = await handleGetLinkable(request(`/${created.debt.id}/linkable`), created.debt.id.toString(), userId, deps());
    expect(picker.status).toBe(200);
    const view = (await picker.json()) as { expenses: { id: number }[]; remaining: number };
    expect(view.expenses.map((expense) => expense.id)).toContain(expense);
    expect(view.remaining).toBe(800_000);

    const linked = await handleLinkExpense(
      request(`/${created.debt.id}/link`, { transactionId: expense }),
      created.debt.id.toString(),
      userId,
      deps(),
    );
    expect(linked.status).toBe(200);
    const body = (await linked.json()) as { repayment: { repaymentId: number } };
    expect(body.repayment.repaymentId).toBeGreaterThan(0);

    const unlinked = await handleUnlinkRepayment(body.repayment.repaymentId.toString(), userId, deps());
    expect(unlinked.status).toBe(200);
  });

  it("undoes a repayment and answers 404 for one that is not there", async () => {
    const created = (await (
      await handlePostDebt(request("", debtBody()), userId, deps())
    ).json()) as { debt: { id: number } };
    const paid = (await (
      await handlePayDebt(
        request(`/${created.debt.id}/repayments`, {
          amount: "1,200",
          date: TODAY,
          categoryId,
          spendingChannelId: cash,
          batchId: "repay-4",
        }),
        created.debt.id.toString(),
        userId,
        deps(),
      )
    ).json()) as { repayment: { repaymentId: number } };

    expect((await handleUndoRepayment(paid.repayment.repaymentId.toString(), userId, deps())).status).toBe(200);
    expect((await handleUndoRepayment("9999", userId, deps())).status).toBe(404);
  });
});

describe("/api/debts/:id/schedule", () => {
  /** The agreed schedule of the example: four EGP 1,500 dues and the final EGP 800. */
  const scheduleBody = () => ({
    schedule: [
      { dueDate: "2027-01-15", plannedAmount: "1,500" },
      { dueDate: "2027-02-15", plannedAmount: "1,500" },
      { dueDate: "2027-03-15", plannedAmount: "1,500" },
      { dueDate: "2027-04-15", plannedAmount: "1,500" },
      { dueDate: "2027-05-15", plannedAmount: "800" },
    ],
    total: "6,800",
    finishDate: "2027-05-15",
  });

  /** A debt of EGP 8,000 with EGP 1,200 repaid: EGP 6,800 is still owed. */
  async function debtWithRepayment(): Promise<number> {
    const created = (await (
      await handlePostDebt(request("", debtBody()), userId, deps())
    ).json()) as { debt: { id: number } };
    await handlePayDebt(
      request(`/${created.debt.id}/repayments`, {
        amount: "1,200",
        date: TODAY,
        categoryId,
        spendingChannelId: cash,
        batchId: "schedule-repay-1",
      }),
      created.debt.id.toString(),
      userId,
      deps(),
    );
    return created.debt.id;
  }

  it("agrees a schedule for exactly what the debt still owes", async () => {
    const id = await debtWithRepayment();
    const res = await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps());
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      debt: { remainingAmount: number; paidAmount: number; schedule: { total: number; rows: unknown[] } | null };
    };
    expect(body.debt.remainingAmount).toBe(680_000);
    expect(body.debt.paidAmount).toBe(120_000);
    expect(body.debt.schedule!.total).toBe(680_000);
    expect(body.debt.schedule!.rows).toHaveLength(5);
  });

  it("answers 409 without a profile and 404 for a debt that is not there", async () => {
    expect((await handleScheduleDebt(request("/1/schedule", scheduleBody()), "1", null, deps())).status).toBe(409);
    expect((await handleScheduleDebt(request("/9999/schedule", scheduleBody()), "9999", userId, deps())).status).toBe(404);
  });

  it("rejects a body that does not add up with 400", async () => {
    const id = await debtWithRepayment();
    const res = await handleScheduleDebt(
      request(`/${id}/schedule`, { ...scheduleBody(), total: "6,799" }),
      id.toString(),
      userId,
      deps(),
    );
    expect(res.status).toBe(400);
  });

  it("refuses a stale schedule with 409", async () => {
    const id = await debtWithRepayment();
    await handlePayDebt(
      request(`/${id}/repayments`, {
        amount: "200",
        date: TODAY,
        categoryId,
        spendingChannelId: cash,
        batchId: "schedule-repay-2",
      }),
      id.toString(),
      userId,
      deps(),
    );
    const res = await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps());
    expect(res.status).toBe(409);
  });

  it("refuses a second schedule while the first still stands with 409", async () => {
    const id = await debtWithRepayment();
    expect((await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps())).status).toBe(200);
    expect((await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps())).status).toBe(409);
  });

  it("removes the dates the lender waived and keeps the debt", async () => {
    const id = await debtWithRepayment();
    await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps());
    const res = await handleWaiveDebtDates(request(`/${id}/schedule/waive`, { rowIds: [1] }), id.toString(), userId, deps());
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      debt: { remainingAmount: number; paidAmount: number; schedule: { rows: { id: number; waived: boolean }[] } | null };
    };
    expect(body.debt.remainingAmount).toBe(680_000);
    expect(body.debt.paidAmount).toBe(120_000);
    expect(body.debt.schedule!.rows.find((row) => row.id === 1)!.waived).toBe(true);
  });

  it("refuses to waive a date that is not part of the schedule with 400", async () => {
    const id = await debtWithRepayment();
    await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps());
    const res = await handleWaiveDebtDates(request(`/${id}/schedule/waive`, { rowIds: [999] }), id.toString(), userId, deps());
    expect(res.status).toBe(400);
  });

  it("agrees again once every date was waived, and keeps the old agreement", async () => {
    const id = await debtWithRepayment();
    expect((await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps())).status).toBe(200);
    const list = (await (await handleGetDebts(request(`?today=${TODAY}`), userId, deps())).json()) as {
      debts: { id: number; schedule: { rows: { id: number }[] } | null }[];
    };
    const rowIds = list.debts[0]!.schedule!.rows.map((row) => row.id);
    expect((await handleWaiveDebtDates(request(`/${id}/schedule/waive`, { rowIds }), id.toString(), userId, deps())).status).toBe(200);
    // Every date was dropped, so a new agreement is allowed for what is still owed.
    const res = await handleScheduleDebt(request(`/${id}/schedule`, scheduleBody()), id.toString(), userId, deps());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { debt: { schedule: { rows: { id: number }[] } | null } };
    // The new agreement has its own rows; the old ones are still there as history.
    expect(body.debt.schedule!.rows.some((row) => rowIds.includes(row.id))).toBe(false);
  });
});

/** A PATCH to the debts API, the method a receipt correction uses. */
function patchRequest(path: string, body: unknown): Request {
  return new Request(`http://localhost/api/debts${path}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/debts/:id/receipts", () => {
  async function newDebt(): Promise<number> {
    const created = await handlePostDebt(request("", debtBody()), userId, deps());
    return ((await created.json()) as { debt: { id: number } }).debt.id;
  }

  it("lists only eligible deposits and undoes an explicit whole match", async () => {
    const debtId = String(await newDebt());
    const income = (await getCategories(db, userId!)).find((row) => row.kind === "income")!;
    const [transactionId] = await db.insertTxns(userId!, "deposit", [{
      type: "income",
      date: TODAY,
      amount: 800_000,
      categoryId: income.id,
      spendingChannelId: cash,
      merchantNorm: "ahmed",
      note: "tuition",
      source: "form",
    }]);
    const picker = await handleDeposits(userId, deps());
    expect(await picker.json()).toEqual({
      deposits: [expect.objectContaining({ id: transactionId, categoryNameEn: income.nameEn, note: "tuition" })],
    });
    const body = { requestId: "link", transactionId };
    const link = (payload: unknown) => handleLinkDeposit(request("/link", payload), debtId, userId, deps());
    expect((await link({ ...body, amount: 1 })).status).toBe(400);
    const result = await link(body);
    expect(result.status).toBe(201);
    const { receipt } = await result.json() as { receipt: { id: number; transactionId: number } };
    expect(receipt.transactionId).toBe(transactionId);
    expect((await link(body)).status).toBe(200);
    expect(await (await handleDeposits(userId, deps())).json()).toEqual({ deposits: [] });
    const undo = await handleConvertReceipt(String(receipt.id), userId, deps());
    expect(await undo.json()).toEqual({ id: transactionId });
  });

  function recordBody(over: Record<string, unknown> = {}) {
    return { amount: "8,000", date: TODAY, spendingChannelId: cash, requestId: "receipt-1", ...over };
  }

  it("records, corrects, deletes and restores one receipt", async () => {
    const id = await newDebt();
    const created = await handleRecordReceipt(request(`/${id}/receipts`, recordBody()), id.toString(), userId, deps());
    expect(created.status).toBe(201);
    const { receipt } = (await created.json()) as { receipt: { id: number; amount: number; channelId: number } };
    expect(receipt.amount).toBe(800_000);
    expect(receipt.channelId).toBe(cash);

    // The same request again returns the first receipt instead of recording a second one.
    const replay = await handleRecordReceipt(request(`/${id}/receipts`, recordBody()), id.toString(), userId, deps());
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as { receipt: { id: number } }).receipt.id).toBe(receipt.id);

    const edited = await handleEditReceipt(
      patchRequest(`/receipts/${receipt.id}`, { amount: "7,500" }),
      receipt.id.toString(),
      userId,
      deps(),
    );
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as { receipt: { amount: number } }).receipt.amount).toBe(750_000);

    expect((await handleDeleteReceipt(receipt.id.toString(), userId, deps())).status).toBe(200);
    expect((await handleRestoreReceipt(receipt.id.toString(), userId, deps())).status).toBe(200);
  });

  it("rejects a malformed body, a missing debt and a second live receipt", async () => {
    const id = await newDebt();
    expect((await handleRecordReceipt(request(`/${id}/receipts`, recordBody({ amount: "0" })), id.toString(), userId, deps())).status).toBe(400);
    expect((await handleRecordReceipt(request(`/${id}/receipts`, recordBody({ extra: 1 })), id.toString(), userId, deps())).status).toBe(400);
    expect((await handleRecordReceipt(request("/9999/receipts", recordBody()), "9999", userId, deps())).status).toBe(404);

    expect((await handleRecordReceipt(request(`/${id}/receipts`, recordBody()), id.toString(), userId, deps())).status).toBe(201);
    expect(
      (await handleRecordReceipt(request(`/${id}/receipts`, recordBody({ requestId: "receipt-2" })), id.toString(), userId, deps())).status,
    ).toBe(409);
  });

  it("answers 409 without a profile and 404 for a receipt that is not there", async () => {
    expect((await handleRecordReceipt(request("/1/receipts", recordBody()), "1", null, deps())).status).toBe(409);
    expect((await handleDeleteReceipt("9999", userId, deps())).status).toBe(404);
    expect((await handleRestoreReceipt("9999", userId, deps())).status).toBe(404);
    expect((await handleEditReceipt(patchRequest("/receipts/9999", { amount: "1" }), "9999", userId, deps())).status).toBe(404);
  });
});

describe("PATCH /api/debts/:id", () => {
  it("sets, moves and clears the repay-by reminder without reserving money", async () => {
    const created = await handlePostDebt(
      request("", { ...debtBody(), repayByDate: "2027-01-20" }),
      userId,
      deps(),
    );
    expect(created.status).toBe(201);
    const id = ((await created.json()) as { debt: { id: number; repayByDate: string | null } }).debt.id;

    const before = (await (await handleGetDebts(request("?today=2027-01-10"), userId, deps())).json()) as {
      reservedThisCycle: number;
      debts: { repayByDate: string | null }[];
    };
    expect(before.debts[0]!.repayByDate).toBe("2027-01-20");
    expect(before.reservedThisCycle).toBe(0);

    const moved = await handlePatchDebt(
      patchRequest(`/${id}`, { repayByDate: "2027-01-05" }),
      id.toString(),
      userId,
      deps(),
    );
    expect(moved.status).toBe(200);
    expect(((await moved.json()) as { debt: { repayByDate: string | null } }).debt.repayByDate).toBe("2027-01-05");

    const cleared = await handlePatchDebt(
      patchRequest(`/${id}`, { repayByDate: null }),
      id.toString(),
      userId,
      deps(),
    );
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { debt: { repayByDate: string | null } }).debt.repayByDate).toBeNull();
  });

  it("rejects a bad date, an empty patch, a missing debt and no profile", async () => {
    const created = await handlePostDebt(request("", debtBody()), userId, deps());
    const id = ((await created.json()) as { debt: { id: number } }).debt.id;
    expect(
      (await handlePatchDebt(patchRequest(`/${id}`, { repayByDate: "2027-02-30" }), id.toString(), userId, deps())).status,
    ).toBe(400);
    expect((await handlePatchDebt(patchRequest(`/${id}`, {}), id.toString(), userId, deps())).status).toBe(400);
    expect(
      (await handlePatchDebt(patchRequest("/9999", { repayByDate: "2027-01-20" }), "9999", userId, deps())).status,
    ).toBe(404);
    expect(
      (await handlePatchDebt(patchRequest(`/${id}`, { name: "New" }), id.toString(), null, deps())).status,
    ).toBe(409);
  });
});

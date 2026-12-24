import { safeToSpend } from "@masroof/domain/formulas";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { getCategories } from "../db/categories";
import { createInstallmentPlan, listDaftar, payInstallment } from "./installments";
import { buildSnapshot } from "./ledger";
import { ChannelLedgerConflict, channelOverview } from "./channel-ledger";
import {
  deleteStatement,
  listStatements,
  payStatement,
  saveStatement,
  undoStatement,
  StatementError,
} from "./statements";

const today = "2027-01-10";
let db: Db;
let owner: number;
let cash: number;
let rowId: number;
let categoryId: number;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  owner = await createUser(db, { name: "Hana", language: "ar", salary: 1_000_000, payDay: 25 });
  cash = (await db.createSpendingChannel(owner, "Cash", "cash")).id;
  await updateUser(db, owner, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  await buildSnapshot(db, owner, today);
  categoryId = (await getCategories(db, owner)).find((category) => category.key === "shopping")!.id;
  const plan = await createInstallmentPlan(db, owner, today, {
    name: "Phone", categoryId, monthlyAmount: 150_000, nextDueDate: "2027-01-24", paymentsRemaining: 1,
  });
  rowId = plan.rows[0]!.id;
});

function bill() {
  return {
    amount: 500_000,
    dueDate: "2027-01-25",
    matches: [{ rowId, amount: 150_000 }],
    fresh: 200_000,
    recorded: 150_000,
    debited: 50_000,
    requestId: "bill",
  };
}

function payment() {
  return { requestId: "pay", channelId: cash, amount: 500_000, date: today };
}

async function remaining() {
  return (await channelOverview(db, owner, today, today)).channels.find((row) => row.channelId === cash)!.remaining;
}

describe("card statements", () => {
  it("rejects stale create, pay and undo retries after corrections", async () => {
    const original = { ...bill(), matches: [], fresh: 350_000 };
    await saveStatement(db, owner, null, original);
    const id = (await db.listStatements(owner))[0]!.id;
    await saveStatement(db, owner, id, { ...original, requestId: "edit" });
    await expect(saveStatement(db, owner, null, original)).rejects.toThrow(StatementError);
    await payStatement(db, owner, id, payment(), today);
    await undoStatement(db, owner, id, today, "pay");
    await expect(payStatement(db, owner, id, payment(), today)).rejects.toThrow(StatementError);
    await payStatement(db, owner, id, { ...payment(), requestId: "replacement" }, today);
    await expect(undoStatement(db, owner, id, today, "pay")).rejects.toThrow(StatementError);
    expect(await remaining()).toBe(550_000);
  });

  it("moves only a partial match across payday and blocks direct double payment", async () => {
    const [plan] = (await listDaftar(db, owner, today)).plans;
    await saveStatement(db, owner, null, { ...bill(), matches: [{ rowId, amount: 100_000 }] });
    const budget = async (date: string) => safeToSpend(await buildSnapshot(db, owner, date, { readOnly: true }));
    expect((await budget(today)).installment).toBe(50_000);
    expect((await budget("2027-01-25")).installment).toBe(350_000);
    const direct = (amount: number) => payInstallment(db, owner, plan!.id, {
      rowId, amount, date: today, batchId: "direct", spendingChannelId: cash,
    }, today);
    await expect(direct(50_001)).rejects.toThrow();
    await direct(50_000);
    expect((await budget("2027-01-25")).installment).toBe(300_000);
  });

  it("rejects overlap and incomplete or partial settlement and releases an unpaid match", async () => {
    const draft = { ...bill(), fresh: 0 };
    await saveStatement(db, owner, null, draft);
    await saveStatement(db, owner, null, draft);
    const [saved] = await db.listStatements(owner);
    await expect(saveStatement(db, owner, null, { ...draft, requestId: "overlap" })).rejects.toThrow(StatementError);
    await expect(payStatement(db, owner, saved!.id, payment(), today)).rejects.toThrow(StatementError);
    await saveStatement(db, owner, saved!.id, { ...bill(), requestId: "edit" });
    await expect(payStatement(db, owner, saved!.id, { ...payment(), amount: 50_000 }, today)).rejects.toThrow(StatementError);
    expect(await remaining()).toBe(1_000_000);
    await deleteStatement(db, owner, saved!.id);
    expect(await db.listStatements(owner)).toHaveLength(0);
    expect((await listDaftar(db, owner, today)).reservedThisCycle).toBe(150_000);
  });

  it("records only matched plus new spending and one net cash movement, then undoes both", async () => {
    await saveStatement(db, owner, null, bill());
    const [saved] = await db.listStatements(owner);
    await payStatement(db, owner, saved!.id, payment(), today);
    await payStatement(db, owner, saved!.id, payment(), today);
    expect(await remaining()).toBe(550_000);
    expect(safeToSpend(await buildSnapshot(db, owner, today)).available).toBe(650_000);
    const expenses = (await db.listTxns(owner, today, today)).filter((row) => row.type === "expense");
    expect(expenses.map((row) => row.amount)).toEqual([350_000]);
    expect((await listDaftar(db, owner, today)).plans[0]?.completed).toBe(true);
    await expect(deleteStatement(db, owner, saved!.id)).rejects.toThrow(StatementError);
    await expect(saveStatement(db, owner, saved!.id, { ...bill(), requestId: "edit" })).rejects.toThrow(StatementError);
    await undoStatement(db, owner, saved!.id, today, "pay");
    expect(await remaining()).toBe(1_000_000);
    expect((await listDaftar(db, owner, today)).plans[0]?.completed).toBe(false);
    expect(await db.getTxn(owner, expenses[0]!.id)).toBeNull();
  });

  it("links one actual expense without a second debit and preserves it on undo", async () => {
    const [transactionId] = await db.insertTxns(owner, "payment", [{
      amount: 500_000, spendingChannelId: cash, type: "expense", date: today, source: "form",
      categoryId, merchantNorm: "bank", note: "statement",
    }]);
    const original = await db.getTxn(owner, transactionId!);
    const before = await remaining();
    await saveStatement(db, owner, null, bill());
    const [saved] = await db.listStatements(owner);
    await payStatement(db, owner, saved!.id, { ...payment(), transactionId }, today);
    expect(await remaining()).toBe(before);
    expect((await listStatements(db, owner, today)).eligible).toEqual([]);
    expect(safeToSpend(await buildSnapshot(db, owner, today)).available).toBe(650_000);
    await undoStatement(db, owner, saved!.id, today, "pay");
    expect(await db.getTxn(owner, transactionId!)).toEqual(original);
    expect(await remaining()).toBe(before);
  });

  it("moves channel money alone when spending was recorded and rolls back an overdraft", async () => {
    await saveStatement(db, owner, null, { ...bill(), matches: [], fresh: 0, recorded: 500_000, debited: 0 });
    const [saved] = await db.listStatements(owner);
    const empty = await db.createSpendingChannel(owner, "Bank", "bank");
    await expect(payStatement(db, owner, saved!.id, { ...payment(), channelId: empty.id }, today))
      .rejects.toThrow(ChannelLedgerConflict);
    expect((await db.listStatements(owner))[0]?.payment).toBeNull();
    await payStatement(db, owner, saved!.id, payment(), today);
    expect(await remaining()).toBe(500_000);
    expect((await db.listTxns(owner, today, today)).filter((row) => row.type === "expense")).toEqual([]);
  });
});

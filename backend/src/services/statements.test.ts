import { safeToSpend } from "@masroof/domain/formulas";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { getCategories } from "../db/categories";
import { createInstallmentPlan, listDaftar, payInstallment } from "./installments";
import { buildSnapshot } from "./ledger";
import {
  deleteStatement,
  saveStatement,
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

describe("card statements", () => {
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
    await saveStatement(db, owner, saved!.id, { ...bill(), requestId: "edit" });
    await deleteStatement(db, owner, saved!.id);
    expect(await db.listStatements(owner)).toHaveLength(0);
    expect((await listDaftar(db, owner, today)).reservedThisCycle).toBe(150_000);
  });
});

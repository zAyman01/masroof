import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { safeToSpend } from "@masroof/domain/formulas";
import { buildSnapshot } from "../services/ledger";
import { createInstallmentPlan, payInstallment, previewInstallmentExpenseLink } from "../services/installments";
import { executeReviewedAction } from "../services/actions";
import { createPersonalDebt, linkDebtExpense } from "../services/debts";
import { installmentPaymentTools } from "./installment-payment-tools";
import type { AgentAction } from "./tools";

const today = "2027-01-10";
const now = new Date("2027-01-10T12:00:00Z");
let db: Db, userId: number, otherId: number, planId: number, rowId: number, categoryId: number, cash: number;
let actions: AgentAction[];

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  otherId = await createUser(db, { name: "Other", language: "en", salary: 1000000, payDay: 25 });
  cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  await buildSnapshot(db, userId, today);
  const plan = await createInstallmentPlan(db, userId, today, { name: "Phone", monthlyAmount: 150000, nextDueDate: "2027-01-24", paymentsRemaining: 3 });
  planId = plan.id; rowId = plan.rows[0]!.id; categoryId = plan.categoryId;
  actions = [];
});

function run(name: string, args: unknown, profile = userId) {
  return installmentPaymentTools.find((tool) => tool.name === name)!.run({ db, userId: profile, today, onAction: (action) => actions.push(action) }, args);
}

async function expense(batch: string, amount = 50000) {
  const [id] = await db.insertTxns(userId, batch, [{ date: today, amount, type: "expense", categoryId,
    spendingChannelId: cash, merchantNorm: "phone shop", note: "", source: "form" }]);
  return id!;
}

describe("installment payment proposals", () => {
  it("previews and confirms once, rejects stale and cross-profile requests", async () => {
    expect(await run("propose_installment_payment", { planId, date: today }, otherId)).toHaveProperty("error");
    expect(await run("propose_installment_payment", { planId, date: "2027-02-01" })).toHaveProperty("error");
    expect(await run("propose_installment_payment", { planId, date: today, amount: "500" })).toMatchObject({ proposed: true, amount: { amount: 50000 } });
    const action = actions[0]!;
    if (action.kind !== "pay_installment") throw new Error("Expected payment");
    await expect(executeReviewedAction(db, userId, { ...action, previewToken: "0".repeat(64) }, now, "bad")).rejects.toThrow();
    await executeReviewedAction(db, userId, action, now, "pay-one");
    await executeReviewedAction(db, userId, action, now, "pay-one");
    expect((await db.listInstallmentPayments(userId, planId))).toHaveLength(1);
    await expect(executeReviewedAction(db, userId, action, now, "pay-two")).rejects.toThrow();
  });

  it("links the existing expense with the same budget effects and no second expense", async () => {
    const transactionId = await expense("existing");
    const before = await db.listInstallmentPayments(userId, planId);
    expect(before).toHaveLength(0);
    const preview = await previewInstallmentExpenseLink(db, userId, planId, { rowId, transactionId }, today);
    expect(await run("propose_installment_expense_link", { planId, rowId, transactionId })).toMatchObject({ proposed: true });
    const action = actions[0]!;
    if (action.kind !== "link_installment_expense") throw new Error("Expected link");
    const txnsBefore = await db.listTxns(userId, today, today);
    await executeReviewedAction(db, userId, action, now, "link-one");
    await executeReviewedAction(db, userId, action, now, "link-one");
    expect(await db.listTxns(userId, today, today)).toHaveLength(txnsBefore.length);
    expect((await db.listInstallmentPayments(userId, planId))).toHaveLength(1);
    expect(safeToSpend(await buildSnapshot(db, userId, today, { readOnly: true })).available).toBe(preview.safeToSpendAfter.available);
  });

  it("rejects an expense already used by a debt and rejects changed link effects", async () => {
    const transactionId = await expense("debt-expense");
    const debt = await createPersonalDebt(db, userId, { name: "Debt", originalAmount: 100000 });
    await linkDebtExpense(db, userId, debt.id, { transactionId }, today);
    expect(await run("propose_installment_expense_link", { planId, rowId, transactionId })).toHaveProperty("error");
    const second = await expense("other-expense");
    await run("propose_installment_expense_link", { planId, rowId, transactionId: second });
    const action = actions[0]!;
    if (action.kind !== "link_installment_expense") throw new Error("Expected link");
    await payInstallment(db, userId, planId, { rowId, amount: 10000, date: today, spendingChannelId: cash, batchId: "manual" }, today);
    await expect(executeReviewedAction(db, userId, action, now, "stale")).rejects.toThrow();
    expect((await db.listInstallmentPayments(userId, planId))).toHaveLength(1);
  });

  it("rolls back a payment when the selected channel cannot cover it", async () => {
    const empty = (await db.createSpendingChannel(userId, "Empty", "cash")).id;
    expect(await run("propose_installment_payment", { planId, date: today, amount: 500, spendingChannelId: empty })).toMatchObject({ proposed: true });
    const action = actions[0]!;
    if (action.kind !== "pay_installment") throw new Error("Expected payment");
    const before = await db.listTxns(userId, today, today);
    await expect(executeReviewedAction(db, userId, action, now, "empty-channel")).rejects.toThrow();
    expect(await db.listTxns(userId, today, today)).toHaveLength(before.length);
    expect(await db.listInstallmentPayments(userId, planId)).toHaveLength(0);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { schedulePersonalDebt } from "../services/debt-schedule";
import { createPersonalDebt, payPersonalDebt } from "../services/debts";
import { createInstallmentPlan, payInstallment } from "../services/installments";
import { buildSnapshot } from "../services/ledger";
import { askAssistant } from "../services/assistant";
import { renderAnswer, validateAnswer } from "./grounding";
import { TOOLS } from "./tools";
import type { AgentModel } from "./model";

const today = "2027-01-10";
let db: Db;
let userId: number;
let otherId: number;
let debtId: number;
let planId: number;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  otherId = await createUser(db, { name: "Other", language: "en", salary: 1000000, payDay: 25 });
  const cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  await buildSnapshot(db, userId, today);
  const categoryId = (await getCategories(db, userId)).find((c) => c.key === "shopping")!.id;
  debtId = (await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 800000 })).id;
  await schedulePersonalDebt(db, userId, debtId, {
    schedule: [{ dueDate: "2027-01-15", plannedAmount: 400000 }, { dueDate: "2027-02-15", plannedAmount: 400000 }],
    total: 800000, finishDate: "2027-02-15",
  }, today);
  await payPersonalDebt(db, userId, debtId, { amount: 100000, date: today, categoryId, spendingChannelId: cash, batchId: "debt-payment" }, today);
  planId = (await createInstallmentPlan(db, userId, today, { name: "Phone", categoryId, monthlyAmount: 150000, nextDueDate: "2027-01-24", paymentsRemaining: 3 })).id;
  await payInstallment(db, userId, planId, { amount: 50000, date: today, categoryId, spendingChannelId: cash, batchId: "plan-payment" }, today);
});

function run(name: string, args: unknown, profile = userId) {
  return TOOLS.find((t) => t.name === name)!.run({ db, userId: profile, today, locale: "en" }, args);
}

describe("Daftar reads", () => {
  it("uses live manual balances, dated dues and actual repayments", async () => {
    const summary = await run("list_daftar", {});
    expect(summary.debts).toMatchObject({ count: 1, total: 700000, paid: { total: 100000 } });
    const debt = await run("get_daftar_schedule", { kind: "debt", id: debtId });
    expect(debt).toMatchObject({ remaining: { amount: 700000 }, paid: { amount: 100000 }, nextDue: { dueDate: "2027-01-15", amount: 300000 }, repaymentCount: 1 });
    const plan = await run("get_daftar_schedule", { kind: "installment", id: planId });
    expect(plan).toMatchObject({ remaining: { amount: 400000 }, paid: { amount: 50000 }, nextDue: { dueDate: "2027-01-24", amount: 100000 }, paymentCount: 1 });
    expect(plan.evidenceIds).toHaveLength(1);
    const template = "Next: {{t1.nextDue.dueDate}} for {{t1.nextDue.amount}}";
    expect(validateAnswer(template, { t1: debt }).ok).toBe(true);
    expect(renderAnswer(template, { t1: debt }, "en")).toBe("Next: 15 January 2027 for 3,000 EGP");
    expect(validateAnswer("{{t1.nextDue.dueDate}}", { t1: { nextDue: { dueDate: "2027-02-30" } } }).ok).toBe(false);
  });

  it("requires clarification for duplicate names and prevents cross-profile reads", async () => {
    await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 10000 });
    expect(await run("get_daftar_schedule", { kind: "debt", name: "Ahmed" })).toMatchObject({ error: "Several records have that name. Ask the user to choose." });
    expect(await run("get_daftar_schedule", { kind: "debt", id: debtId }, otherId)).toMatchObject({ error: "Record not found or unavailable. List Daftar to see available records." });
    expect(await run("get_daftar_schedule", { kind: "debt", id: debtId, name: "Ahmed" })).toHaveProperty("error");
    expect(await run("get_daftar_schedule", { kind: "debt", id: debtId, rowOffset: 1, paymentOffset: 1 })).toMatchObject({ repaymentCount: 1, rows: { a: { dueDate: "2027-02-15" } }, evidenceIds: [] });
  });

  it.each(["web", "telegram"] as const)("grounds the %s assistant in the same records", async (channel) => {
    let turn = 0;
    const model: AgentModel = {
      async chat() {
        return { role: "model", parts: ++turn === 1
          ? [{ functionCall: { name: "get_daftar_schedule", args: { kind: "debt", id: debtId } } }]
          : [{ text: "Next due {{t1.nextDue.amount}} on {{t1.nextDue.dueDate}}." }] };
      },
      async generateJson() { throw new Error("Unexpected model call"); },
    };
    const result = await askAssistant({ userId, channel, history: [{ role: "user", text: "When is my next debt payment?" }] }, { db, getClient: () => model, now: new Date(`${today}T10:00:00Z`) });
    expect(result.text).toBe("Next due 3,000 EGP on 15 January 2027.");
  });
});

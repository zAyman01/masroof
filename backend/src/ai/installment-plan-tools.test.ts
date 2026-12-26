import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { buildSnapshot } from "../services/ledger";
import { createInstallmentPlan, InstallmentConflictError, payInstallment, updateInstallmentPlan } from "../services/installments";
import { installmentPlanToken, previewInstallmentPlanUpdate } from "../services/installment-plan-preview";
import { installmentPlanTools } from "./installment-plan-tools";
import type { AgentAction } from "./tools";

const today = "2027-01-10";
let db: Db;
let userId: number;
let otherId: number;
let cash: number;
let planId: number;
let actions: AgentAction[];

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  otherId = await createUser(db, { name: "Other", language: "en", salary: 1000000, payDay: 25 });
  cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  await buildSnapshot(db, userId, today);
  planId = (await createInstallmentPlan(db, userId, today, {
    name: "Phone", monthlyAmount: 150000, nextDueDate: "2027-01-24", paymentsRemaining: 3,
  })).id;
  actions = [];
});

function run(name: string, args: unknown, profile = userId) {
  return installmentPlanTools.find((tool) => tool.name === name)!.run({
    db, userId: profile, today, onAction: (action) => actions.push(action),
  }, args);
}

describe("installment plan proposals", () => {
  it("previews creation without writing and validates terms", async () => {
    expect(await run("propose_installment_plan", {
      name: "Laptop", monthlyAmount: "1,250.50", nextDueDate: "2027-02-24", paymentsRemaining: 2,
    })).toMatchObject({ proposed: true, monthlyAmount: { amount: 125050 }, totalAmount: { amount: 250100 } });
    expect(actions[0]).toMatchObject({ kind: "create_installment_plan", preview: { before: null, after: { paymentCount: 2 } } });
    expect(await run("propose_installment_plan", { name: "Laptop", monthlyAmount: 10, nextDueDate: "2027-02-30", paymentsRemaining: 2 })).toHaveProperty("error");
    expect(await run("propose_installment_plan", { name: "Laptop", monthlyAmount: 10, nextDueDate: "2027-02-24" })).toHaveProperty("error");
    expect(actions).toHaveLength(1);
    const { listDaftar } = await import("../services/installments");
    expect((await listDaftar(db, userId, today)).plans).toHaveLength(1);
  });

  it("preserves paid rows, scopes edits and rejects changed previews in the transaction", async () => {
    await payInstallment(db, userId, planId, { amount: 50000, date: today, batchId: "payment", spendingChannelId: cash }, today);
    expect(await run("propose_installment_plan_edit", { planId, name: "New" }, otherId)).toHaveProperty("error");
    expect(await run("propose_installment_plan_edit", { planId, name: "New" })).toMatchObject({ proposed: true, name: "New" });
    const action = actions[0]!;
    if (action.kind !== "update_installment_plan") throw new Error("Expected edit");
    expect(action.input.paidRowIds).toHaveLength(1);
    expect(action.preview.before?.rows[0]?.paidAmount).toBe(50000);
    await payInstallment(db, userId, planId, { amount: 10000, date: today, batchId: "payment-two", spendingChannelId: cash }, today);
    await expect(updateInstallmentPlan(db, userId, planId, action.input, today, async (tx) => {
      const live = await previewInstallmentPlanUpdate(tx, userId, planId, action.input, today);
      if (installmentPlanToken(userId, planId, action.input, live) !== action.previewToken) throw new InstallmentConflictError();
    })).rejects.toBeInstanceOf(InstallmentConflictError);
  });

  it("updates regular unpaid amounts and preserves individually priced rows", async () => {
    const custom = await createInstallmentPlan(db, userId, today, {
      name: "Camera", monthlyAmount: 10000, nextDueDate: "2027-02-01",
      schedule: [
        { dueDate: "2027-02-01", plannedAmount: 10000 },
        { dueDate: "2027-03-01", plannedAmount: 12000 },
      ],
    });
    expect(await run("propose_installment_plan_edit", { planId: custom.id, monthlyAmount: 150 })).toMatchObject({ proposed: true });
    const action = actions[0]!;
    if (action.kind !== "update_installment_plan") throw new Error("Expected edit");
    expect(action.preview.after.rows.map((row) => row.plannedAmount)).toEqual([15000, 12000]);
    const updated = await updateInstallmentPlan(db, userId, custom.id, action.input, today);
    expect(updated.rows.map((row) => row.plannedAmount)).toEqual([15000, 12000]);
  });
});

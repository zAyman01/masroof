import { beforeEach, describe, expect, it } from "vitest";
import { safeToSpend } from "@masroof/domain/formulas";
import { Hono } from "hono";
import type { AppEnv } from "../auth/middleware";
import { todayCairo } from "../lib/today";
import { assistantActionsRoute } from "../routes/assistant-actions/route";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { buildSnapshot } from "../services/ledger";
import { cancelInstallmentPlan, createInstallmentPlan, payInstallment, restoreInstallmentPlan, settleInstallmentPlan } from "../services/installments";
import { executeReviewedAction } from "../services/actions";
import { reviewedActionSchema } from "../services/reviewed-action-schema";
import { formatActionLine } from "../telegram/i18n";
import { installmentLifecycleTools } from "./installment-lifecycle-tools";
import type { AgentAction } from "./tools";

const today = "2027-01-10";
const now = new Date("2027-01-10T12:00:00Z");
let db: Db, userId: number, otherId: number, planId: number, rowId: number, cash: number;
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
  planId = plan.id; rowId = plan.rows[0]!.id;
  actions = [];
});

function run(name: string, args: unknown, profile = userId) {
  return installmentLifecycleTools.find((tool) => tool.name === name)!.run({
    db, userId: profile, today, onAction: (action) => {
      expect(reviewedActionSchema.parse(JSON.parse(JSON.stringify(action)))).toEqual(action);
      actions.push(action);
    },
  }, args);
}

async function expectBudget(available: number, safePerDay: number) {
  const result = safeToSpend(await buildSnapshot(db, userId, today, { readOnly: true }));
  expect(result.available).toBe(available);
  expect(result.safePerDay).toBe(safePerDay);
}

describe("installment lifecycle proposals", () => {
  it("settles with the manual amount and budget effects, and replays once", async () => {
    expect(await run("propose_installment_settlement", { planId, date: today }, otherId)).toHaveProperty("error");
    expect(await run("propose_installment_settlement", { planId, date: "2027-01-11" })).toHaveProperty("error");
    expect(await run("propose_installment_settlement", { planId, date: today })).toMatchObject({ proposed: true });
    const action = actions[0]!;
    if (action.kind !== "settle_installment_plan") throw new Error("Expected settlement");
    expect(action.input.amount).toBe(450000);
    expect(formatActionLine(0, action, [], "en")).toContain("Pay off installment plan");
    expect(formatActionLine(0, action, [], "ar")).toContain("سداد الخطة بالكامل");
    await executeReviewedAction(db, userId, action, now, "settle");
    await executeReviewedAction(db, userId, action, now, "settle");
    expect(await db.listInstallmentSettlements(userId, planId)).toHaveLength(1);
    await expectBudget(action.preview.safeToSpendAfter.available, action.preview.safeToSpendAfter.safePerDay);
    expect(await run("propose_installment_settlement", { planId, date: today })).toHaveProperty("error");
  });

  it("cancels and restores with manual budget parity and rejects invalid transitions", async () => {
    await payInstallment(db, userId, planId, { rowId, amount: 50000, date: today, spendingChannelId: cash, batchId: "manual-pay" }, today);
    expect(await run("propose_installment_restoration", { planId })).toHaveProperty("error");
    await run("propose_installment_cancellation", { planId, reason: "Returned" });
    const cancel = actions[0]!;
    if (cancel.kind !== "cancel_installment_plan") throw new Error("Expected cancellation");
    expect(cancel.preview.paidAmount).toBe(50000);
    expect(formatActionLine(0, cancel, [], "en")).toContain("Returned");
    expect(formatActionLine(0, cancel, [], "ar")).toContain("إلغاء خطة الأقساط");
    await executeReviewedAction(db, userId, cancel, now, "cancel");
    await executeReviewedAction(db, userId, cancel, now, "cancel");
    await expectBudget(cancel.preview.safeToSpendAfter.available, cancel.preview.safeToSpendAfter.safePerDay);
    expect(await run("propose_installment_cancellation", { planId })).toHaveProperty("error");
    await run("propose_installment_restoration", { planId });
    const restore = actions[1]!;
    if (restore.kind !== "restore_installment_plan") throw new Error("Expected restoration");
    expect(formatActionLine(0, restore, [], "en")).toContain("Restore installment plan");
    expect(formatActionLine(0, restore, [], "ar")).toContain("استعادة خطة الأقساط");
    await executeReviewedAction(db, userId, restore, now, "restore");
    await executeReviewedAction(db, userId, restore, now, "restore");
    await expectBudget(restore.preview.safeToSpendAfter.available, restore.preview.safeToSpendAfter.safePerDay);
    expect(await db.listInstallmentPayments(userId, planId)).toHaveLength(1);
  });

  it("rejects changed previews and tampered tokens without writing", async () => {
    await run("propose_installment_cancellation", { planId });
    const action = actions[0]!;
    if (action.kind !== "cancel_installment_plan") throw new Error("Expected cancellation");
    await expect(executeReviewedAction(db, userId, { ...action, previewToken: "0".repeat(64) }, now, "bad")).rejects.toThrow();
    await payInstallment(db, userId, planId, { rowId, amount: 50000, date: today, spendingChannelId: cash, batchId: "change" }, today);
    await expect(executeReviewedAction(db, userId, action, now, "stale")).rejects.toThrow();
    expect(await run("propose_installment_cancellation", { planId })).toMatchObject({ proposed: true });
    const fresh = actions[1]!;
    await executeReviewedAction(db, userId, fresh, now, "stale");
  });

  it("rejects cancellation reasons too long for the reviewed contract", async () => {
    expect(await run("propose_installment_cancellation", { planId, reason: "x".repeat(301) })).toHaveProperty("error");
    const tool = installmentLifecycleTools.find((item) => item.name === "propose_installment_cancellation")!;
    const result = await tool.run({ db, userId, today, restore: () => "x".repeat(301),
      onAction: (action) => actions.push(action) }, { planId, reason: "placeholder" });
    expect(result).toHaveProperty("error");
    expect(actions).toHaveLength(0);
  });

  it("confirms lifecycle actions through the web endpoint and retries safely", async () => {
    const tool = installmentLifecycleTools.find((item) => item.name === "propose_installment_cancellation")!;
    await tool.run({ db, userId, today: todayCairo(), onAction: (action) => actions.push(action) }, { planId });
    const action = actions[0]!;
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("db", db); c.set("authAccountId", "auth-a"); c.set("userId", userId);
      await next();
    });
    app.route("/api/assistant-actions", assistantActionsRoute);
    const key = crypto.randomUUID();
    const post = (body: unknown) => app.request("/api/assistant-actions/confirm", {
      method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(body),
    });
    expect((await post({ ...action, unexpected: true })).status).toBe(400);
    expect((await post({ ...action, previewToken: "0".repeat(64) })).status).toBe(409);
    expect((await post(action)).status).toBe(200);
    expect((await post(action)).status).toBe(200);
  });

  it("matches manual cancellation, restoration and payoff effects", async () => {
    await run("propose_installment_cancellation", { planId });
    const cancellation = actions[0]!;
    if (cancellation.kind !== "cancel_installment_plan") throw new Error("Expected cancellation");
    const cancel = await cancelInstallmentPlan(db, userId, planId, { reason: null }, today);
    expect(cancel.cancelled).toBe(true);
    await expectBudget(cancellation.preview.safeToSpendAfter.available, cancellation.preview.safeToSpendAfter.safePerDay);
    await run("propose_installment_restoration", { planId });
    const restoration = actions[1]!;
    if (restoration.kind !== "restore_installment_plan") throw new Error("Expected restoration");
    const restored = await restoreInstallmentPlan(db, userId, planId, today);
    expect(restored.cancelled).toBe(false);
    await expectBudget(restoration.preview.safeToSpendAfter.available, restoration.preview.safeToSpendAfter.safePerDay);
    await run("propose_installment_settlement", { planId, date: today });
    const settlement = actions[2]!;
    if (settlement.kind !== "settle_installment_plan") throw new Error("Expected settlement");
    const paid = await settleInstallmentPlan(db, userId, planId, { amount: 450000, date: today, spendingChannelId: cash, batchId: "manual-settle" }, today);
    expect(paid.amount).toBe(450000);
    await expectBudget(settlement.preview.safeToSpendAfter.available, settlement.preview.safeToSpendAfter.safePerDay);
  });
});

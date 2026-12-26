import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { buildSnapshot } from "./ledger";
import {
  cancelInstallmentPlan, createInstallmentPlan, payInstallment, previewInstallmentCancellation,
  previewInstallmentRestore, previewInstallmentSettlement, undoInstallmentPayment,
} from "./installments";
import { installmentPlanLifecycleToken } from "./assistant-installment-preview";
import { executeReviewedAction } from "./actions";
import { reviewedActionSchema } from "./reviewed-action-schema";

const today = "2027-01-10";
const now = new Date("2027-01-10T12:00:00Z");
let db: Db, userId: number, otherId: number, cash: number, planId: number;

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
});

async function settlementAction() {
  const preview = await previewInstallmentSettlement(db, userId, planId, { date: today }, today);
  const input = { date: today, amount: preview.amount, categoryId: preview.defaultCategoryId, spendingChannelId: cash };
  const kind = "settle_installment_plan" as const;
  return { kind, planId, input, preview, previewToken: installmentPlanLifecycleToken(userId, kind, planId, input, preview) };
}

async function cancellationAction() {
  const preview = await previewInstallmentCancellation(db, userId, planId, today);
  const input = { reason: "No longer needed" };
  const kind = "cancel_installment_plan" as const;
  return { kind, planId, input, preview, previewToken: installmentPlanLifecycleToken(userId, kind, planId, input, preview) };
}

async function restoreAction() {
  const preview = await previewInstallmentRestore(db, userId, planId, today);
  const kind = "restore_installment_plan" as const;
  return { kind, planId, preview, previewToken: installmentPlanLifecycleToken(userId, kind, planId, null, preview) };
}

describe("reviewed installment lifecycle", () => {
  it("rejects stale payoff effects and records a refreshed payoff once", async () => {
    const stale = await settlementAction();
    expect(reviewedActionSchema.parse(stale)).toEqual(stale);
    await payInstallment(db, userId, planId, { amount: 10000, date: today, batchId: "manual", spendingChannelId: cash }, today);
    await expect(executeReviewedAction(db, userId, stale, now, "stale")).rejects.toThrow();
    const fresh = await settlementAction();
    await executeReviewedAction(db, userId, fresh, now, "payoff");
    await executeReviewedAction(db, userId, fresh, now, "payoff");
    expect(await db.listInstallmentSettlements(userId, planId)).toHaveLength(1);
  });

  it("requires fresh cancellation and restoration reviews and scopes the plan to its owner", async () => {
    const staleCancel = await cancellationAction();
    await expect(executeReviewedAction(db, otherId, staleCancel, now, "other")).rejects.toThrow();
    await payInstallment(db, userId, planId, { amount: 10000, date: today, batchId: "manual", spendingChannelId: cash }, today);
    await expect(executeReviewedAction(db, userId, staleCancel, now, "stale")).rejects.toThrow();
    const cancel = await cancellationAction();
    expect(reviewedActionSchema.parse(cancel)).toEqual(cancel);
    await executeReviewedAction(db, userId, cancel, now, "cancel");
    await executeReviewedAction(db, userId, cancel, now, "cancel");
    const restore = await restoreAction();
    expect(reviewedActionSchema.parse(restore)).toEqual(restore);
    await expect(executeReviewedAction(db, userId, { ...restore, previewToken: "0".repeat(64) }, now, "bad")).rejects.toThrow();
    const payment = (await db.listInstallmentPayments(userId, planId))[0]!;
    await undoInstallmentPayment(db, userId, payment.id, today);
    await expect(executeReviewedAction(db, userId, restore, now, "stale-restore")).rejects.toThrow();
    const freshRestore = await restoreAction();
    await executeReviewedAction(db, userId, freshRestore, now, "restore");
    await executeReviewedAction(db, userId, freshRestore, now, "restore");
    await expect(previewInstallmentRestore(db, userId, planId, today)).rejects.toThrow();
  });

  it("rejects an overlong cancellation reason before changing the plan", async () => {
    await expect(cancelInstallmentPlan(db, userId, planId, { reason: "x".repeat(301) }, today)).rejects.toThrow();
    expect((await previewInstallmentCancellation(db, userId, planId, today)).unpaidAmount).toBe(450000);
  });
});

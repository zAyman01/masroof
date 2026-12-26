import { expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { createUser, updateUser, listTxns } from "../db/repo";
import { buildSnapshot } from "./ledger";
import { executeReviewedAction } from "./actions";
import { installmentPlanLifecycleToken } from "./assistant-installment-preview";
import { createInstallmentPlan, previewInstallmentCancellation, previewInstallmentRestore, previewInstallmentSettlement } from "./installments";
import { confirmPendingDraft, discardPendingDraft } from "../telegram/drafts";

it("preserves declined plans, blocks settlement while cancelled and accepts a fresh review after restoration", async () => {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  const cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  const today = "2027-01-10";
  const now = new Date(`${today}T12:00:00Z`);
  await buildSnapshot(db, userId, today);
  const planId = (await createInstallmentPlan(db, userId, today, {
    name: "Phone", monthlyAmount: 150000, nextDueDate: "2027-01-24", paymentsRemaining: 3,
  })).id;
  const settlement = async () => {
    const preview = await previewInstallmentSettlement(db, userId, planId, { date: today }, today);
    const input = { date: today, amount: preview.amount, categoryId: preview.defaultCategoryId, spendingChannelId: cash };
    const kind = "settle_installment_plan" as const;
    return { kind, planId, input, preview, previewToken: installmentPlanLifecycleToken(userId, kind, planId, input, preview) };
  };
  const original = await settlement();
  const cancelPreview = await previewInstallmentCancellation(db, userId, planId, today);
  const cancelInput = { reason: "No longer needed" };
  const cancelKind = "cancel_installment_plan" as const;
  const cancel = { kind: cancelKind, planId, input: cancelInput, preview: cancelPreview,
    previewToken: installmentPlanLifecycleToken(userId, cancelKind, planId, cancelInput, cancelPreview) };
  const address = "771234";
  await db.telegramStore.savePendingDraft({ userId, channel: "telegram", address, batchId: "declined-cancel", source: "text",
    originalDrafts: [], editedDrafts: [], pendingActions: [cancel], evidenceIds: [], status: "open", expiresAt: 2000000000 }, 100);
  const beforeDecline = await listTxns(db, userId, "0000-01-01", "9999-12-31");
  await discardPendingDraft(db, db.telegramStore, userId, address);
  expect(await db.telegramStore.getPendingDraft(userId, address)).toBeNull();
  expect(await confirmPendingDraft(db, db.telegramStore, userId, address, now)).toBeNull();
  expect(await previewInstallmentCancellation(db, userId, planId, today)).toEqual(cancelPreview);
  expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toEqual(beforeDecline);
  await executeReviewedAction(db, userId, cancel, now, "cancel");
  const transactions = await listTxns(db, userId, "0000-01-01", "9999-12-31");
  await expect(executeReviewedAction(db, userId, original, now, "blocked")).rejects.toThrow();
  await expect(previewInstallmentSettlement(db, userId, planId, { date: today }, today)).rejects.toThrow();
  await expect(previewInstallmentCancellation(db, userId, planId, today)).rejects.toThrow();
  expect(await db.listInstallmentSettlements(userId, planId)).toEqual([]);
  expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toEqual(transactions);
  const restorePreview = await previewInstallmentRestore(db, userId, planId, today);
  const restoreKind = "restore_installment_plan" as const;
  const restore = { kind: restoreKind, planId, preview: restorePreview,
    previewToken: installmentPlanLifecycleToken(userId, restoreKind, planId, null, restorePreview) };
  await executeReviewedAction(db, userId, restore, now, "restore");
  await expect(previewInstallmentRestore(db, userId, planId, today)).rejects.toThrow();
  expect(await listTxns(db, userId, "0000-01-01", "9999-12-31")).toEqual(transactions);
  const fresh = await settlement();
  await executeReviewedAction(db, userId, fresh, now, "settle");
  await executeReviewedAction(db, userId, fresh, now, "settle");
  expect(await db.listInstallmentSettlements(userId, planId)).toHaveLength(1);
  await expect(previewInstallmentSettlement(db, userId, planId, { date: today }, today)).rejects.toThrow();
});

import { describe, expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { generateKarim, loadLedger } from "../db/seed-data";
import { createPersonalDebt, listDebts, previewDebtRepayment } from "./debts";
import { debtPaymentToken } from "./assistant-preview";
import { executeReviewedAction } from "./actions";

const now = new Date("2026-11-29T12:00:00Z");
const today = "2026-11-29";
async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await loadLedger(db, generateKarim(today));
  return { db, userId };
}

describe("reviewed debt confirmations", () => {
  it("serializes concurrent creation and rejects reuse with changed inputs", async () => {
    const { db, userId } = await setup();
    const action = { kind: "create_debt" as const, name: "Ahmed", originalAmount: 100000, notes: null, repayByDate: null };
    const before = (await listDebts(db, userId, today)).debts.length;
    await Promise.all([executeReviewedAction(db, userId, action, now, "one"), executeReviewedAction(db, userId, action, now, "one")]);
    expect((await listDebts(db, userId, today)).debts).toHaveLength(before + 1);
    await expect(executeReviewedAction(db, userId, { ...action, name: "Other" }, now, "one")).rejects.toThrow("idempotency");
  });

  it("rechecks a repayment preview and safely replays confirmation", async () => {
    const { db, userId } = await setup();
    const debt = await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 100000 });
    const preview = await previewDebtRepayment(db, userId, debt.id, { amount: 20000, date: today }, today);
    const action = { kind: "pay_debt" as const, debtId: debt.id, debtName: debt.name, amount: 20000, date: today,
      categoryId: preview.defaultCategoryId, spendingChannelId: preview.defaultChannelId,
      remainingBefore: preview.remainingBefore, safeToSpendBefore: preview.safeToSpendBefore, safeToSpendAfter: preview.safeToSpendAfter, previewToken: debtPaymentToken(userId, preview, preview.defaultChannelId) };
    await expect(executeReviewedAction(db, userId, { ...action, previewToken: "0".repeat(64) }, now, "bad")).rejects.toThrow();
    await executeReviewedAction(db, userId, action, now, "pay");
    await executeReviewedAction(db, userId, action, now, "pay");
    expect((await listDebts(db, userId, today)).debts.find((d) => d.id === debt.id)?.remainingAmount).toBe(80000);
    await expect(executeReviewedAction(db, userId, action, now, "new")).rejects.toThrow();
  });
});

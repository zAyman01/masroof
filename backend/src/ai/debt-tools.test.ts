import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser } from "../db/repo";
import { createPersonalDebt, listDebts, payPersonalDebt, previewDebtRepayment, DebtConflictError } from "../services/debts";
import { debtPaymentToken } from "../services/assistant-preview";
import { debtTools } from "./debt-tools";
import type { AgentAction } from "./tools";

const today = "2027-01-10";
let db: Db;
let userId: number;
let otherId: number;
let debtId: number;
let categoryId: number;
let actions: AgentAction[];

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  otherId = await createUser(db, { name: "Other", language: "en", salary: 1000000, payDay: 25 });
  categoryId = (await getCategories(db, userId)).find((c) => c.key === "shopping")!.id;
  debtId = (await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 800000 })).id;
  actions = [];
});

function run(name: string, args: unknown, profile = userId) {
  return debtTools.find((tool) => tool.name === name)!.run({
    db, userId: profile, today, onAction: (action) => actions.push(action),
  }, args);
}

describe("personal debt proposals", () => {
  it("proposes a debt without recording money or writing a debt", async () => {
    expect(await run("propose_debt", { name: "Sara", originalAmount: "1,250.50", repayByDate: "2027-02-01" }))
      .toMatchObject({ proposed: true, originalAmount: { amount: 125050 } });
    expect(actions).toEqual([{ kind: "create_debt", name: "Sara", originalAmount: 125050, notes: null, repayByDate: "2027-02-01" }]);
    expect((await listDebts(db, userId, today)).debts).toHaveLength(1);
    expect(await run("propose_debt", { name: "Sara", originalAmount: 0 })).toHaveProperty("error");
    expect(await run("propose_debt", { name: "Sara", originalAmount: 21474836.48 })).toHaveProperty("error");
    expect(await run("propose_debt", { name: "Sara", originalAmount: 2, repayByDate: "2027-02-30" })).toHaveProperty("error");
  });

  it("uses the live scoped preview and rejects invalid repayments", async () => {
    expect(await run("propose_debt_repayment", { debtId, amount: 1000, date: today, categoryId }, otherId)).toHaveProperty("error");
    expect(await run("propose_debt_repayment", { debtId, amount: 9000, date: today, categoryId })).toHaveProperty("error");
    expect(await run("propose_debt_repayment", { debtId, amount: 1000, date: "2027-01-11", categoryId })).toHaveProperty("error");
    expect(actions).toHaveLength(0);
    expect(await run("propose_debt_repayment", { debtId, amount: 1000, date: today, categoryId }))
      .toMatchObject({ remainingBefore: { amount: 800000 }, remainingAfter: { amount: 700000 } });
    expect(actions[0]).toMatchObject({
      kind: "pay_debt", debtId, debtName: "Ahmed", amount: 100000, categoryId, remainingBefore: 800000,
      categoryNameAr: expect.any(String), categoryNameEn: expect.any(String), channelName: null,
      safeToSpendBefore: { available: expect.any(Number), safePerDay: expect.any(Number) },
      safeToSpendAfter: { available: expect.any(Number), safePerDay: expect.any(Number) },
    });
    expect((await listDebts(db, userId, today)).debts[0]!.remainingAmount).toBe(800000);
  });

  it("checks the preview inside the payment transaction and permits replay", async () => {
    const input = { amount: 100000, date: today, categoryId, batchId: "proposal-one" };
    const preview = await previewDebtRepayment(db, userId, debtId, input, today);
    const expected = {
      debtName: "Ahmed", remainingBefore: 800000,
      previewToken: debtPaymentToken(userId, preview, preview.defaultChannelId),
    };
    await expect(payPersonalDebt(db, userId, debtId, input, today, { ...expected, previewToken: "invalid" }))
      .rejects.toBeInstanceOf(DebtConflictError);
    await expect(payPersonalDebt(db, userId, debtId, input, today, {
      ...expected, safeToSpendAfter: { ...preview.safeToSpendAfter, available: preview.safeToSpendAfter.available + 1 },
    })).rejects.toBeInstanceOf(DebtConflictError);
    const first = await payPersonalDebt(db, userId, debtId, input, today, expected);
    expect(first.replayed).toBe(false);
    expect((await payPersonalDebt(db, userId, debtId, input, today, expected)).replayed).toBe(true);
    await expect(payPersonalDebt(db, userId, debtId, { ...input, batchId: "proposal-two" }, today, expected))
      .rejects.toBeInstanceOf(DebtConflictError);
    expect((await listDebts(db, userId, today)).debts[0]!.remainingAmount).toBe(700000);
  });
});

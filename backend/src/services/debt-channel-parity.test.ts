import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { AgentModel } from "../ai/model";
import { debtTools } from "../ai/debt-tools";
import { getCategories } from "../db/categories";
import { getDb, migrate } from "../db/client";
import { createUserForAuthAccount, listTxns, updateUser } from "../db/repo";
import { todayCairo } from "../lib/today";
import type { TelegramApi } from "../telegram/api";
import { processTelegramUpdate, type TelegramDeps } from "../telegram/handler";
import { readChannelBalances } from "./channel-ledger";
import { createPersonalDebt, listDebts } from "./debts";

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUserForAuthAccount(db, "debt-owner", { name: "Owner", language: "en", salary: 1000000, payDay: 1 });
  const channel = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: channel, lastSpendingChannelId: channel });
  const now = new Date();
  const today = todayCairo(now);
  const categoryId = (await getCategories(db, userId)).find((category) => category.key === "shopping")!.id;
  const debt = await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 800000 });
  const app = createApp({ getDb: async () => db, verify: async () => ({ authAccountId: "debt-owner" }) });
  const post = (path: string, body: unknown, key?: string) => app.request(path, {
    method: "POST", headers: { authorization: "Bearer owner", "content-type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) },
    body: JSON.stringify(body),
  });
  let turn = 0;
  const model: AgentModel = {
    async generateJson() { throw new Error("Unexpected model call"); },
    async chat() {
      return ++turn % 2 === 1
        ? { role: "model", parts: [{ functionCall: { name: "propose_debt_repayment", args: { name: "Ahmed", amount: 1000, date: today, categoryId, spendingChannelId: channel } } }] }
        : { role: "model", parts: [{ text: "Review the repayment." }] };
    },
  };
  const telegram = { sendChatAction: async () => {}, sendMessage: async () => {}, answerCallbackQuery: async () => {} } as unknown as TelegramApi;
  const deps: TelegramDeps = { db, telegramStore: db.telegramStore, telegram, getClient: () => model, getGuard: () => null, now: () => now };
  return { db, userId, channel, categoryId, today, now, debt, post, model, deps };
}

describe("Debt repayment channel parity (#65)", () => {
  it.each(["manual", "web", "telegram"] as const)("records one expense and the same balances through %s", async (channelKind) => {
    const { db, userId, channel, categoryId, today, debt, post, deps } = await setup();
    const before = await readChannelBalances(db, userId, today, today);
    if (channelKind === "manual") {
      const body = { amount: 1000, date: today, categoryId, spendingChannelId: channel, batchId: randomUUID() };
      expect((await post(`/api/debts/${debt.id}/repayments`, body)).status).toBe(200);
      expect((await post(`/api/debts/${debt.id}/repayments`, body)).status).toBe(200);
    } else if (channelKind === "web") {
      const { askAssistant } = await import("./assistant");
      const result = await askAssistant({ userId, channel: "web", history: [{ role: "user", text: "Repay Ahmed 1000" }] }, { db, getClient: deps.getClient, now: deps.now() });
      const action = result.actions?.[0];
      expect(action?.kind).toBe("pay_debt");
      expect((await listDebts(db, userId, today)).debts[0]?.remainingAmount).toBe(800000);
      const key = randomUUID();
      expect((await post("/api/assistant-actions/confirm", action, key)).status).toBe(200);
      expect((await post("/api/assistant-actions/confirm", action, key)).status).toBe(200);
    } else {
      await db.telegramStore.linkTelegram(userId, "123", 1);
      await processTelegramUpdate({ update_id: 1, message: { message_id: 1, chat: { id: "123", type: "private" }, from: { id: "123" }, text: "Repay Ahmed 1000" } }, deps);
      const pending = await db.telegramStore.getPendingDraft(userId, "123");
      expect(pending?.pendingActions[0]?.kind).toBe("pay_debt");
      expect((await listDebts(db, userId, today)).debts[0]?.remainingAmount).toBe(800000);
      const confirm = (update: number) => processTelegramUpdate({ update_id: update, callback_query: {
        id: "confirm", from: { id: "123" }, data: "draft:confirm", message: { message_id: 1, chat: { id: "123", type: "private" } },
      } }, deps);
      await confirm(2);
      await confirm(3);
    }
    const saved = (await listDebts(db, userId, today)).debts[0]!;
    expect(saved).toMatchObject({ remainingAmount: 700000, paidAmount: 100000 });
    expect(saved.repayments).toHaveLength(1);
    const expenses = (await listTxns(db, userId, "0000-01-01", "9999-12-31")).filter((txn) => txn.type === "expense");
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ amount: 100000, date: today, categoryId, spendingChannelId: channel });
    expect(saved.repayments[0]?.transactionId).toBe(expenses[0]?.id);
    const after = await readChannelBalances(db, userId, today, today);
    expect(after.projection.totalRemaining).toBe(before.projection.totalRemaining - 100000);
    expect(after.projection.channels.find((item) => item.channelId === channel)?.remaining)
      .toBe((before.projection.channels.find((item) => item.channelId === channel)?.remaining ?? 0) - 100000);
  });

  it("asks for clarification before proposing a payment for duplicate names", async () => {
    const { db, userId, today, debt, model, now } = await setup();
    await createPersonalDebt(db, userId, { name: "Ahmed", originalAmount: 200000 });
    const actions: unknown[] = [];
    const tool = debtTools.find((item) => item.name === "propose_debt_repayment")!;
    const ctx = { db, userId, today, onAction: (action: unknown) => actions.push(action) };
    expect(await tool.run(ctx, { name: "Ahmed", amount: 1000, date: today }))
      .toMatchObject({ error: "Several debts have that name. Ask the user to choose." });
    expect(await tool.run(ctx, { name: "Ahmed", debtId: debt.id, amount: 1000, date: today })).toHaveProperty("error");
    expect(actions).toHaveLength(0);
    const { askAssistant } = await import("./assistant");
    for (const channel of ["web", "telegram"] as const) {
      const result = await askAssistant({ userId, channel, history: [{ role: "user", text: "Repay Ahmed 1000" }] }, {
        db, getClient: () => model, now,
      });
      expect(result.actions ?? []).toHaveLength(0);
    }
    expect((await listDebts(db, userId, today)).totalOwed).toBe(1000000);
  });
});

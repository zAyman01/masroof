import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { AgentModel } from "../ai/model";
import { gameyaTools } from "../ai/gameya-tools";
import type { AgentAction } from "../ai/tools";
import { getDb, migrate } from "../db/client";
import { createUserForAuthAccount, updateUser } from "../db/repo";
import { todayCairo } from "../lib/today";
import { handleGameya, handlePayInstallment } from "../routes/installments/handler";
import type { TelegramApi } from "../telegram/api";
import { processTelegramUpdate, type TelegramDeps } from "../telegram/handler";
import { channelOverview } from "./channel-ledger";
import { listDaftar } from "./installments";
import { reviewedActionSchema } from "./reviewed-action-schema";

type Surface = "manual" | "web" | "telegram";

function post(body: unknown) {
  return new Request("http://localhost/gameya", { method: "POST", body: JSON.stringify(body) });
}

async function runCircle(surface: Surface) {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUserForAuthAccount(db, "owner", { name: "Mona", language: "en", salary: 1_000_000, payDay: 25 });
  const cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  const today = todayCairo();
  const now = new Date();
  const deps = { getDb: () => db, today: () => today };
  const app = createApp({ getDb: async () => db, verify: async () => ({ authAccountId: "owner" }) });
  const telegram = {
    sendChatAction: async () => undefined,
    sendMessage: async () => undefined,
    answerCallbackQuery: async () => undefined,
  } as unknown as TelegramApi;
  let requested: { name: string; args: unknown };
  let modelTurn = 0;
  const model: AgentModel = {
    async generateJson() { return "{}"; },
    async chat() {
      if (++modelTurn % 2 === 1) return { role: "model", parts: [{ functionCall: {
        id: "gameya", name: requested.name, args: requested.args as Record<string, unknown>,
      } }] };
      return { role: "model", parts: [{ text: "Please review." }] };
    },
  };
  const telegramDeps: TelegramDeps = { db, telegramStore: db.telegramStore, telegram, now: () => now,
    getClient: () => model, getGuard: () => null };
  await db.telegramStore.linkTelegram(userId, "123", 1);
  let updateId = 0;
  async function confirm(name: string, args: unknown) {
    if (surface === "telegram") {
      requested = { name, args };
      modelTurn = 0;
      await processTelegramUpdate({
        update_id: ++updateId, message: { message_id: updateId, chat: { id: "123", type: "private" },
          from: { id: "123" }, text: "Prepare the Gameya action" },
      }, telegramDeps);
      expect((await db.telegramStore.getPendingDraft(userId, "123"))?.pendingActions).toHaveLength(1);
      await processTelegramUpdate({
        update_id: ++updateId,
        callback_query: { id: String(updateId), from: { id: "123" }, data: "draft:confirm",
          message: { message_id: updateId, chat: { id: "123", type: "private" } } },
      }, telegramDeps);
      expect((await db.telegramStore.getPendingDraft(userId, "123"))?.status).toBe("saved");
      return;
    }
    let action: AgentAction | undefined;
    const tool = gameyaTools.find((item) => item.name === name)!;
    const result = await tool.run({ db, userId, today, onAction: (value) => { action = value; } }, args);
    expect(result.proposed).toBe(true);
    const reviewed = reviewedActionSchema.parse(action);
    const response = await app.request("/api/assistant-actions/confirm", {
      method: "POST", headers: { authorization: "Bearer owner", "content-type": "application/json",
        "Idempotency-Key": randomUUID() }, body: JSON.stringify(reviewed),
    });
    expect(response.status).toBe(200);
  }

  const input = { name: "Friends", frequency: "weekly" as const, regularAmount: 100,
    nextDueDate: today, remainingCount: 3, expectedGross: 500, turnDate: today };
  if (surface === "manual") {
    expect((await handleGameya(post({ ...input, requestId: "create" }), userId, deps)).status).toBe(201);
  } else {
    await confirm("propose_gameya", input);
  }
  const [circle] = await db.listGameyas(userId);
  const planId = circle!.planId;
  const plan = (await listDaftar(db, userId, today)).plans.find((item) => item.id === planId)!;
  const rowId = plan.rows[0]!.id;
  if (surface === "manual") {
    expect((await handleGameya(post({ date: today, amount: 400, spendingChannelId: cash,
      withheldRowId: rowId, withheldAmount: 100, requestId: "payout" }), userId, deps, String(planId))).status).toBe(200);
    expect((await handlePayInstallment(post({ rowId: plan.rows[1]!.id, amount: 100, date: today,
      spendingChannelId: cash, batchId: "contribution" }), String(planId), userId, deps)).status).toBe(200);
  } else {
    await confirm("propose_gameya_payout", { planId, date: today, amount: 400, spendingChannelId: cash, withheldRowId: rowId });
    await confirm("propose_gameya_contribution", { planId, rowId: plan.rows[1]!.id, date: today, spendingChannelId: cash });
  }
  const final = (await listDaftar(db, userId, today)).plans.find((item) => item.id === planId)!;
  const channel = (await channelOverview(db, userId, today, today)).channels.find((item) => item.channelId === cash)!;
  return {
    schedule: final.rows.map(({ dueDate, plannedAmount, paidAmount, status }) => ({ dueDate, plannedAmount, paidAmount, status })),
    remaining: final.remainingAmount,
    gross: final.gameya?.grossReceived,
    cashEffects: { gameyaIn: channel.gameyaIn, expenses: channel.expenses, remaining: channel.remaining },
    payouts: (await db.listGameyaPayouts(userId)).map(({ amount, withheldAmount }) => ({ amount, withheldAmount })),
  };
}

describe("Gameya channel parity", () => {
  it("preserves schedules and cash effects across manual, web and Telegram confirmations", async () => {
    const manual = await runCircle("manual");
    expect(manual.schedule.map((row) => row.paidAmount)).toEqual([10000, 10000, 0]);
    expect(manual).toMatchObject({ remaining: 10000, gross: 50000,
      payouts: [{ amount: 40000, withheldAmount: 10000 }] });
    expect(manual.cashEffects).toMatchObject({ gameyaIn: 40000, expenses: 10000 });
    expect(await runCircle("web")).toEqual(manual);
    expect(await runCircle("telegram")).toEqual(manual);
  });
});

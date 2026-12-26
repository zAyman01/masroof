import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { AgentModel } from "../ai/model";
import { formatMoney } from "@masroof/domain/money";
import { getDb, migrate } from "../db/client";
import { createUserForAuthAccount, listGoals } from "../db/repo";
import { processTelegramUpdate, type TelegramDeps } from "../telegram/handler";
import type { TelegramApi } from "../telegram/api";
import { confirmPendingDraft, discardPendingDraft, renderPendingBatch } from "../telegram/drafts";

const now = new Date("2026-12-02T10:00:00Z");
const input = { name: "Laptop", target: 20000, saved: 1000, deadline: "2099-06-01", monthlyContribution: 500 };

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUserForAuthAccount(db, "goal-owner", { name: "Owner", language: "en", salary: 0, payDay: 1 });
  const otherId = await createUserForAuthAccount(db, "goal-other", { name: "Other", language: "en", salary: 0, payDay: 1 });
  const app = createApp({ getDb: async () => db, verify: async (token) => ({ authAccountId: token === "other" ? "goal-other" : "goal-owner" }) });
  const post = (path: string, body: unknown, key?: string, token = "owner") => app.request(path, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body),
  });
  await db.telegramStore.linkTelegram(userId, "123", 1);
  let turn = 0;
  const model: AgentModel = {
    async generateJson() { return "{}"; },
    async chat() {
      if (++turn % 2 === 1) return { role: "model", parts: [{ functionCall: {
        id: "goal", name: "propose_goal", args: { mode: "create", ...input },
      } }] };
      return { role: "model", parts: [{ text: "Review the goal." }] };
    },
  };
  const telegram = { sendChatAction: async () => {}, sendMessage: async () => {},
    answerCallbackQuery: async () => {} } as unknown as TelegramApi;
  const deps: TelegramDeps = { db, telegramStore: db.telegramStore, telegram, getClient: () => model,
    getGuard: () => null, now: () => now };
  let update = 0;
  const preview = async () => {
    await processTelegramUpdate({ update_id: ++update, message: { message_id: update,
      chat: { id: "123", type: "private" }, from: { id: "123" }, text: "Create a laptop goal" } }, deps);
    const pending = (await db.telegramStore.getPendingDraft(userId, "123"))!;
    expect(renderPendingBatch(pending, [], "en")).toContain(`Saved ${formatMoney(100000, "en")}`);
    expect(renderPendingBatch(pending, [], "ar")).toContain(`المدخر ${formatMoney(100000, "ar")}`);
    return pending.pendingActions[0]!;
  };
  const confirmTelegram = () => processTelegramUpdate({ update_id: ++update, callback_query: {
    id: "confirm", from: { id: "123" }, data: "draft:confirm",
    message: { message_id: update, chat: { id: "123", type: "private" } },
  } }, deps);
  return { db, userId, otherId, post, preview, confirmTelegram };
}

function values(goals: Awaited<ReturnType<typeof listGoals>>) {
  return goals.map(({ name, target, saved, deadline, monthlyContribution }) =>
    ({ name, target, saved, deadline, monthlyContribution }));
}

describe("Goal creation channel parity (#58)", () => {
  it("creates the same goal through manual, reviewed assistant and Telegram paths", async () => {
    const { db, userId, post, preview } = await setup();
    const manualKey = randomUUID();
    expect((await post("/api/goals", input, manualKey)).status).toBe(201);
    expect((await post("/api/goals", input, manualKey)).status).toBe(201);
    expect((await post("/api/goals", { ...input, name: "Changed" }, manualKey)).status).toBe(400);
    const action = await preview();
    expect(action.kind).toBe("create_goal");
    expect(await listGoals(db, userId)).toHaveLength(1);
    const key = randomUUID();
    expect((await post("/api/assistant-actions/confirm", action, key)).status).toBe(200);
    expect((await post("/api/assistant-actions/confirm", action, key)).status).toBe(200);
    expect((await post("/api/assistant-actions/confirm", { ...action, name: "Changed" }, key)).status).toBe(409);
    expect(await confirmPendingDraft(db, db.telegramStore, userId, "123", now)).not.toBeNull();
    expect(await confirmPendingDraft(db, db.telegramStore, userId, "123", now)).toBeNull();
    expect(values(await listGoals(db, userId))).toEqual(Array(3).fill({
      name: "Laptop", target: 2000000, saved: 100000, deadline: input.deadline, monthlyContribution: 50000,
    }));
  });

  it("rejects invalid, tampered and foreign previews and leaves declined drafts unsaved", async () => {
    const { db, userId, otherId, post, preview } = await setup();
    expect((await post("/api/goals", { ...input, saved: 30000 })).status).toBe(400);
    const action = await preview();
    expect(action.kind).toBe("create_goal");
    expect((await post("/api/assistant-actions/confirm", { ...action, name: "Altered" }, randomUUID())).status).toBe(409);
    expect((await post("/api/assistant-actions/confirm", action, randomUUID(), "other")).status).toBe(409);
    expect(await confirmPendingDraft(db, db.telegramStore, userId, "123", new Date(now.getTime() + 2 * 86400000))).toBeNull();
    await discardPendingDraft(db, db.telegramStore, userId, "123");
    expect(await confirmPendingDraft(db, db.telegramStore, userId, "123", now)).toBeNull();
    expect(await listGoals(db, userId)).toHaveLength(0);
    expect(await listGoals(db, otherId)).toHaveLength(0);
  });

  it("does not save a preview after the Telegram link is revoked", async () => {
    const { db, userId, preview, confirmTelegram } = await setup();
    await preview();
    await db.telegramStore.unlinkTelegramByUserId(userId);
    await confirmTelegram();
    expect(await listGoals(db, userId)).toHaveLength(0);
  });
});

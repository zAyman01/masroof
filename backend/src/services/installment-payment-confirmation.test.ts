import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../auth/middleware";
import { getDb, migrate } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { todayCairo } from "../lib/today";
import { assistantActionsRoute } from "../routes/assistant-actions/route";
import { formatActionLine } from "../telegram/i18n";
import { installmentPaymentTools } from "../ai/installment-payment-tools";
import type { AgentAction } from "../ai/tools";
import { executeAgentActions } from "./actions";
import { installmentPaymentToken } from "./assistant-installment-preview";
import { createInstallmentPlan, listDaftar, previewInstallmentExpenseLink, previewInstallmentPayment } from "./installments";
import { buildSnapshot } from "./ledger";

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  const channel = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: channel, lastSpendingChannelId: channel });
  const now = new Date();
  const today = todayCairo(now);
  await buildSnapshot(db, userId, today);
  const plan = await createInstallmentPlan(db, userId, today, { name: "Phone", monthlyAmount: 150000, nextDueDate: today, paymentsRemaining: 2 });
  const rowId = plan.rows[0]!.id!;
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => { c.set("db", db); c.set("authAccountId", "auth-a"); c.set("userId", userId); await next(); });
  app.route("/api/assistant-actions", assistantActionsRoute);
  const post = (action: unknown, key = crypto.randomUUID()) => app.request("/api/assistant-actions/confirm", {
    method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(action),
  });
  return { db, userId, channel, now, today, plan, rowId, post };
}

describe("reviewed installment payments", () => {
  it("accepts the exact actions emitted by both tools at the web confirmation endpoint", async () => {
    const { db, userId, channel, today, plan, rowId, post } = await setup();
    const actions: AgentAction[] = [];
    const run = (name: string, args: unknown) => installmentPaymentTools.find((tool) => tool.name === name)!.run({
      db, userId, today, onAction: (action) => actions.push(action),
    }, args);
    await run("propose_installment_payment", { planId: plan.id, rowId, amount: 500, date: today, spendingChannelId: channel });
    expect(actions).toHaveLength(1);
    expect((await post(actions[0])).status).toBe(200);
    const [transactionId] = await db.insertTxns(userId, "existing", [{ date: today, amount: 50000, type: "expense", categoryId: plan.categoryId,
      spendingChannelId: channel, merchantNorm: "phone", note: "", source: "form" }]);
    await run("propose_installment_expense_link", { planId: plan.id, rowId, transactionId });
    expect(actions).toHaveLength(2);
    expect((await post(actions[1])).status).toBe(200);
  });

  it("validates web payment confirmations and replays without another expense", async () => {
    const { db, userId, channel, today, plan, rowId, post } = await setup();
    const input = { rowId, amount: 50000, date: today, categoryId: plan.categoryId, spendingChannelId: channel };
    const preview = await previewInstallmentPayment(db, userId, plan.id, input, today);
    const action = { kind: "pay_installment" as const, planId: plan.id, input, preview, previewToken: installmentPaymentToken(userId, preview, input) };
    const key = crypto.randomUUID();
    expect((await post({ ...action, extra: true })).status).toBe(400);
    expect((await post({ ...action, previewToken: "0".repeat(64) })).status).toBe(409);
    expect((await post(action, key)).status).toBe(200);
    expect((await post(action, key)).status).toBe(200);
    expect((await post(action)).status).toBe(409);
    expect((await listDaftar(db, userId, today)).plans[0]?.rows[0]?.paidAmount).toBe(50000);
  });

  it("links an existing expense through Telegram once and rejects a stale preview on web", async () => {
    const { db, userId, channel, now, today, plan, rowId, post } = await setup();
    const [transactionId] = await db.insertTxns(userId, "existing", [{ date: today, amount: 50000, type: "expense", categoryId: plan.categoryId,
      spendingChannelId: channel, merchantNorm: "phone", note: "", source: "form" }]);
    const input = { rowId, transactionId: transactionId! };
    const preview = await previewInstallmentExpenseLink(db, userId, plan.id, input, today);
    const action = { kind: "link_installment_expense" as const, planId: plan.id, input, preview, previewToken: installmentPaymentToken(userId, preview, input) };
    for (const locale of ["ar", "en"] as const) expect(formatActionLine(0, action, [], locale)).toContain("Phone");
    expect(formatActionLine(0, action, [], "en")).toContain("not charged again");
    await executeAgentActions(db, userId, [action], now, "telegram-link");
    await executeAgentActions(db, userId, [action], now, "telegram-link");
    expect((await post(action)).status).toBe(409);
    expect((await listDaftar(db, userId, today)).plans[0]?.rows[0]?.paidAmount).toBe(50000);
  });
});

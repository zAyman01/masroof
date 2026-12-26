import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../auth/middleware";
import { getDb, migrate } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { todayCairo } from "../lib/today";
import { handlePayInstallment } from "../routes/installments/handler";
import { assistantActionsRoute } from "../routes/assistant-actions/route";
import { ledgerRoute } from "../routes/ledger/route";
import { executeAgentAction } from "./actions";
import { installmentPaymentToken } from "./assistant-installment-preview";
import { channelOverview } from "./channel-ledger";
import { createInstallmentPlan, listDaftar, previewInstallmentPayment } from "./installments";
import type { AgentAction } from "../ai/tools";

async function setup(separateIncomeChannel = false) {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  const otherId = await createUser(db, { name: "Other", language: "en", salary: 1000000, payDay: 25 });
  const channel = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  const incomeChannel = separateIncomeChannel ? (await db.createSpendingChannel(userId, "Income", "bank")).id : channel;
  await updateUser(db, userId, { incomeReceivingChannelId: incomeChannel, lastSpendingChannelId: channel });
  const now = new Date();
  const today = todayCairo(now);
  const plan = await createInstallmentPlan(db, userId, today, {
    name: "Phone", monthlyAmount: 150000, nextDueDate: today, paymentsRemaining: 2,
  });
  const input = { rowId: plan.rows[0]!.id, amount: 50000, date: today, categoryId: plan.categoryId, spendingChannelId: channel };
  const preview = await previewInstallmentPayment(db, userId, plan.id, input, today);
  const action: AgentAction = { kind: "pay_installment", planId: plan.id, input, preview, previewToken: installmentPaymentToken(userId, preview, input) };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db); c.set("authAccountId", "auth-a"); c.set("userId", userId); await next();
  });
  app.route("/api/assistant-actions", assistantActionsRoute);
  app.route("/api/ledger", ledgerRoute);
  const key = crypto.randomUUID();
  const web = () => app.request("/api/assistant-actions/confirm", {
    method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(action),
  });
  const manual = () => handlePayInstallment(new Request("http://localhost/payments", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, amount: 500, batchId: "manual" }),
  }), String(plan.id), userId, { getDb: () => db, today: () => today });
  const telegram = () => executeAgentAction(db, userId, action, now, "telegram");
  return { db, userId, otherId, channel, now, today, plan, input, action, app, web, manual, telegram };
}

async function observableState(ctx: Awaited<ReturnType<typeof setup>>) {
  const { db, userId, today, plan, app } = ctx;
  const schedule = (await listDaftar(db, userId, today)).plans[0]!;
  const ledger = await (await app.request("/api/ledger?today=" + today)).json() as {
    rows: Array<{ type: string; amount: number; date: string; installment?: unknown }>;
  };
  const expenses = ledger.rows.filter((row) => row.type === "expense");
  const channel = (await channelOverview(db, userId, today, today)).channels[0]!;
  const payments = await db.listInstallmentPayments(userId, plan.id);
  return {
    rows: schedule.rows.map(({ dueDate, plannedAmount, paidAmount, status }) => ({ dueDate, plannedAmount, paidAmount, status })),
    remaining: schedule.remainingAmount,
    payments: payments.map(({ amount, date }) => ({ amount, date })),
    expenses: expenses.map(({ amount, date, installment }) => ({ amount, date, attributed: Boolean(installment) })),
    channel: { expenses: channel.expenses, remaining: channel.remaining },
  };
}

describe("installment payment surface parity", () => {
  it("records the same schedule, Ledger attribution and channel debit on every surface", async () => {
    const states = [];
    for (const surface of ["manual", "web", "telegram"] as const) {
      const ctx = await setup();
      if (surface === "telegram") await ctx.telegram();
      else expect((await ctx[surface]()).status).toBe(200);
      states.push(await observableState(ctx));
    }
    expect(states[1]).toEqual(states[0]);
    expect(states[2]).toEqual(states[0]);
    expect(states[0]).toMatchObject({
      rows: [{ paidAmount: 50000 }, { paidAmount: 0 }],
      payments: [{ amount: 50000 }],
      expenses: [{ amount: 50000, attributed: true }],
      channel: { expenses: 50000 },
    });
  });

  it("serializes simultaneous retries and denies foreign or stale confirmations", async () => {
    const ctx = await setup();
    const { db, userId, otherId, action, now, plan, today } = ctx;
    await expect(executeAgentAction(db, otherId, action, now, "foreign")).rejects.toThrow();
    const responses = await Promise.all([ctx.web(), ctx.web()]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await db.listInstallmentPayments(userId, plan.id)).toHaveLength(1);
    await expect(ctx.telegram()).rejects.toThrow();
    expect((await db.listTxns(userId, today, today)).filter((txn) => txn.type === "expense")).toHaveLength(1);
    expect(await db.listInstallmentPayments(otherId, plan.id)).toHaveLength(0);
  });

  it("replays concurrent manual and Telegram confirmations without duplicate expenses", async () => {
    for (const surface of ["manual", "telegram"] as const) {
      const ctx = await setup();
      const results = await Promise.all([ctx[surface](), ctx[surface]()]);
      if (surface === "manual") {
        for (const result of results) expect(result).toBeInstanceOf(Response);
        expect((results as Response[]).map((result) => result.status)).toEqual([200, 200]);
      }
      expect(await ctx.db.listInstallmentPayments(ctx.userId, ctx.plan.id)).toHaveLength(1);
      expect((await ctx.db.listTxns(ctx.userId, ctx.today, ctx.today)).filter((txn) => txn.type === "expense")).toHaveLength(1);
    }
  });

  it("rejects a reviewed payment when its spending channel is archived after preview", async () => {
    const ctx = await setup(true);
    const { db, userId, channel, plan, today } = ctx;
    const before = await db.listTxns(userId, today, today);
    expect(await db.setSpendingChannelArchived(userId, channel, true)).toBe(true);
    expect((await ctx.web()).status).toBe(409);
    await expect(ctx.telegram()).rejects.toThrow();
    expect(await db.listInstallmentPayments(userId, plan.id)).toHaveLength(0);
    expect(await db.listTxns(userId, today, today)).toEqual(before);
  });
});

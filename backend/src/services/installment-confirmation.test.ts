import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../auth/middleware";
import { getDb, migrate } from "../db/client";
import { createUser } from "../db/repo";
import { assistantActionsRoute } from "../routes/assistant-actions/route";
import { formatActionLine } from "../telegram/i18n";
import { listDaftar } from "./installments";
import { installmentPlanToken, previewInstallmentPlanCreation, previewInstallmentPlanUpdate } from "./installment-plan-preview";
import { executeAgentActions } from "./actions";

const today = "2026-12-26";
const now = new Date("2026-12-26T12:00:00Z");

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "ar", salary: 1000000, payDay: 25 });
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("authAccountId", "auth-a");
    c.set("userId", userId);
    await next();
  });
  app.route("/api/assistant-actions", assistantActionsRoute);
  const input = { name: "Phone", monthlyAmount: 150000, nextDueDate: "2027-01-24", paymentsRemaining: 3 };
  const preview = await previewInstallmentPlanCreation(db, userId, input);
  const action = { kind: "create_installment_plan" as const, input, preview };
  const post = (body: unknown, key = crypto.randomUUID()) => app.request("/api/assistant-actions/confirm", {
    method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(body),
  });
  return { db, userId, action, post };
}

describe("reviewed installment actions", () => {
  it("validates web confirmations, saves once on retry, and rejects altered previews", async () => {
    const { db, userId, action, post } = await setup();
    const key = crypto.randomUUID();
    expect((await post({ ...action, extra: true })).status).toBe(400);
    expect((await post({ ...action, preview: { ...action.preview, after: { ...action.preview.after, totalAmount: 1 } } })).status).toBe(409);
    expect((await post(action, key)).status).toBe(200);
    expect((await post(action, key)).status).toBe(200);
    expect((await listDaftar(db, userId, today)).plans).toHaveLength(1);
  });

  it("rechecks edits under the ledger lock and replays Telegram batches safely", async () => {
    const { db, userId, action, post } = await setup();
    await executeAgentActions(db, userId, [action], now, "telegram-create");
    await executeAgentActions(db, userId, [action], now, "telegram-create");
    const plan = (await listDaftar(db, userId, today)).plans[0]!;
    const input = { notes: "Updated", name: "Phone plan" };
    const preview = await previewInstallmentPlanUpdate(db, userId, plan.id, input, today);
    const edit = { kind: "update_installment_plan" as const, planId: plan.id, input, preview,
      previewToken: installmentPlanToken(userId, plan.id, input, preview) };
    for (const locale of ["ar", "en"] as const) {
      const line = formatActionLine(0, edit, [], locale);
      expect(line).toContain("Phone plan");
      expect(line).toContain("2027-01-24");
    }
    const key = crypto.randomUUID();
    expect((await post(edit, key)).status).toBe(200);
    expect((await post(edit, key)).status).toBe(200);
    expect((await post(edit)).status).toBe(409);
    expect((await listDaftar(db, userId, today)).plans[0]?.name).toBe("Phone plan");
  });
});

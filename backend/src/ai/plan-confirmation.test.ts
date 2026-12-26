import { expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../auth/middleware";
import { getDb, migrate } from "../db/client";
import { generateKarim, loadLedger } from "../db/seed-data";
import { listGoals } from "../db/repo";
import { deleteGoalById, updateGoal } from "../services/goals";
import { assistantActionsRoute } from "../routes/assistant-actions/route";
import { TOOLS, type AgentAction } from "./tools";

it("confirms plan previews once and rejects invalid, revoked and stale requests", async () => {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await loadLedger(db, generateKarim("2026-11-29"));
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db); c.set("authAccountId", "auth-a"); c.set("userId", userId);
    await next();
  });
  app.route("/actions", assistantActionsRoute);
  const actions: AgentAction[] = [];
  const ctx = { db, userId, today: "2026-11-29", onAction: (a: AgentAction) => actions.push(a) };
  const post = (action: unknown, key: string) => app.request("/actions/confirm", {
    method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(action),
  });
  await TOOLS.find(t => t.name === "propose_goal")!.run(ctx, {
    mode: "create", name: "Camera", target: 1000, deadline: "2027-06-01",
  });
  const create = actions[0]!;
  const key = crypto.randomUUID();
  expect((await post({ ...create, unexpected: true }, key)).status).toBe(400);
  expect((await post({ ...create, previewToken: "0".repeat(64) }, key)).status).toBe(409);
  expect((await post(create, key)).status).toBe(200);
  expect((await post(create, key)).status).toBe(200);
  const goal = (await listGoals(db, userId)).find(g => g.name === "Camera")!;
  expect((await listGoals(db, userId)).filter(g => g.name === "Camera")).toHaveLength(1);
  await TOOLS.find(t => t.name === "propose_goal_drop")!.run(ctx, { goalId: goal.id });
  await updateGoal(db, userId, ctx.today, goal.id, { name: "Camera updated" });
  expect((await post(actions[1], crypto.randomUUID())).status).toBe(409);
  await TOOLS.find(t => t.name === "propose_goal_drop")!.run(ctx, { goalId: goal.id });
  await deleteGoalById(db, userId, goal.id);
  expect((await post(actions[2], crypto.randomUUID())).status).toBe(409);
});

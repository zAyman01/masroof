import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";

import { getDb, migrate } from "../db/client";
import { todayCairo } from "../lib/today";
import { generateKarim, loadLedger } from "../db/seed-data";
import { getFindingStates, listFixedItems, listGoals, listTargets } from "../db/repo";
import { getCategories } from "../db/categories";
import { getFindings } from "../services/coach";
import { TOOLS, type AgentAction } from "../ai/tools";
import { processTelegramUpdate } from "../telegram/handler";
import { confirmPendingDraft, discardPendingDraft } from "../telegram/drafts";



const TODAY = todayCairo();

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const ownerId = await loadLedger(db, generateKarim(TODAY), "owner");
  const otherId = await loadLedger(db, generateKarim(TODAY), "other");
  const app = createApp({ getDb: async () => db, verify: async (token) => ({ authAccountId: token === "other" ? "other" : "owner" }) });
  const post = (path: string, body: unknown, key?: string, token = "owner") =>
    app.request(path, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
  const patch = (path: string, body: unknown, key?: string, token = "owner") =>
    app.request(path, { method: "PATCH", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
  const del = (path: string, token = "owner") =>
    app.request(path, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
  await db.telegramStore.linkTelegram(ownerId, "123", 1);
  return { db, ownerId, otherId, app, post, patch, del };
}

function valuesGoals(goals: Awaited<ReturnType<typeof listGoals>>) {
  return goals.map(({ name, target, saved, deadline, monthlyContribution }) => ({ name, target, saved, deadline, monthlyContribution }));
}

function valuesFixed(items: Awaited<ReturnType<typeof listFixedItems>>) {
  return items.map(({ name, categoryId, expectedAmount }) => ({ name, categoryId, expectedAmount }));
}

function valuesTargets(targets: Awaited<ReturnType<typeof listTargets>>) {
  return targets.map(({ kind, categoryId, amount }) => ({ kind, categoryId, amount }));
}

async function runTool(name: string, args: unknown, db: Awaited<ReturnType<typeof getDb>>, userId: number) {
  const actions: AgentAction[] = [];
  const ctx = { db, userId, today: TODAY, onAction: (a: AgentAction) => actions.push(a) };
  const result = await TOOLS.find((t) => t.name === name)!.run(ctx, args);
  return { result, action: actions[0] };
}

describe("Plan channel parity (#73)", () => {
  it("goal edit previews and resulting records match across manual and assistant channels", async () => {
    const { db, ownerId, otherId, post, patch } = await setup();
    const ownerGoal = (await listGoals(db, ownerId)).find((g) => g.name === "Emergency fund")!;
    const otherGoal = (await listGoals(db, otherId)).find((g) => g.name === "Emergency fund")!;

    const manualRes = await patch(`/api/goals/${ownerGoal.id}`, { name: "Rainy day", target: "25,000", saved: "5,000", deadline: "2027-06-30", monthlyContribution: "1,500" }, randomUUID(), "owner");
    expect(manualRes.status).toBe(200);

    const { action } = await runTool("propose_goal", { mode: "update", goalId: otherGoal.id, name: "Rainy day", target: 25000, saved: 5000, deadline: "2027-06-30", monthlyContribution: 1500 }, db, otherId);
    expect(action?.kind).toBe("update_goal");
    const key = randomUUID();
    expect((await post("/api/assistant-actions/confirm", action, key, "other")).status).toBe(200);

    expect(valuesGoals(await listGoals(db, otherId))).toEqual(valuesGoals(await listGoals(db, ownerId)));
  });

  it("goal deletes match across manual and assistant channels", async () => {
    const { db, ownerId, otherId, del, post } = await setup();
    const ownerGoal = (await listGoals(db, ownerId)).find((g) => g.name === "Emergency fund")!;
    const otherGoal = (await listGoals(db, otherId)).find((g) => g.name === "Emergency fund")!;

    expect((await del(`/api/goals/${ownerGoal.id}`, "owner")).status).toBe(200);

    const { action } = await runTool("propose_goal_drop", { goalId: otherGoal.id }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", action, randomUUID(), "other")).status).toBe(200);

    expect(await listGoals(db, ownerId)).toHaveLength(0);
    expect(await listGoals(db, otherId)).toHaveLength(0);
  });

  it("fixed commitments match across manual and assistant channels", async () => {
    const { db, ownerId, otherId, post } = await setup();

    const manualRes = await post("/api/settings/fixed-items", { name: "Fiber", categoryKey: "internet_mobile", expected: 400 }, randomUUID(), "owner");
    expect(manualRes.status).toBe(200);

    const { action: createAction } = await runTool("propose_fixed_item", { name: "Fiber", categoryKey: "internet_mobile", expected: 400 }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", createAction, randomUUID(), "other")).status).toBe(200);

    expect(valuesFixed(await listFixedItems(db, otherId))).toEqual(valuesFixed(await listFixedItems(db, ownerId)));

    const ownerItem = (await listFixedItems(db, ownerId)).find((i) => i.name === "Fiber")!;
    const otherItem = (await listFixedItems(db, otherId)).find((i) => i.name === "Fiber")!;

    const updateRes = await post("/api/settings/fixed-items", { id: ownerItem.id, name: "Home Fiber", categoryKey: "internet_mobile", expected: 500 }, randomUUID(), "owner");
    expect(updateRes.status).toBe(200);

    const { action: updateAction } = await runTool("propose_fixed_item", { fixedItemId: otherItem.id, name: "Home Fiber", categoryKey: "internet_mobile", expected: 500 }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", updateAction, randomUUID(), "other")).status).toBe(200);

    expect(valuesFixed(await listFixedItems(db, otherId))).toEqual(valuesFixed(await listFixedItems(db, ownerId)));

    const deleteRes = await (async () => {
      const app = createApp({ getDb: async () => db, verify: async (token) => ({ authAccountId: token === "other" ? "other" : "owner" }) });
      return app.request(`/api/settings/fixed-items/${ownerItem.id}`, { method: "DELETE", headers: { authorization: "Bearer owner" } });
    })();
    expect(deleteRes.status).toBe(200);

    const { action: deleteAction } = await runTool("propose_fixed_item_drop", { fixedItemId: otherItem.id }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", deleteAction, randomUUID(), "other")).status).toBe(200);

    expect(valuesFixed(await listFixedItems(db, otherId))).toEqual(valuesFixed(await listFixedItems(db, ownerId)));
  });

  it("budget targets match across manual and assistant channels", async () => {
    const { db, ownerId, otherId, post } = await setup();
    const cases = [
      { kind: "weekly_allowance", amount: 1500 },
      { kind: "category_cap", categoryKey: "eating_out", amount: 2000 },
      { kind: "goal_boost", amount: 1000 },
      { kind: "bill_review", categoryKey: "electricity" },
    ];
    for (const c of cases) {
      const manualRes = await post("/api/targets", c, randomUUID(), "owner");
      expect(manualRes.status, JSON.stringify(c)).toBe(201);

      const { action } = await runTool("propose_target", c, db, otherId);
      expect((await post("/api/assistant-actions/confirm", action, randomUUID(), "other")).status).toBe(200);
    }
    expect(valuesTargets(await listTargets(db, otherId))).toEqual(valuesTargets(await listTargets(db, ownerId)));

    const ownerTarget = (await listTargets(db, ownerId))[0]!;
    const otherTarget = (await listTargets(db, otherId))[0]!;
    const delRes = await (async () => {
      const app = createApp({ getDb: async () => db, verify: async (token) => ({ authAccountId: token === "other" ? "other" : "owner" }) });
      return app.request(`/api/targets/${ownerTarget.id}`, { method: "DELETE", headers: { authorization: "Bearer owner" } });
    })();
    expect(delRes.status).toBe(200);
    const { action: dropAction } = await runTool("propose_target_drop", { targetId: otherTarget.id }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", dropAction, randomUUID(), "other")).status).toBe(200);
    expect(await listTargets(db, otherId)).toHaveLength((await listTargets(db, ownerId)).length);
  });

  it("finding actions match across manual and assistant channels", async () => {
    const { db, ownerId, otherId, post } = await setup();
    const ownerFindings = await getFindings(db, ownerId, TODAY);
    const otherFindings = await getFindings(db, otherId, TODAY);
    const acceptType = "CategoryTrend";
    const ownerAcceptFinding = ownerFindings.findings.find((f) => f.type === acceptType)!;
    const otherAcceptFinding = otherFindings.findings.find((f) => f.type === acceptType)!;
    const acceptCatKey = ownerAcceptFinding.key.split(":")[1];
    const acceptCatId = (await getCategories(db, ownerId)).find((c) => c.key === acceptCatKey)!.id;

    const manualAcceptRes = await post("/api/findings", { key: ownerAcceptFinding.key, action: "accept", target: { kind: "category_cap", categoryId: acceptCatId, amount: "1,250.50" } }, randomUUID(), "owner");
    expect(manualAcceptRes.status).toBe(200);

    const { action: acceptAction } = await runTool("propose_finding_action", { findingKey: otherAcceptFinding.key, decision: "apply", categoryKey: acceptCatKey, amount: 1250.50 }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", acceptAction, randomUUID(), "other")).status).toBe(200);

    expect(await getFindingStates(db, otherId)).toEqual(await getFindingStates(db, ownerId));
    expect(valuesTargets(await listTargets(db, otherId))).toEqual(valuesTargets(await listTargets(db, ownerId)));

    const ownerDismissFinding = (await getFindings(db, ownerId, TODAY)).findings.find((f) => f.type === "FixedDrift")!;
    const otherDismissFinding = (await getFindings(db, otherId, TODAY)).findings.find((f) => f.type === "FixedDrift")!;

    const manualDismissRes = await post("/api/findings", { key: ownerDismissFinding.key, action: "dismiss" }, randomUUID(), "owner");
    expect(manualDismissRes.status).toBe(200);

    const { action: dismissAction } = await runTool("propose_finding_action", { findingKey: otherDismissFinding.key, decision: "dismiss" }, db, otherId);
    expect((await post("/api/assistant-actions/confirm", dismissAction, randomUUID(), "other")).status).toBe(200);

    expect(await getFindingStates(db, otherId)).toEqual(await getFindingStates(db, ownerId));
  });

  it("invalid targets preserve existing plans", async () => {
    const { db, ownerId, post } = await setup();
    const beforeTargets = (await listTargets(db, ownerId)).length;

    const { result: invalidToolResult, action: invalidAction } = await runTool("propose_target", { kind: "category_cap", amount: 100 }, db, ownerId);
    expect(invalidToolResult.error).toBeTypeOf("string");
    expect(invalidAction).toBeUndefined();

    expect((await post("/api/targets", { kind: "category_cap", amount: 100 }, randomUUID(), "owner")).status).toBe(400);
    expect((await listTargets(db, ownerId)).length).toBe(beforeTargets);

    const { action: tampered } = await runTool("propose_target", { kind: "weekly_allowance", amount: 1000 }, db, ownerId);
    const tamperedAction = { ...tampered, amount: 999999 };
    // token becomes invalid because amount changed
    expect((await post("/api/assistant-actions/confirm", tamperedAction, randomUUID(), "owner")).status).toBe(409);
    expect((await listTargets(db, ownerId)).length).toBe(beforeTargets);

    const finding = (await getFindings(db, ownerId, TODAY)).findings.find((f) => f.type === "CategoryTrend")!;
    const catId = (await getCategories(db, ownerId)).find((c) => c.key === finding.key.split(":")[1])!.id;
    const beforeStates = await getFindingStates(db, ownerId);
    expect((await post("/api/findings", { key: finding.key, action: "accept", target: { kind: "category_cap", categoryId: catId } }, randomUUID(), "owner")).status).toBe(400);
    expect(await getFindingStates(db, ownerId)).toEqual(beforeStates);
    expect((await listTargets(db, ownerId)).length).toBe(beforeTargets);
  });

  it("goal preview figures match the manual goal plan", async () => {
    const { db, ownerId, post } = await setup();
    const manualRes = await post("/api/goals", { name: "Laptop", target: "20,000", saved: 0, deadline: "2027-05-29", monthlyContribution: "500" }, randomUUID(), "owner");
    expect(manualRes.status).toBe(201);
    const { goal } = await manualRes.json();

    const { result } = await runTool("propose_goal", { mode: "create", name: "Laptop", target: 20000, saved: 0, deadline: "2027-05-29", monthlyContribution: 500 }, db, ownerId);
    expect(result.required).toBe(goal.plan.required);
    expect(result.meanSurplus).toBe(goal.plan.meanSurplus);
    expect(result.feasible).toBe(goal.plan.feasible);
    expect(result.extendToMonths).toBe(goal.plan.extendToMonths);
    expect(result.freeNeeded).toBe(goal.plan.freeNeeded);
    const expectedCutFrom = Object.fromEntries(goal.plan.cutFrom.map((c: { categoryKey: string; nameAr: string; amount: number }) => [c.categoryKey, { name: c.nameAr, amount: c.amount }]));
    expect(result.cutFrom).toEqual(expectedCutFrom);
  });

  it("stale plan confirmations are rejected and leave records unchanged", async () => {
    const { db, ownerId, patch, post } = await setup();
    const goal = (await listGoals(db, ownerId)).find((g) => g.name === "Emergency fund")!;

    const { action } = await runTool("propose_goal", { mode: "update", goalId: goal.id, name: "Emergency fund", target: 21000, saved: 2000, deadline: "2027-06-30", monthlyContribution: 1000 }, db, ownerId);
    // mutate the goal so the snapshot no longer matches
    const mutateRes = await patch(`/api/goals/${goal.id}`, { name: "Changed" }, randomUUID(), "owner");
    expect(mutateRes.status).toBe(200);

    expect((await post("/api/assistant-actions/confirm", action, randomUUID(), "owner")).status).toBe(409);
    const after = (await listGoals(db, ownerId)).find((g) => g.id === goal.id)!;
    expect(after.name).toBe("Changed");
  });

  it("replays confirmed plan actions without duplicating records", async () => {
    const { db, ownerId, post } = await setup();
    const before = (await listTargets(db, ownerId)).length;
    const { action } = await runTool("propose_target", { kind: "weekly_allowance", amount: 1500 }, db, ownerId);

    const key = randomUUID();
    expect((await post("/api/assistant-actions/confirm", action, key, "owner")).status).toBe(200);
    expect((await post("/api/assistant-actions/confirm", action, key, "owner")).status).toBe(200);
    expect((await listTargets(db, ownerId)).length).toBe(before + 1);

    const changed = { ...action, amount: 999999 };
    expect((await post("/api/assistant-actions/confirm", changed, key, "owner")).status).toBe(409);
  });

  it("revoked Telegram access leaves plan actions unapplied", async () => {
    const { db, ownerId } = await setup();
    const beforeFixed = (await listFixedItems(db, ownerId)).length;

    const { action } = await runTool("propose_fixed_item", { name: "Telegram Fiber", categoryKey: "internet_mobile", expected: 400 }, db, ownerId);
    const pending = {
      userId: ownerId,
      channel: "telegram" as const,
      address: "123",
      batchId: randomUUID(),
      source: "text" as const,
      originalDrafts: [],
      editedDrafts: [],
      pendingActions: [action!],
      evidenceIds: [],
      status: "open" as const,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    };
    await db.telegramStore.savePendingDraft(pending, Math.floor(Date.now() / 1000));

    await db.telegramStore.unlinkTelegramByUserId(ownerId);
    await processTelegramUpdate({ update_id: 1, callback_query: { id: "c", from: { id: "123" }, data: "draft:confirm", message: { message_id: 1, chat: { id: "123", type: "private" } } } }, { db, telegramStore: db.telegramStore, telegram: { sendChatAction: async () => {}, sendMessage: async () => {}, answerCallbackQuery: async () => {} } as any, getClient: () => ({ generateJson: async () => "{}", chat: async () => ({ role: "model", parts: [{ text: "x" }] }) } as any), getGuard: () => null, now: () => new Date() });

    expect((await listFixedItems(db, ownerId)).length).toBe(beforeFixed);
  });

  it("declined drafts leave plans unchanged", async () => {
    const { db, ownerId } = await setup();
    const beforeTargets = (await listTargets(db, ownerId)).length;

    const { action } = await runTool("propose_target", { kind: "weekly_allowance", amount: 1500 }, db, ownerId);
    const pending = {
      userId: ownerId,
      channel: "telegram" as const,
      address: "123",
      batchId: randomUUID(),
      source: "text" as const,
      originalDrafts: [],
      editedDrafts: [],
      pendingActions: [action!],
      evidenceIds: [],
      status: "open" as const,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    };
    await db.telegramStore.savePendingDraft(pending, Math.floor(Date.now() / 1000));

    await discardPendingDraft(db, db.telegramStore, ownerId, "123");
    expect(await confirmPendingDraft(db, db.telegramStore, ownerId, "123", new Date())).toBeNull();
    expect((await listTargets(db, ownerId)).length).toBe(beforeTargets);
  });

  it("Telegram confirms a batch of plan actions", async () => {
    const { db, ownerId } = await setup();
    const beforeFixed = (await listFixedItems(db, ownerId)).length;
    const beforeTargets = (await listTargets(db, ownerId)).length;

    const { action: fixedAction } = await runTool("propose_fixed_item", { name: "Telegram Fiber", categoryKey: "internet_mobile", expected: 400 }, db, ownerId);
    const { action: targetAction } = await runTool("propose_target", { kind: "weekly_allowance", amount: 1500 }, db, ownerId);

    const finding = (await getFindings(db, ownerId, TODAY)).findings.find((f) => f.type === "FixedDrift")!;
    const { action: findingAction } = await runTool("propose_finding_action", { findingKey: finding.key, decision: "dismiss" }, db, ownerId);

    const now = new Date(TODAY + "T10:00:00Z");
    const nowSec = Math.floor(now.getTime() / 1000);
    const pending = {
      userId: ownerId,
      channel: "telegram" as const,
      address: "123",
      batchId: randomUUID(),
      source: "text" as const,
      originalDrafts: [],
      editedDrafts: [],
      pendingActions: [fixedAction!, targetAction!, findingAction!],
      evidenceIds: [],
      status: "open" as const,
      expiresAt: nowSec + 3600,
    };
    await db.telegramStore.savePendingDraft(pending, nowSec);

    const result = await confirmPendingDraft(db, db.telegramStore, ownerId, "123", now);
    expect(result).toMatchObject({ appliedActionCount: 3 });

    expect((await listFixedItems(db, ownerId)).length).toBe(beforeFixed + 1);
    expect((await listTargets(db, ownerId)).length).toBe(beforeTargets + 1);
    const states = await getFindingStates(db, ownerId);
    expect(states.some((s) => s.findingKey === finding.key && s.status === "dismissed")).toBe(true);
  });
});

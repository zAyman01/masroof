import { describe, expect, it } from "vitest";
import { gameyaTools } from "../ai/gameya-tools";
import type { AgentAction } from "../ai/tools";
import { getDb, migrate } from "../db/client";
import { createUser, updateUser } from "../db/repo";
import { handleGameya } from "../routes/installments/handler";
import { formatActionLine } from "../telegram/i18n";
import { executeReviewedAction } from "./actions";
import { reviewedActionSchema } from "./reviewed-action-schema";

const today = "2027-01-10";
const now = new Date("2027-01-10T12:00:00Z");

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  const cash = (await db.createSpendingChannel(userId, "Cash", "cash")).id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  return { db, userId, cash };
}

function post(body: unknown, path = "") {
  return new Request(`http://localhost/gameya${path}`, { method: "POST", body: JSON.stringify(body) });
}

async function propose(context: Awaited<ReturnType<typeof setup>>, name: string, args: unknown) {
  let action: AgentAction | undefined;
  const tool = gameyaTools.find((item) => item.name === name)!;
  const result = await tool.run({ ...context, today, onAction: (value) => { action = value; } }, args);
  expect(result.proposed).toBe(true);
  const parsed = reviewedActionSchema.parse(action);
  return parsed;
}

describe("Gameya reviewed actions", () => {
  it("matches manual creation and payout, replays safely, and rejects stale receipts", async () => {
    const context = await setup();
    const { db, userId, cash } = context;
    const input = { name: "Friends", frequency: "weekly", regularAmount: 100, remainingCount: 2,
      nextDueDate: today, expectedGross: 500, turnDate: today };
    const create = await propose(context, "propose_gameya", input);
    if (create.kind !== "create_gameya") throw new Error("Expected a Gameya creation proposal");
    expect(formatActionLine(0, create, [], "ar")).toContain("إنشاء جمعية");
    expect(formatActionLine(0, create, [], "en")).toContain("Create Game'ya");
    await expect(executeReviewedAction(db, userId, { ...create, previewToken: "0".repeat(64) }, now, "bad")).rejects.toThrow();
    await executeReviewedAction(db, userId, create, now, "create");
    await executeReviewedAction(db, userId, create, now, "create");
    const [circle] = await db.listGameyas(userId);
    const payout = await propose(context, "propose_gameya_payout", {
      planId: circle!.planId, date: today, amount: 400, spendingChannelId: cash,
    });
    expect(formatActionLine(0, payout, [], "en")).toContain("Record Game'ya payout");
    const manual = await handleGameya(post({ date: today, amount: 100, requestId: "manual", spendingChannelId: cash }),
      userId, { getDb: () => db, today: () => today }, String(circle!.planId));
    expect(manual.status).toBe(200);
    await expect(executeReviewedAction(db, userId, payout, now, "stale")).rejects.toThrow();
    const fresh = await propose(context, "propose_gameya_payout", {
      planId: circle!.planId, date: today, amount: 400, spendingChannelId: cash,
    });
    await executeReviewedAction(db, userId, fresh, now, "payout");
    await executeReviewedAction(db, userId, fresh, now, "payout");
    expect((await db.listGameyaPayouts(userId)).map((row) => row.amount)).toEqual([10000, 40000]);
  });

  it("denies another profile and prevents withholding a contribution twice", async () => {
    const context = await setup();
    const { db, userId } = context;
    const create = await propose(context, "propose_gameya", {
      name: "Circle", frequency: "monthly", regularAmount: 100, remainingCount: 2,
      nextDueDate: today, expectedGross: 1000,
    });
    await executeReviewedAction(db, userId, create, now, "create");
    const [circle] = await db.listGameyas(userId);
    const { listDaftar } = await import("./installments");
    const rowId = (await listDaftar(db, userId, today)).plans.find((p) => p.id === circle!.planId)!.rows[0]!.id;
    const other = await createUser(db, { name: "Other", language: "en", salary: 1_000_000, payDay: 25 });
    const payout = await propose(context, "propose_gameya_payout", {
      planId: circle!.planId, date: today, amount: 100, withheldRowId: rowId,
    });
    await expect(executeReviewedAction(db, other, payout, now, "foreign")).rejects.toThrow();
    await executeReviewedAction(db, userId, payout, now, "withhold");
    const tool = gameyaTools.find((item) => item.name === "propose_gameya_payout")!;
    const duplicate = await tool.run({ ...context, today }, {
      planId: circle!.planId, date: today, amount: 100, withheldRowId: rowId,
    });
    expect(duplicate.error).toBeTruthy();
    expect(await db.listGameyaPayouts(userId)).toHaveLength(1);
  });

  it("reviews and replays payout completion without changing the contribution schedule", async () => {
    const context = await setup();
    const { db, userId } = context;
    const create = await propose(context, "propose_gameya", {
      name: "Circle", frequency: "monthly", regularAmount: 100, remainingCount: 2, nextDueDate: today,
    });
    await executeReviewedAction(db, userId, create, now, "create");
    const [circle] = await db.listGameyas(userId);
    const payout = await propose(context, "propose_gameya_payout", { planId: circle!.planId, date: today, amount: 400 });
    await executeReviewedAction(db, userId, payout, now, "payout");
    const complete = await propose(context, "propose_gameya_payout_completion", { planId: circle!.planId, action: "complete" });
    expect(formatActionLine(0, complete, [], "ar")).toContain("تأكيد اكتمال القبض");
    await executeReviewedAction(db, userId, complete, now, "complete");
    await executeReviewedAction(db, userId, complete, now, "complete");
    expect((await db.listGameyas(userId))[0]?.completedGross).toBe(40000);
  });
});

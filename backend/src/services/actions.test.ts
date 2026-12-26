import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { getFindingStates, getUser, listFixedItems, listGoals, listTargets, listTxns } from "@/db/repo";
import { generateKarim, loadLedger } from "@/db/seed-data";
import { getFindings } from "@/services/coach";
import { executeAgentAction as executeAction, executeAgentActions as executeActions, piastersToEgpString } from "./actions";
import { planActionToken } from "./plan-action-token";
import type { AgentAction } from "../ai/tools";


async function reviewedFixture(db: Db, userId: number, input: unknown): Promise<AgentAction> {
  const action = { ...(input as Record<string, unknown>) };
  if (["update_goal", "delete_goal"].includes(String(action.kind))) {
    action.previous = (await listGoals(db, userId)).find(g => g.id === action.goalId);
  } else if (["upsert_fixed_item", "delete_fixed_item"].includes(String(action.kind))) {
    action.previous = (await listFixedItems(db, userId)).find(f => f.id === action.fixedItemId) ?? null;
  } else if (action.kind === "delete_target") {
    action.previous = (await listTargets(db, userId)).find(t => t.id === action.targetId);
  }
  if (["create_goal", "update_goal", "delete_goal", "upsert_fixed_item", "delete_fixed_item", "create_target", "delete_target", "finding_action"].includes(String(action.kind))) {
    action.previewToken = planActionToken(userId, action);
  }
  return action as AgentAction;
}
async function executeAgentAction(db: Db, userId: number, input: unknown, now: Date) {
  return executeAction(db, userId, await reviewedFixture(db, userId, input), now);
}
async function executeAgentActions(db: Db, userId: number, inputs: unknown[], now: Date, key?: string) {
  return executeActions(db, userId, await Promise.all(inputs.map(a => reviewedFixture(db, userId, a))), now, key);
}

const TODAY = "2026-11-29";
const NOW = new Date("2026-11-29T12:00:00.000Z");

describe("executeAgentAction", () => {
  let db: Db;
  let userId: number;

  beforeEach(async () => {
    db = await getDb(":memory:");
    await migrate(db);
    userId = await loadLedger(db, generateKarim(TODAY));
  });

  it("formats piasters to EGP strings without float drift", () => {
    expect(piastersToEgpString(0)).toBe("0");
    expect(piastersToEgpString(25000)).toBe("250");
    expect(piastersToEgpString(12550)).toBe("125.50");
    expect(piastersToEgpString(105)).toBe("1.05");
  });

  it("rolls back goal creation when a later action fails on each retry", async () => {
    const goal = {
      kind: "create_goal" as const,
      name: "Laptop",
      target: 2000000,
      saved: 0,
      deadline: "2027-06-01",
      monthlyContribution: 200000,
    };
    const before = await listGoals(db, userId);
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(executeAgentActions(db, userId, [goal, { ...goal, target: 0 }], NOW)).rejects.toThrow();
      expect(await listGoals(db, userId)).toEqual(before);
    }
    await expect(executeAgentAction(db, -1, goal, NOW)).rejects.toThrow("no profile");
  });

  it("replays a confirmed goal batch without creating another goal", async () => {
    const goal = {
      kind: "create_goal" as const,
      name: "Laptop",
      target: 2000000,
      saved: 0,
      deadline: "2027-06-01",
      monthlyContribution: 200000,
    };
    const before = await listGoals(db, userId);
    await executeAgentActions(db, userId, [goal], NOW, "draft-123");
    await executeAgentActions(db, userId, [goal], NOW, "draft-123");
    expect(await listGoals(db, userId)).toHaveLength(before.length + 1);
    await expect(executeAgentActions(db, userId, [{ ...goal, target: 3000000 }], NOW, "draft-123")).rejects.toThrow("idempotency key");
    await executeAgentActions(db, userId, [goal], NOW, "draft-456");
    expect(await listGoals(db, userId)).toHaveLength(before.length + 2);
  });

  it("executes all 11 AgentAction kinds through shared business operations", async () => {
    // 1. create_goal
    await executeAgentAction(
      db,
      userId,
      {
        kind: "create_goal",
        name: "Laptop",
        target: 2_000_000,
        saved: 100_000,
        deadline: "2027-06-01",
        monthlyContribution: 200_000,
      },
      NOW,
    );
    const createdGoal = (await listGoals(db, userId)).find((g) => g.name === "Laptop");
    expect(createdGoal).toBeDefined();

    // 2. update_goal
    await executeAgentAction(
      db,
      userId,
      {
        kind: "update_goal",
        goalId: createdGoal!.id,
        name: "Work Laptop",
        target: 2_500_000,
        saved: 250_000,
        deadline: "2027-07-01",
        monthlyContribution: 250_000,
      },
      NOW,
    );
    const updatedGoal = (await listGoals(db, userId)).find((g) => g.id === createdGoal!.id);
    expect(updatedGoal).toMatchObject({ name: "Work Laptop", target: 2_500_000, saved: 250_000 });

    // 3. delete_goal
    await executeAgentAction(
      db,
      userId,
      { kind: "delete_goal", goalId: createdGoal!.id, name: "Work Laptop", target: 2_500_000, saved: 250_000 },
      NOW,
    );
    expect((await listGoals(db, userId)).some((g) => g.id === createdGoal!.id)).toBe(false);

    // 4. upsert_fixed_item (create then update)
    await executeAgentAction(
      db,
      userId,
      { kind: "upsert_fixed_item", name: "Fiber Internet", categoryKey: "internet_mobile", expected: 45_000 },
      NOW,
    );
    const fixed = (await listFixedItems(db, userId)).find((f) => f.name === "Fiber Internet");
    expect(fixed).toMatchObject({ expectedAmount: 45_000 });

    await executeAgentAction(
      db,
      userId,
      { kind: "upsert_fixed_item", fixedItemId: fixed!.id, name: "Home Fiber", categoryKey: "internet_mobile", expected: 50_000 },
      NOW,
    );
    expect((await listFixedItems(db, userId)).find((f) => f.id === fixed!.id)).toMatchObject({
      name: "Home Fiber",
      expectedAmount: 50_000,
    });

    // 5. delete_fixed_item
    await executeAgentAction(
      db,
      userId,
      { kind: "delete_fixed_item", fixedItemId: fixed!.id, name: "Home Fiber", categoryKey: "internet_mobile", expected: 50_000 },
      NOW,
    );
    expect((await listFixedItems(db, userId)).some((f) => f.id === fixed!.id)).toBe(false);

    // 6. create_target
    await executeAgentAction(
      db,
      userId,
      { kind: "create_target", targetKind: "category_cap", categoryKey: "eating_out", amount: 150_000 },
      NOW,
    );
    const createdTarget = (await listTargets(db, userId)).find((t) => t.kind === "category_cap" && t.amount === 150_000);
    expect(createdTarget).toBeDefined();

    // 7. delete_target
    await executeAgentAction(
      db,
      userId,
      { kind: "delete_target", targetId: createdTarget!.id, targetKind: "category_cap", categoryKey: "eating_out", amount: 150_000 },
      NOW,
    );
    expect((await listTargets(db, userId)).some((t) => t.id === createdTarget!.id)).toBe(false);

    // 8. update_profile
    const profileOut = await executeAgentAction(
      db,
      userId,
      { kind: "update_profile", name: "Karim N.", salary: 3_000_000, payDay: 5, language: "en" },
      NOW,
    );
    expect(profileOut.languageChangedTo).toBe("en");
    expect(await getUser(db, userId)).toMatchObject({ name: "Karim N.", salary: 3_000_000, payDay: 5, language: "en" });

    // 9. edit_entry & 10. delete_entry
    const existingTxn = (await listTxns(db, userId, "0000-01-01", TODAY)).find((txn) => txn.source !== "salary")!;
    await executeAgentAction(
      db,
      userId,
      {
        kind: "edit_entry",
        entryId: existingTxn.id,
        expectedRevision: (await db.getTxnChannelState(userId, existingTxn.id))!.revision,
        previous: { date: existingTxn.date, amount: existingTxn.amount, type: existingTxn.type,
          categoryKey: (await getCategories(db, userId)).find(c => c.id === existingTxn.categoryId)!.key,
          merchantNorm: existingTxn.merchantNorm, note: existingTxn.note },
        date: existingTxn.date,
        amount: 33_300,
        type: "expense",
        categoryKey: "groceries",
        merchantNorm: "Metro",
        note: "updated note",
      },
      NOW,
    );
    const editedTxn = (await listTxns(db, userId, "0000-01-01", TODAY)).find((t) => t.id === existingTxn.id);
    expect(editedTxn).toMatchObject({ amount: 33_300, note: "updated note" });

    const delOut = await executeAgentAction(
      db,
      userId,
      {
        kind: "delete_entry",
        entryId: existingTxn.id,
        expectedRevision: (await db.getTxnChannelState(userId, existingTxn.id))!.revision,
        date: existingTxn.date,
        amount: 33_300,
        merchantNorm: editedTxn!.merchantNorm,
        note: "updated note",
        categoryKey: "groceries",
      },
      NOW,
    );
    expect(delOut.deletedEntryId).toBe(existingTxn.id);
    expect((await listTxns(db, userId, "0000-01-01", TODAY)).some((t) => t.id === existingTxn.id)).toBe(false);

    // 11. finding_action
    const findings = await getFindings(db, userId, TODAY);
    const catTrend = findings.findings.find((f) => f.type === "CategoryTrend")!;
    const eatingOutId = (await getCategories(db)).find((c) => c.key === "eating_out")!.id;
    await executeAgentActions(
      db,
      userId,
      [
        {
          kind: "finding_action",
          findingKey: catTrend.key,
          action: "accept",
          findingType: catTrend.type,
          subject: "eating_out",
          targetKind: "category_cap",
          categoryId: eatingOutId,
          categoryKey: "eating_out",
          amount: 120_000,
        },
      ],
      NOW,
    );
    expect(await getFindingStates(db, userId)).toEqual([{ findingKey: catTrend.key, status: "accepted", untilCycle: null }]);
  });
});

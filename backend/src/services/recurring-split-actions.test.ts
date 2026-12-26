import { describe, expect, it } from "vitest";
import { channelChangeTools } from "../ai/channel-change-tools";
import type { AgentAction } from "../ai/tools";
import { getCategories } from "../db/categories";
import { MemoryDb } from "../db/memory";
import { createUser, updateUser } from "../db/repo";
import { executeReviewedAction } from "./actions";
import { insertChannelAwareTxns, readChannelBalances, replaceSpendingChannels, saveRecurringChannelSplit } from "./channel-ledger";
import { reviewedActionSchema } from "./reviewed-action-schema";

const today = "2027-01-10";
const now = new Date(`${today}T12:00:00Z`);

async function setup() {
  const db = new MemoryDb();
  await db.seedCategories();
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 0, payDay: 1 });
  const [source, cash, savings] = await replaceSpendingChannels(db, userId, ["Payroll", "Cash", "Savings"]);
  await updateUser(db, userId, { incomeReceivingChannelId: source!.id });
  const category = (await getCategories(db)).find((item) => item.key === "salary")!;
  await insertChannelAwareTxns(db, userId, "salary", [{ date: today, amount: 1001, type: "income", categoryId: category.id,
    spendingChannelId: source!.id, merchantNorm: "salary", note: "", source: "salary" }]);
  return { db, userId, source: source!.id, cash: cash!.id, savings: savings!.id };
}

async function propose(context: Awaited<ReturnType<typeof setup>>, input: unknown) {
  const actions: AgentAction[] = [];
  const result = await channelChangeTools[0]!.run({ db: context.db, userId: context.userId, today,
    onAction: (action) => actions.push(action) }, input);
  const action = actions[0];
  if (action?.kind !== "change_spending_channels") throw new Error(`Proposal failed: ${JSON.stringify(result)}`);
  expect(reviewedActionSchema.parse(JSON.parse(JSON.stringify(action)))).toEqual(action);
  return action;
}

describe("recurring split proposals", () => {
  it("previews flat amounts in EGP with the manual proportional allocation and saves once", async () => {
    const context = await setup();
    const manual = await setup();
    const action = await propose(context, { operation: "save_split", input: { sourceChannelId: context.source,
      mode: "flat_amount", destinations: [{ channelId: context.cash, flatAmount: 12.34 }, { channelId: context.savings, flatAmount: 12.34 }] } });
    expect(await context.db.listRecurringChannelSplits(context.userId)).toHaveLength(0);
    expect(action.preview.after.channels).toContainEqual({ name: "Cash", archived: false, remaining: 500 });
    await saveRecurringChannelSplit(manual.db, manual.userId, { sourceChannelId: manual.source, mode: "flat_amount",
      destinations: [{ channelId: manual.cash, flatAmount: 1234 }, { channelId: manual.savings, flatAmount: 1234 }] }, today);
    await executeReviewedAction(context.db, context.userId, action, now, "split");
    await executeReviewedAction(context.db, context.userId, action, now, "split");
    const balances = async ({ db, userId }: typeof context) => (await readChannelBalances(db, userId, today, today)).projection.channels;
    expect(await balances(context)).toEqual(await balances(manual));
    expect(await context.db.listRecurringChannelSplits(context.userId)).toHaveLength(1);
  });

  it("rejects invalid shares and requires a fresh review after the rule changes", async () => {
    const context = await setup();
    const input = { operation: "save_split", input: { sourceChannelId: context.source, mode: "percentage",
      destinations: [{ channelId: context.cash, shareBasisPoints: 3333 }] } };
    const action = await propose(context, input);
    await saveRecurringChannelSplit(context.db, context.userId, { sourceChannelId: context.source, mode: "percentage",
      destinations: [{ channelId: context.savings, shareBasisPoints: 5000 }] }, today);
    await expect(executeReviewedAction(context.db, context.userId, action, now, "stale")).rejects.toThrow();
    const invalid = await channelChangeTools[0]!.run({ db: context.db, userId: context.userId, today }, {
      ...input, input: { ...input.input, destinations: [{ channelId: context.cash, shareBasisPoints: 10001 }] },
    });
    expect(invalid).toHaveProperty("error");
    const deletion = await propose(context, { operation: "delete_split", sourceChannelId: context.source });
    await executeReviewedAction(context.db, context.userId, deletion, now, "delete");
    expect(await context.db.listRecurringChannelSplits(context.userId)).toHaveLength(0);
  });
});

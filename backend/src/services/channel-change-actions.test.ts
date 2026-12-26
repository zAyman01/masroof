import { beforeEach, describe, expect, it } from "vitest";
import { channelChangeTools } from "../ai/channel-change-tools";
import type { AgentAction } from "../ai/tools";
import { getCategories } from "../db/categories";
import { MemoryDb } from "../db/memory";
import { createUser, updateUser } from "../db/repo";
import { formatActionLine } from "../telegram/i18n";
import { executeReviewedAction } from "./actions";
import { insertChannelAwareTxns, readChannelBalances, renameSpendingChannel, replaceSpendingChannels } from "./channel-ledger";
import { reviewedActionSchema } from "./reviewed-action-schema";

const today = "2027-01-10";
const now = new Date("2027-01-10T12:00:00Z");
let db: MemoryDb, userId: number, otherId: number, cash: number, bank: number;
let actions: AgentAction[];

beforeEach(async () => {
  db = new MemoryDb();
  await db.seedCategories();
  userId = await createUser(db, { name: "Mona", language: "en", salary: 0, payDay: 1 });
  otherId = await createUser(db, { name: "Other", language: "en", salary: 0, payDay: 1 });
  await replaceSpendingChannels(db, userId, ["Cash", "Bank"]);
  const channels = await db.listSpendingChannels(userId);
  cash = channels.find((channel) => channel.kindName === "Cash")!.id;
  bank = channels.find((channel) => channel.kindName === "Bank")!.id;
  await updateUser(db, userId, { incomeReceivingChannelId: cash, lastSpendingChannelId: cash });
  const category = (await getCategories(db)).find((item) => item.key === "salary")!;
  await insertChannelAwareTxns(db, userId, "fund", [{ date: today, amount: 10000, type: "income", categoryId: category.id,
    spendingChannelId: cash, merchantNorm: "", note: "", source: "form" }]);
  actions = [];
});

function propose(input: unknown, profile = userId) {
  return channelChangeTools[0]!.run({ db, userId: profile, today, onAction: (action) => actions.push(action) }, input);
}

function reviewedAction() {
  const action = actions[0];
  if (action?.kind !== "change_spending_channels") throw new Error("Expected channel proposal");
  expect(reviewedActionSchema.parse(JSON.parse(JSON.stringify(action)))).toEqual(action);
  return action;
}

describe("reviewed channel changes", () => {
  it("previews without writing, renders both languages, and confirms a transfer once", async () => {
    expect(await propose({ operation: "transfer", date: today, amount: 25, fromChannelId: cash, toChannelId: bank, note: "Move" }))
      .toMatchObject({ proposed: true });
    const action = reviewedAction();
    expect(action.input).toMatchObject({ amount: 2500 });
    expect(action.preview.transferAfter).toMatchObject({ amount: 2500, from: "Cash", to: "Bank", note: "Move" });
    expect(formatActionLine(0, action, [], "en")).toContain("Transfer between channels");
    expect(formatActionLine(0, action, [], "ar")).toContain("تحويل بين القنوات");
    expect((await readChannelBalances(db, userId, today, today)).projection.channels.find((row) => row.channelId === cash)?.remaining).toBe(10000);
    await executeReviewedAction(db, userId, action, now, "transfer");
    await executeReviewedAction(db, userId, action, now, "transfer");
    expect((await readChannelBalances(db, userId, today, today)).projection.channels.find((row) => row.channelId === cash)?.remaining)
      .toBe(action.preview.after.channels.find((row) => row.name === "Cash")?.remaining);
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(1);
  });

  it("rejects foreign channels, altered previews and stale effects", async () => {
    const input = { operation: "transfer", date: today, amount: 25, fromChannelId: cash, toChannelId: bank };
    expect(await propose(input, otherId)).toHaveProperty("error");
    await propose(input);
    const action = reviewedAction();
    await expect(executeReviewedAction(db, otherId, action, now, "foreign")).rejects.toThrow();
    await expect(executeReviewedAction(db, userId, { ...action, preview: { ...action.preview, date: "2027-01-11" } }, now, "tampered"))
      .rejects.toThrow();
    await renameSpendingChannel(db, userId, bank, "Savings");
    await expect(executeReviewedAction(db, userId, action, now, "stale")).rejects.toThrow();
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(0);
  });

  it("preserves transfer edit and deletion reviews across retries", async () => {
    await propose({ operation: "transfer", date: today, amount: 25, fromChannelId: cash, toChannelId: bank });
    await executeReviewedAction(db, userId, reviewedAction(), now, "create");
    const transfer = (await db.listChannelTransfers(userId, today, today))[0]!;
    actions = [];
    await propose({ operation: "edit_transfer", id: transfer.id, patch: { note: "Updated" } });
    const edit = reviewedAction();
    expect(edit.preview.transferAfter?.note).toBe("Updated");
    await executeReviewedAction(db, userId, edit, now, "edit");
    actions = [];
    await propose({ operation: "delete_transfer", id: transfer.id });
    const remove = reviewedAction();
    await executeReviewedAction(db, userId, remove, now, "delete");
    await executeReviewedAction(db, userId, remove, now, "delete");
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(0);
    actions = [];
    await propose({ operation: "restore_transfer", id: transfer.id });
    await executeReviewedAction(db, userId, reviewedAction(), now, "restore");
    expect((await db.getChannelTransfer(userId, transfer.id))?.note).toBe("Updated");
  });
});

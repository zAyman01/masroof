import { describe, expect, it } from "vitest";
import { MemoryDb } from "../db/memory";
import { createUser } from "../db/repo";
import { getCategories } from "../db/categories";
import { ChannelLedgerConflict, ChannelTransferValidationError, insertChannelAwareTxns, insertChannelTransfer,
  readChannelBalances, replaceSpendingChannels } from "./channel-ledger";
import { channelChangeToken, executeChannelChange, previewChannelChange, type ChannelChangeInput } from "./channel-change";

const today = "2026-11-29";

async function setup() {
  const db = new MemoryDb();
  await db.seedCategories();
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 0, payDay: 1 });
  const [cash, savings] = await replaceSpendingChannels(db, userId, ["Cash", "Savings"]);
  const category = (await getCategories(db)).find((item) => item.key === "salary")!;
  await insertChannelAwareTxns(db, userId, "income", [{ date: today, amount: 10000, type: "income",
    categoryId: category.id, spendingChannelId: cash!.id, merchantNorm: "", note: "", source: "form" }]);
  return { db, userId, cash: cash!.id, savings: savings!.id };
}

async function confirm(db: MemoryDb, userId: number, input: ChannelChangeInput) {
  const preview = await previewChannelChange(db, userId, input, today);
  const token = channelChangeToken(userId, input, preview);
  await executeChannelChange(db, userId, input, token, today);
  return { preview, token };
}

describe("reviewed channel changes", () => {
  it("previews without writing and matches manual balances and history on confirmation and retry", async () => {
    const reviewed = await setup();
    const manual = await setup();
    const input = { operation: "transfer", date: today, amount: 2500, fromChannelId: reviewed.cash,
      toChannelId: reviewed.savings, note: "Reserve" } as const;
    const preview = await previewChannelChange(reviewed.db, reviewed.userId, input, today);
    expect(await reviewed.db.listChannelTransfers(reviewed.userId, today, today)).toHaveLength(0);
    const token = channelChangeToken(reviewed.userId, input, preview);
    await Promise.all([executeChannelChange(reviewed.db, reviewed.userId, input, token, today),
      executeChannelChange(reviewed.db, reviewed.userId, input, token, today)]);
    await insertChannelTransfer(manual.db, manual.userId, { date: today, amount: 2500, fromChannelId: manual.cash,
      toChannelId: manual.savings, note: "Reserve", batchId: "manual" });
    const balances = async ({ db, userId }: typeof reviewed) => (await readChannelBalances(db, userId, today, today)).projection.channels;
    expect(await balances(reviewed)).toEqual(await balances(manual));
    const history = async ({ db, userId }: typeof reviewed) => (await db.listChannelTransfers(userId, today, today))
      .map(({ date, amount, fromChannelId, toChannelId, note }) => ({ date, amount, fromChannelId, toChannelId, note }));
    expect(await history(reviewed)).toEqual(await history(manual));
    expect(preview.after.channels).toEqual([{ name: "Cash", archived: false, remaining: 7500 },
      { name: "Savings", archived: false, remaining: 2500 }]);
  });

  it("rejects stale effects and foreign destinations without partial writes", async () => {
    const { db, userId, cash, savings } = await setup();
    const other = await createUser(db, { name: "Other", language: "en", salary: 0, payDay: 1 });
    const [foreign] = await replaceSpendingChannels(db, other, ["Foreign"]);
    const input = { operation: "transfer", date: today, amount: 1000, fromChannelId: cash, toChannelId: savings } as const;
    await expect(previewChannelChange(db, userId, { ...input, toChannelId: foreign!.id }, today)).rejects.toBeInstanceOf(ChannelLedgerConflict);
    const preview = await previewChannelChange(db, userId, input, today);
    await insertChannelTransfer(db, userId, { date: today, amount: 500, fromChannelId: cash, toChannelId: savings, batchId: "intervening" });
    await expect(executeChannelChange(db, userId, input, channelChangeToken(userId, input, preview), today)).rejects.toBeInstanceOf(ChannelLedgerConflict);
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(1);
    await expect(previewChannelChange(db, userId, { ...input, amount: 20000 }, today)).rejects.toBeInstanceOf(ChannelLedgerConflict);
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(1);
  });

  it("reviews edits, deletion, restoration and renames against the manual ledger", async () => {
    const { db, userId, cash, savings } = await setup();
    const id = await insertChannelTransfer(db, userId, { date: today, amount: 1000, fromChannelId: cash, toChannelId: savings, batchId: "manual" });
    const { preview } = await confirm(db, userId, { operation: "edit_transfer", id, patch: { amount: 2000, note: "Changed" } });
    expect(preview.transferBefore).toMatchObject({ amount: 1000, note: "" });
    expect(preview.transferAfter).toMatchObject({ amount: 2000, note: "Changed" });
    await confirm(db, userId, { operation: "delete_transfer", id });
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(0);
    await confirm(db, userId, { operation: "restore_transfer", id });
    expect(await db.listChannelTransfers(userId, today, today)).toHaveLength(1);
    await confirm(db, userId, { operation: "rename", id: savings, kindName: "Reserve" });
    await expect(previewChannelChange(db, userId, { operation: "rename", id: cash, kindName: "Reserve" }, today))
      .rejects.toBeInstanceOf(ChannelTransferValidationError);
    expect((await db.listSpendingChannels(userId)).map((channel) => channel.kindName)).toContain("Reserve");
  });

  it("shows both cycles when a transfer moves across a pay boundary", async () => {
    const { db, userId, cash, savings } = await setup();
    const category = (await getCategories(db)).find((item) => item.key === "salary")!;
    const next = "2026-12-02";
    await insertChannelAwareTxns(db, userId, "next-income", [{ date: next, amount: 6000, type: "income",
      categoryId: category.id, spendingChannelId: cash, merchantNorm: "", note: "", source: "form" }]);
    const id = await insertChannelTransfer(db, userId, { date: today, amount: 2000, fromChannelId: cash,
      toChannelId: savings, batchId: "moving" });
    const { preview } = await confirm(db, userId, { operation: "edit_transfer", id, patch: { date: next } });
    expect(preview.date).toBe(next);
    expect(preview.otherCycles).toHaveLength(1);
    expect(preview.otherCycles[0]?.after.channels).toContainEqual({ name: "Cash", archived: false, remaining: 10000 });
    expect(preview.after.channels).toContainEqual({ name: "Cash", archived: false, remaining: 4000 });
    expect((await db.listChannelTransfers(userId, next, next))[0]?.id).toBe(id);
  });

  it("reviews channel setup and split rules without retaining preview-created channels", async () => {
    const { db, userId } = await setup();
    const input = { operation: "setup", input: { kindNames: ["Cash", "Savings", "Bills"],
      incomeReceivingChannelKindName: "Cash", incomeSplit: { mode: "percentage",
        destinations: [{ kindName: "Bills", shareBasisPoints: 2500 }] } } } as const;
    const proposal = { ...input, input: { ...input.input, kindNames: [...input.input.kindNames], incomeSplit: {
      ...input.input.incomeSplit, destinations: [...input.input.incomeSplit.destinations],
    } } };
    const preview = await previewChannelChange(db, userId, proposal, today);
    expect((await db.listSpendingChannels(userId)).map((channel) => channel.kindName)).not.toContain("Bills");
    expect(preview.after.splits).toMatchObject([{ source: "Cash", destinations: [{ name: "Bills", shareBasisPoints: 2500 }] }]);
    await executeChannelChange(db, userId, proposal, channelChangeToken(userId, proposal, preview), today);
    expect((await db.listRecurringChannelSplits(userId))).toHaveLength(1);
  });
});

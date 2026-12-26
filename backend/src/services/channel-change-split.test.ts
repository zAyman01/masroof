import { describe, expect, it } from "vitest";
import { getCategories } from "../db/categories";
import { MemoryDb } from "../db/memory";
import { createUser, updateUser } from "../db/repo";
import { formatActionLine } from "../telegram/i18n";
import { executeReviewedAction } from "./actions";
import { channelChangeToken, previewChannelChange } from "./channel-change";
import { channelOverview, insertChannelAwareTxns, replaceSpendingChannels, saveRecurringChannelSplit } from "./channel-ledger";
import { reviewedActionSchema } from "./reviewed-action-schema";

const today = "2027-01-10";
const now = new Date("2027-01-10T12:00:00Z");

async function setup() {
  const db = new MemoryDb();
  await db.seedCategories();
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 0, payDay: 1 });
  const [source, cash, savings] = await replaceSpendingChannels(db, userId, ["Payroll", "Cash", "Savings"]);
  await updateUser(db, userId, { incomeReceivingChannelId: source!.id });
  const category = (await getCategories(db)).find((item) => item.key === "salary")!;
  await insertChannelAwareTxns(db, userId, "salary", [{ date: today, amount: 1001, type: "income", categoryId: category.id,
    spendingChannelId: source!.id, merchantNorm: "", note: "", source: "salary" }]);
  await insertChannelAwareTxns(db, userId, "other-income", [{ date: today, amount: 2000, type: "income", categoryId: category.id,
    spendingChannelId: source!.id, merchantNorm: "", note: "", source: "form" }]);
  return { db, userId, source: source!.id, cash: cash!.id, savings: savings!.id };
}

describe("reviewed income splits", () => {
  it.each([
    { mode: "percentage" as const, shares: [{ shareBasisPoints: 3333 }, { shareBasisPoints: 3334 }], applied: [333, 333], requested: [333, 333] },
    { mode: "flat_amount" as const, shares: [{ flatAmount: 5000 }, { flatAmount: 4000 }], applied: [556, 444], requested: [5000, 4000] },
  ])("matches the manual $mode allocation and rounding", async ({ mode, shares, applied, requested }) => {
    const { db, userId, source, cash, savings } = await setup();
    const manual = await setup();
    const input = { operation: "save_split" as const, input: { sourceChannelId: source, mode,
      destinations: [{ channelId: cash, ...shares[0] }, { channelId: savings, ...shares[1] }] } };
    const preview = await previewChannelChange(db, userId, input, today);
    expect(await db.listRecurringChannelSplits(userId)).toEqual([]);
    const allocation = preview.after.splits[0]!.allocation!;
    expect(allocation.sourceIncome).toBe(1001);
    expect(allocation.sourceRetained).toBe(1001 - applied.reduce((sum, value) => sum + value, 0));
    expect(allocation.destinations.map((row) => row.applied)).toEqual(applied);
    expect(allocation.destinations.map((row) => row.requested)).toEqual(requested);
    const action = reviewedActionSchema.parse({ kind: "change_spending_channels", input, preview,
      previewToken: channelChangeToken(userId, input, preview) });
    expect(formatActionLine(0, action, [], "en")).toContain("Source retained");
    expect(formatActionLine(0, action, [], "ar")).toContain("المتبقي بالمصدر");
    await executeReviewedAction(db, userId, action, now, "split");
    await executeReviewedAction(db, userId, action, now, "split");
    await saveRecurringChannelSplit(manual.db, manual.userId, { ...input.input, sourceChannelId: manual.source,
      destinations: [{ channelId: manual.cash, ...shares[0] }, { channelId: manual.savings, ...shares[1] }] }, today);
    const reviewedOverview = await channelOverview(db, userId, today, today);
    const manualOverview = await channelOverview(manual.db, manual.userId, today, today);
    expect(reviewedOverview.channels).toEqual(manualOverview.channels);
    expect(reviewedOverview.channels.filter((row) => row.kindName !== "Payroll").map((row) => row.applied)).toEqual(applied);
    expect(await db.listRecurringChannelSplits(userId)).toHaveLength(1);
  });

  it("rejects invalid and unavailable destinations without replacing the existing split", async () => {
    const { db, userId, source, cash, savings } = await setup();
    const valid = { sourceChannelId: source, mode: "percentage" as const, destinations: [{ channelId: cash, shareBasisPoints: 2500 }] };
    await saveRecurringChannelSplit(db, userId, valid, today);
    const before = await db.listRecurringChannelSplits(userId);
    await db.setSpendingChannelArchived(userId, savings, true);
    const foreign = await createUser(db, { name: "Other", language: "en", salary: 0, payDay: 1 });
    const [other] = await replaceSpendingChannels(db, foreign, ["Other"]);
    for (const destinations of [
      [{ channelId: cash, shareBasisPoints: 6000 }, { channelId: savings, shareBasisPoints: 5000 }],
      [{ channelId: savings, shareBasisPoints: 1000 }],
      [{ channelId: other!.id, shareBasisPoints: 1000 }],
      [{ channelId: cash, shareBasisPoints: 1000 }, { channelId: cash, shareBasisPoints: 1000 }],
    ]) {
      const input = { ...valid, destinations };
      await expect(saveRecurringChannelSplit(db, userId, input, today)).rejects.toThrow();
      await expect(previewChannelChange(db, userId, { operation: "save_split", input }, today)).rejects.toThrow();
      expect(await db.listRecurringChannelSplits(userId)).toEqual(before);
    }
  });

  it("reviews deletion against the current cycle and rejects stale rules", async () => {
    const { db, userId, source, cash, savings } = await setup();
    await saveRecurringChannelSplit(db, userId, { sourceChannelId: source, mode: "percentage",
      destinations: [{ channelId: cash, shareBasisPoints: 5000 }] }, today);
    const input = { operation: "delete_split" as const, sourceChannelId: source };
    const preview = await previewChannelChange(db, userId, input, today);
    expect(preview.date).toBe(today);
    expect(preview.before.splits[0]).toMatchObject({ sourceChannelId: source,
      destinations: [{ channelId: cash, shareBasisPoints: 5000 }], allocation: { sourceRetained: 501 } });
    expect(preview.after.splits).toEqual([]);
    const token = channelChangeToken(userId, input, preview);
    await saveRecurringChannelSplit(db, userId, { sourceChannelId: source, mode: "percentage",
      destinations: [{ channelId: savings, shareBasisPoints: 5000 }] }, today);
    const action = reviewedActionSchema.parse({ kind: "change_spending_channels", input, preview, previewToken: token });
    await expect(executeReviewedAction(db, userId, action, now, "delete")).rejects.toThrow();
    expect((await db.listRecurringChannelSplits(userId))[0]?.destinations[0]?.channelId).toBe(savings);
    const fresh = await previewChannelChange(db, userId, input, today);
    await executeReviewedAction(db, userId, reviewedActionSchema.parse({ kind: "change_spending_channels", input,
      preview: fresh, previewToken: channelChangeToken(userId, input, fresh) }), now, "fresh-delete");
    expect(await db.listRecurringChannelSplits(userId)).toEqual([]);
  });
});

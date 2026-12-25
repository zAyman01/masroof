import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryDb } from "../db/memory";
import { getCategories } from "../db/categories";
import { previousCycles, userCycle } from "../db/income-plan";
import { createUser, getUser } from "../db/repo";
import { buildSnapshot } from "./ledger";
import { changeIncome, incomePatch, monthlyIncome } from "./monthly-income";
import { channelOverview, deleteChannelAwareTxn, replaceSpendingChannels, saveRecurringChannelSplit } from "./channel-ledger";

const today = "2026-12-26";
function on(date: string) { vi.setSystemTime(new Date(date + "T12:00:00Z")); }

async function account() {
  const db = new MemoryDb();
  await db.seedCategories();
  const id = await createUser(db, { name: "Mona", language: "ar", salary: 100_000, payDay: 25 });
  const card = (await db.createSpendingChannel(id, "Card", "card")).id;
  const cash = (await db.createSpendingChannel(id, "Cash", "cash")).id;
  const bank = (await db.createSpendingChannel(id, "Bank", "bank")).id;
  await db.updateUser(id, { incomeReceivingChannelId: card });
  const entries = () => db.listTxns(id, "2026-12-25", "2027-04-30");
  const category = async (key: string) => (await getCategories(db, id)).find(row => row.key === key)!.id;
  const split = () => saveRecurringChannelSplit(db, id, {
    sourceChannelId: card, mode: "percentage", destinations: [{ channelId: cash, shareBasisPoints: 5000 }],
  });
  return { db, id, card, bank, cash, entries, category, split };
}

describe("monthly income", () => {
  beforeEach(() => { vi.useFakeTimers(); on(today); });
  afterEach(() => { vi.useRealTimers(); });

  it("corrects one salary without distributing a bonus or changing the next estimate", async () => {
    const { db, id, card, entries, split, category } = await account();
    await split();
    await db.insertTxns(id, "bonus", [{ date: today, amount: 10_000, type: "income", categoryId: await category("other_income"),
      spendingChannelId: card, merchantNorm: "", note: "", source: "form" }]);
    await Promise.all([monthlyIncome(db, id), channelOverview(db, id)]);
    const corrected = await changeIncome(db, id, { effective: "current", salary: 90_000 });
    expect(corrected).toMatchObject({ salary: 100_000, postedSalary: 90_000 });
    const report = await channelOverview(db, id);
    expect(report.allocation).toMatchObject({ allocated: 45_000, sourceRetained: 45_000 });
    expect(report.totals.income).toBe(100_000);
    expect(await entries()).toHaveLength(2);
  });

  it("keeps an unassigned bonus separate and reconciles only unassigned salary", async () => {
    const { db, id, card, entries, category } = await account();
    const base = { date: today, amount: 20_000, type: "income" as const, merchantNorm: "", note: "" };
    await db.insertTxns(id, "import", [
      { ...base, source: "salary", categoryId: await category("salary") },
      { ...base, source: "form", categoryId: await category("other_income") },
    ]);
    const report = await channelOverview(db, id);
    expect(report.unassigned.income).toBe(20_000);
    expect((await entries()).map(row => row.spendingChannelId)).toEqual([card, null]);
  });

  it("rolls back an overdrawn correction and keeps the salary and allocation", async () => {
    const { db, id, cash, split, category } = await account();
    await split();
    await monthlyIncome(db, id);
    await db.insertTxns(id, "spent", [{ date: today, amount: 45_000, type: "expense", categoryId: await category("other"),
      spendingChannelId: cash, merchantNorm: "", note: "", source: "form" }]);
    await expect(changeIncome(db, id, { effective: "current", salary: 60_000 })).rejects.toMatchObject({
      details: { conflicts: [{ channelId: cash, shortfall: 15_000 }] },
    });
    expect((await monthlyIncome(db, id)).postedSalary).toBe(100_000);
    expect((await channelOverview(db, id)).allocation.allocated).toBe(50_000);
  });

  it("moves salary and split now, rejects another user's receiving channel", async () => {
    const { db, id, bank, cash, split, entries } = await account();
    await split();
    const another = await createUser(db, { name: "Other", language: "ar", salary: 0, payDay: 1 });
    const foreign = await db.createSpendingChannel(another, "Card", "card");
    await expect(changeIncome(db, id, { effective: "current", channelId: foreign.id })).rejects.toThrow();
    await changeIncome(db, id, { effective: "current", channelId: bank });
    expect((await entries())[0]?.spendingChannelId).toBe(bank);
    expect((await db.getRecurringChannelSplit(id, bank))?.destinations[0]?.channelId).toBe(cash);
  });

  it("previews scheduled terms without posting, then changes payday, channel and income exactly once", async () => {
    const { db, id, bank, card, entries } = await account();
    await changeIncome(db, id, { effective: "next", payDay: 1, channelId: bank });
    await expect(replaceSpendingChannels(db, id, ["Card", "Cash"])).rejects.toThrow(/scheduled/);
    const schedule = await changeIncome(db, id, { effective: "next", salary: 120_000 });
    expect(schedule.nextPayday).toBe("2027-01-01");
    const preview = await buildSnapshot(db, id, "2027-01-01", { readOnly: true });
    expect(preview.current.txns[0]).toMatchObject({ amount: 120_000, spendingChannelId: bank });
    await buildSnapshot(db, id, "2027-01-01");
    expect(await entries()).toHaveLength(1);
    on("2027-01-01");
    expect(await monthlyIncome(db, id)).toMatchObject({ pending: null, postedSalary: 120_000, channelId: bank });
    expect((await channelOverview(db, id, today)).incomeReceivingChannelId).toBe(card);
    expect(await entries()).toHaveLength(2);
    expect(previousCycles("2027-01-01", await getUser(db, id), 2)).toEqual([
      { start: "2026-12-25", end: "2026-12-31", lengthDays: 7 },
      { start: "2026-11-25", end: "2026-12-24", lengthDays: 30 },
    ]);
  });

  it("clamps a scheduled 31st to February and keeps an extended transition continuous", async () => {
    const { db, id } = await account();
    on("2027-02-02");
    const scheduled = await changeIncome(db, id, { effective: "next", payDay: 31 });
    expect(scheduled.nextPayday).toBe("2027-02-28");
    expect(userCycle("2027-02-26", await getUser(db, id))).toEqual({
      start: "2027-01-25", end: "2027-02-27", lengthDays: 34,
    });
  });

  it("keeps delayed pay out of spending and confirms the same record even after rollover", async () => {
    const { db, id, entries } = await account();
    await changeIncome(db, id, { effective: "current", delayed: true });
    const original = (await entries())[0]!;
    expect(original.amount).toBe(0);
    await expect(deleteChannelAwareTxn(db, id, original.id)).rejects.toThrow(/Channels/);
    expect((await buildSnapshot(db, id, today)).current.txns[0]?.amount).toBe(0);
    on("2027-01-25");
    expect((await monthlyIncome(db, id)).outstanding).toEqual([{ start: "2026-12-25", amount: 100_000 }]);
    const confirm = { effective: "current", delayed: false, cycleStart: "2026-12-25" } as const;
    expect((await changeIncome(db, id, confirm)).outstanding).toEqual([]);
    await expect(changeIncome(db, id, confirm)).rejects.toThrow(/No delayed/);
    expect(await entries()).toHaveLength(2);
    expect(await db.getTxn(id, original.id)).toMatchObject({ amount: 100_000 });
  });

  it.each([{ salary: -1 }, { salary: 0.1 }, { payDay: 32 }, { channelId: 0 }, {}, { delayed: true, salary: 1 }])(
    "rejects invalid changes %j", fields => {
      expect(incomePatch.safeParse({ effective: "current", ...fields }).success).toBe(false);
    });
});

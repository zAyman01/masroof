import { describe, expect, it, vi } from "vitest";
import { getCategories } from "../db/categories";
import { getDb, migrate, type Db } from "../db/client";
import { createUser, insertTxns, listTxns, updateUser } from "../db/repo";
import { channelOverview, insertChannelTransfer, deleteChannelTransfer, insertChannelAwareTxns, replaceSpendingChannels, readChannelBalances, saveRecurringChannelSplit } from "../services/channel-ledger";
import { askAssistant } from "../services/assistant";
import { handleCreateChannelTransfer, handleListChannelTransfers } from "../routes/channel-transfers/handler";
import { handleChannelOverview } from "../routes/spending-channels/handler";
import type { AgentModel } from "./model";
import { renderAnswer } from "./grounding";
import { TOOLS } from "./tools";

const today = "2027-01-10";
let db: Db;

async function setup() {
  db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 100000, payDay: 1 });
  const other = await createUser(db, { name: "Other", language: "en", salary: 900000, payDay: 1 });
  await replaceSpendingChannels(db, userId, ["Cash", "Bank"]);
  await replaceSpendingChannels(db, other, ["Private"]);
  const channels = await db.listSpendingChannels(userId);
  await updateUser(db, userId, { incomeReceivingChannelId: channels[0]!.id });
  return { userId, other, channels };
}

function run(name: string, userId: number, args: unknown = {}) {
  return TOOLS.find((tool) => tool.name === name)!.run({ db, userId, today, locale: "en" }, args);
}

describe("Channel assistant reads", () => {
  it.each(["web", "telegram"] as const)("matches manual transfer balances and history in %s", async (channel) => {
    const { userId, channels } = await setup();
    const salary = (await getCategories(db, userId)).find((category) => category.key === "salary")!;
    await insertChannelAwareTxns(db, userId, "parity-income", [{ date: today, amount: 100000, type: "income",
      categoryId: salary.id, spendingChannelId: channels[0]!.id, merchantNorm: "salary", note: "", source: "salary" }]);
    const overviewBefore = await handleChannelOverview(userId, db, today);
    expect(overviewBefore.status).toBe(200);
    const created = await handleCreateChannelTransfer(new Request("http://localhost/api/channel-transfers", {
      method: "POST",
      body: JSON.stringify({ date: today, amount: 2500, fromChannelId: channels[0]!.id,
        toChannelId: channels[1]!.id, batchId: "parity", note: "Private note" }),
    }), userId, db);
    expect(created.status).toBe(200);
    const { id } = await created.json() as { id: number };
    const overview = await (await handleChannelOverview(userId, db, today)).json() as {
      channels: Array<{ channelId: number; remaining: number; transfersIn: number; transfersOut: number }>;
    };
    const history = await (await handleListChannelTransfers(userId, db, today)).json() as {
      transfers: Array<{ id: number; date: string; amount: number; fromChannelId: number; toChannelId: number }>;
    };
    expect(history.transfers).toHaveLength(1);
    expect(history.transfers[0]).toMatchObject({ id, date: today, amount: 2500,
      fromChannelId: channels[0]!.id, toChannelId: channels[1]!.id });
    expect(overview.channels.find((row) => row.channelId === channels[0]!.id))
      .toMatchObject({ remaining: 97500, transfersOut: 2500 });
    expect(overview.channels.find((row) => row.channelId === channels[1]!.id))
      .toMatchObject({ remaining: 2500, transfersIn: 2500 });

    let turn = 0;
    const outputs: Record<string, unknown>[] = [];
    const model: AgentModel = {
      async chat(request) {
        if (++turn === 1) return { role: "model", parts: [
          { functionCall: { name: "list_spending_channels", args: {} } },
          { functionCall: { name: "list_channel_transfers", args: {} } },
        ] };
        outputs.push(...request.contents.flatMap((content) => content.parts.flatMap((part) =>
          part.functionResponse ? [part.functionResponse.response!.output as Record<string, unknown>] : [])));
        return { role: "model", parts: [{ text: "Cash has {{t1.channels.a.remaining.amount}}. The transfer was {{t2.transfers.a.amount.amount}}." }] };
      },
      async generateJson() { throw new Error("Unexpected model call"); },
    };
    const answer = await askAssistant({ userId, channel, history: [{ role: "user", text: "Show my balances and transfers." }] },
      { db, getClient: () => model, now: new Date(today + "T10:00:00Z") });
    expect(outputs).toHaveLength(2);
    expect(outputs[0]).toMatchObject({ channels: Object.fromEntries(overview.channels.map((row, index) => [
      String.fromCharCode(97 + index), { id: row.channelId, remaining: { amount: row.remaining },
        transfersIn: { amount: row.transfersIn }, transfersOut: { amount: row.transfersOut } },
    ])) });
    expect(outputs[1]).toMatchObject({ count: 1, transfers: { a: {
      id, date: today, amount: { amount: 2500 }, from: channels[0]!.kindName, to: channels[1]!.kindName, recurring: false,
    } } });
    expect(JSON.stringify(outputs[1])).not.toContain("Private note");
    expect(answer.text).toContain("975 EGP");
    expect(answer.text).toContain("25 EGP");
  });

  it("projects a due income plan without activating it or moving its stored split", async () => {
    const { userId, channels } = await setup();
    const extra = await db.createSpendingChannel(userId, "Savings", "savings");
    await saveRecurringChannelSplit(db, userId, { sourceChannelId: channels[0]!.id, mode: "percentage", destinations: [{ channelId: extra.id, shareBasisPoints: 2500 }] });
    await updateUser(db, userId, { incomePlan: { pending: { start: "2024-12-01", from: "2025-01-01", salary: 200000, channelId: channels[1]!.id } } });
    const profile = await db.getUser(userId);
    const splits = await db.listRecurringChannelSplits(userId);
    const result = await readChannelBalances(db, userId, "2025-01-10", "2025-01-10");
    const splitResult = await run("list_recurring_channel_splits", userId);
    expect(splitResult).toMatchObject({ count: 1, splits: { a: { source: channels[1]!.kindName, destinations: { a: { name: extra.kindName, sharePct: 25 } } } } });
    expect(await db.getUser(userId)).toEqual(profile);
    expect(await db.listRecurringChannelSplits(userId)).toEqual(splits);
    const manual = await channelOverview(db, userId, "2025-01-10", "2025-01-10");
    expect(manual.incomeSplit).toMatchObject({ sourceChannelId: channels[1]!.id });
    expect(result.projection.channels.map((row) => [row.channelId, row.remaining])).toEqual(manual.channels.map((row) => [row.channelId, row.remaining]));
  });

  it.each([false, true])("matches manual balances before salary materialization (existing salary: %s)", async (existing) => {
    const { userId } = await setup();
    if (existing) {
      const salary = (await getCategories(db, userId)).find((category) => category.key === "salary")!;
      await insertTxns(db, userId, "legacy-salary", [{ date: today, amount: 123000, type: "income", categoryId: salary.id, spendingChannelId: null, merchantNorm: "salary", note: "", source: "salary" }]);
    }
    const before = await listTxns(db, userId, "2027-01-01", "2027-01-31");
    const result = await run("list_spending_channels", userId);
    expect(await listTxns(db, userId, "2027-01-01", "2027-01-31")).toEqual(before);
    const manual = await channelOverview(db, userId, today, today);
    expect(result.channels).toMatchObject(Object.fromEntries(manual.channels.map((channel, index) => [
      String.fromCharCode(97 + index), { id: channel.channelId, remaining: { amount: channel.remaining }, income: { amount: channel.incomeReceived }, gameya: { amount: channel.gameyaIn ?? 0 } },
    ])));
    expect(result.totals).toMatchObject({ remaining: { amount: manual.totals.remaining } });
    expect(renderAnswer("{{t1.channels.a.remaining.amount}}", { t1: result }, "en")).toContain("EGP");
  });

  it("separates a Game'ya payout from borrowed money in the balance breakdown", async () => {
    const { userId, channels } = await setup();
    await db.insertGameyaPayout(userId, { planId: 1, date: today, amount: 25000, spendingChannelId: channels[0]!.id, withheldRowId: null, withheldAmount: 0, requestId: "payout" });
    const result = await run("list_spending_channels", userId);
    const manual = await channelOverview(db, userId, today, today);
    expect(manual.channels.find((channel) => channel.channelId === channels[0]!.id)?.gameyaIn).toBe(25000);
    expect(result.channels).toMatchObject({ a: { gameya: { amount: 25000 }, borrowed: { amount: 0 } } });
  });

  it("checks current ownership and re-reads transfers after deletion", async () => {
    const { userId, other, channels } = await setup();
    await channelOverview(db, userId, today, today);
    const transfer = await insertChannelTransfer(db, userId, { date: today, amount: 1000, fromChannelId: channels[0]!.id, toChannelId: channels[1]!.id, batchId: "transfer" });
    expect(await run("list_channel_transfers", userId)).toMatchObject({ count: 1 });
    expect(await run("list_channel_transfers", other)).toMatchObject({ count: 0 });
    await deleteChannelTransfer(db, userId, transfer);
    expect(await run("list_channel_transfers", userId)).toMatchObject({ count: 0 });
    expect(JSON.stringify(await run("list_spending_channels", userId))).not.toContain("Private");
    expect(await run("list_spending_channels", userId, { date: "2027-02-30" })).toHaveProperty("error");
  });

  it("surfaces lookup failures instead of returning zero", async () => {
    const { userId } = await setup();
    const spy = vi.spyOn(db, "listChannelTransfers").mockRejectedValue(new Error("offline"));
    await expect(run("list_channel_transfers", userId)).rejects.toThrow("offline");
    spy.mockRestore();
  });

  it.each(["web", "telegram"] as const)("grounds %s answers from current balances", async (channel) => {
    const { userId } = await setup();
    let turn = 0;
    const model: AgentModel = {
      async chat() {
        return { role: "model", parts: ++turn === 1
          ? [{ functionCall: { name: "list_spending_channels", args: {} } }]
          : [{ text: "Cash has {{t1.channels.a.remaining.amount}}." }] };
      },
      async generateJson() { throw new Error("Unexpected model call"); },
    };
    const result = await askAssistant({ userId, channel, history: [{ role: "user", text: "What is my Cash balance?" }] }, { db, getClient: () => model, now: new Date(today + "T10:00:00Z") });
    expect(result.text).toBe("Cash has 1,000 EGP.");
  });
});

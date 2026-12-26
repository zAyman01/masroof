import { z } from "zod";
import { effectiveIncomeProfile, userCycle } from "../db/income-plan";
import { isRealDate } from "../lib/today";
import { readChannelBalances, readEffectiveChannelProfile } from "../services/channel-ledger";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const page = z.number().int().min(0).max(10000).optional();
const cycleArgs = z.strictObject({ date: z.string().refine(isRealDate).optional(), offset: page });
const pageArgs = z.strictObject({ offset: page });

function keyed<T>(items: T[], offset: number): Record<string, T> {
  return keyItems(items.slice(offset, offset + 20));
}

function keyItems<T>(items: T[]): Record<string, T> {
  const key = (index: number) => {
    let result = "";
    do {
      result = String.fromCharCode(97 + index % 26) + result;
      index = Math.floor(index / 26) - 1;
    } while (index >= 0);
    return result;
  };
  return Object.fromEntries(items.map((item, index) => [key(index), item]));
}

function tool<S extends z.ZodType>(
  name: string, description: string, schema: S, properties: Record<string, unknown>,
  run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>,
): AgentTool {
  return {
    name, description, schema, parameters: { type: "object", properties },
    async run(ctx, args) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return { error: `Invalid arguments for ${name}.`, evidenceIds: [] };
      return run(ctx, parsed.data);
    },
  };
}

const dateProperty = { type: "string", description: "Date in YYYY-MM-DD within the desired pay cycle; defaults to today." };
const offsetProperty = { type: "integer", description: "Number of records to skip." };

export const channelTools: readonly AgentTool[] = [
  tool("list_spending_channels", "Read live spending Channel balances for a pay cycle, including income, expenses, transfers and remaining funds. Amounts are in piasters. Page through channels using offset.", cycleArgs, {
    date: dateProperty, offset: offsetProperty,
  }, async (ctx, { date, offset = 0 }) => {
    const result = await readChannelBalances(ctx.db, ctx.userId, date ?? ctx.today, ctx.today);
    const names = new Map(result.channels.map((channel) => [channel.id, channel]));
    const channels = result.projection.channels.map((row) => ({
      id: row.channelId, name: names.get(row.channelId)?.kindName ?? "", archived: names.get(row.channelId)?.archived ?? false,
      income: { amount: row.incomeReceived }, opening: { amount: row.openingBalance },
      transfersIn: { amount: row.transfersIn }, transfersOut: { amount: row.transfersOut },
      borrowed: { amount: row.borrowedIn }, gameya: { amount: row.gameyaIn ?? 0 }, expenses: { amount: row.expenses },
      remaining: { amount: row.remaining },
    }));
    return {
      cycle: { date: result.cycle.start, end: result.cycle.end }, count: channels.length,
      incomeReceivingChannelId: result.incomeReceivingChannelId,
      allocationConflict: result.allocation.conflict,
      channels: keyed(channels, offset),
      unassigned: { income: { amount: result.projection.unassigned.income }, expenses: { amount: result.projection.unassigned.expenses }, remaining: { amount: result.projection.unassigned.remaining } },
      totals: { income: { amount: result.projection.totalIncome }, expenses: { amount: result.projection.totalExpenses }, remaining: { amount: result.projection.totalRemaining } },
      evidenceIds: [],
    };
  }),
  tool("list_channel_transfers", "Read recorded transfers in a pay cycle, with source and destination Channel names. Amounts are in piasters. Private notes are omitted.", cycleArgs, {
    date: dateProperty, offset: offsetProperty,
  }, async (ctx, { date, offset = 0 }) => {
    const stored = await ctx.db.getUser(ctx.userId);
    if (!stored) throw new Error("Profile unavailable");
    const user = effectiveIncomeProfile(stored, ctx.today);
    const cycle = userCycle(date ?? ctx.today, user);
    const [transfers, channels] = await Promise.all([
      ctx.db.listChannelTransfers(ctx.userId, cycle.start, cycle.end),
      ctx.db.listSpendingChannels(ctx.userId, true),
    ]);
    const names = new Map(channels.map((channel) => [channel.id, channel.kindName]));
    return {
      cycle: { date: cycle.start, end: cycle.end }, count: transfers.length,
      transfers: keyed(transfers.map((transfer) => ({
        id: transfer.id, date: transfer.date, amount: { amount: transfer.amount },
        from: names.get(transfer.fromChannelId) ?? null, to: names.get(transfer.toChannelId) ?? null,
        recurring: transfer.recurringKey !== null,
      })), offset),
      evidenceIds: [],
    };
  }),
  tool("list_recurring_channel_splits", "Read current recurring income split rules and their source and destination Channels.", pageArgs, { offset: offsetProperty }, async (ctx, { offset = 0 }) => {
    const [{ splits }, channels] = await Promise.all([
      readEffectiveChannelProfile(ctx.db, ctx.userId, ctx.today),
      ctx.db.listSpendingChannels(ctx.userId, true),
    ]);
    const names = new Map(channels.map((channel) => [channel.id, channel.kindName]));
    return {
      count: splits.length,
      splits: keyed(splits.map((split) => ({
        sourceChannelId: split.sourceChannelId, source: names.get(split.sourceChannelId) ?? null, mode: split.mode,
        destinations: keyItems(split.destinations.map((destination) => ({
          channelId: destination.channelId, name: names.get(destination.channelId) ?? null,
          ...(destination.shareBasisPoints === undefined ? {} : { sharePct: destination.shareBasisPoints / 100 }),
          ...(destination.flatAmount === undefined ? {} : { amount: { amount: destination.flatAmount } }),
        }))),
      })), offset),
      evidenceIds: [],
    };
  }),
];

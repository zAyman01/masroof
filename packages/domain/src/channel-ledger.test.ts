import { describe, expect, it } from "vitest";
import { findNegativeChannelBalances, projectChannelCycle } from "./channel-ledger";

describe("projectChannelCycle", () => {
  it("reconciles channel, unassigned, income, expense, and transfer totals", () => {
    const projection = projectChannelCycle(
      [1, 2, 3],
      [
        { id: 1, amount: 3000, type: "income", spendingChannelId: 2 },
        { id: 2, amount: 200, type: "expense", spendingChannelId: 1 },
        { id: 3, amount: 400, type: "expense", spendingChannelId: 2 },
        { id: 4, amount: 50, type: "income" },
        { id: 5, amount: 25, type: "expense", spendingChannelId: null },
      ],
      [
        { id: 1, amount: 1000, fromChannelId: 2, toChannelId: 1 },
        { id: 2, amount: 500, fromChannelId: 2, toChannelId: 3 },
      ],
    );

    expect(projection.channels).toEqual([
      { channelId: 1, incomeReceived: 0, transfersIn: 1000, transfersOut: 0, expenses: 200, remaining: 800 },
      { channelId: 2, incomeReceived: 3000, transfersIn: 0, transfersOut: 1500, expenses: 400, remaining: 1100 },
      { channelId: 3, incomeReceived: 0, transfersIn: 500, transfersOut: 0, expenses: 0, remaining: 500 },
    ]);
    expect(projection.unassigned).toEqual({ income: 50, expenses: 25, remaining: 25 });
    expect(projection.totalIncome).toBe(3050);
    expect(projection.totalExpenses).toBe(625);
    expect(projection.totalRemaining).toBe(2425);
    expect(projection.totalRemaining).toBe(sumChannels(projection.channels) + projection.unassigned.remaining);
  });

  it("leaves empty and total-only cycles valid", () => {
    expect(projectChannelCycle([], [{ id: 1, amount: 100, type: "income" }], [])).toMatchObject({
      totalIncome: 100,
      totalRemaining: 100,
      unassigned: { income: 100, expenses: 0, remaining: 100 },
    });
  });
});

describe("findNegativeChannelBalances", () => {
  it("returns shortfall and related records without clamping", () => {
    const conflicts = findNegativeChannelBalances(
      [1, 2],
      [{ id: 4, amount: 300, type: "expense", spendingChannelId: 1 }],
      [{ id: 8, amount: 100, fromChannelId: 1, toChannelId: 2 }],
    );

    expect(conflicts).toEqual([{ channelId: 1, shortfall: 400, transactionIds: [4], transferIds: [8] }]);
  });

  it("checks final Pay Cycle remaining instead of chronological order", () => {
    const transactions = [
      { id: 1, amount: 100, type: "expense", spendingChannelId: 1 },
      { id: 2, amount: 100, type: "income", spendingChannelId: 1 },
    ] as const;

    expect(findNegativeChannelBalances([1], [...transactions], [])).toEqual([]);
  });
});

function sumChannels(channels: Array<{ remaining: number }>): number {
  return channels.reduce((total, channel) => total + channel.remaining, 0);
}

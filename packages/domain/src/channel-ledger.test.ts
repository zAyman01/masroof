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
      { channelId: 1, incomeReceived: 0, openingBalance: 0, transfersIn: 1000, transfersOut: 0, borrowedIn: 0, expenses: 200, remaining: 800 },
      { channelId: 2, incomeReceived: 3000, openingBalance: 0, transfersIn: 0, transfersOut: 1500, borrowedIn: 0, expenses: 400, remaining: 1100 },
      { channelId: 3, incomeReceived: 0, openingBalance: 0, transfersIn: 500, transfersOut: 0, borrowedIn: 0, expenses: 0, remaining: 500 },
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

  it("moves allocated income without changing total income", () => {
    const projection = projectChannelCycle(
      [1, 2, 3],
      [{ id: 1, amount: 18000, type: "income", spendingChannelId: 1 }],
      [],
      [
        { fromChannelId: 1, channelId: 2, amount: 5000 },
        { fromChannelId: 1, channelId: 3, amount: 4000 },
      ],
    );

    expect(projection.channels.map((channel) => channel.incomeReceived)).toEqual([9000, 5000, 4000]);
    expect(projection.totalIncome).toBe(18000);
    expect(projection.channels.map((channel) => channel.remaining)).toEqual([9000, 5000, 4000]);
  });

  it("adds a converted opening balance to the channel without counting it as income", () => {
    const projection = projectChannelCycle(
      [1, 2],
      [{ id: 1, amount: 1000, type: "income", spendingChannelId: 1 }],
      [],
      [],
      [{ channelId: 2, amount: 2000 }],
    );

    expect(projection.channels[1]).toMatchObject({ openingBalance: 2000, incomeReceived: 0, remaining: 2000 });
    expect(projection.totalIncome).toBe(1000);
    expect(projection.totalRemaining).toBe(1000);
  });

  it("adds borrowed money to the channel without counting it as income", () => {
    const projection = projectChannelCycle(
      [1, 2],
      [{ id: 1, amount: 1000, type: "income", spendingChannelId: 1 }],
      [],
      [],
      [],
      [{ id: 7, channelId: 2, amount: 800_000 }],
    );

    expect(projection.channels[1]).toMatchObject({ borrowedIn: 800_000, incomeReceived: 0, remaining: 800_000 });
    // The borrowed money is recorded channel money, but it is not income.
    expect(projection.totalIncome).toBe(1000);
    expect(projection.totalExpenses).toBe(0);
    expect(projection.totalRemaining).toBe(801_000);
  });

  it("never moves more income than the source actually holds", () => {
    const projection = projectChannelCycle(
      [1, 2],
      [{ id: 1, amount: 1000, type: "income", spendingChannelId: 1 }],
      [],
      [{ fromChannelId: 1, channelId: 2, amount: 5000 }],
    );

    expect(projection.channels.map((channel) => channel.remaining)).toEqual([0, 1000]);
    expect(projection.totalIncome).toBe(1000);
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

  it("accepts spending covered by a converted opening balance", () => {
    expect(
      findNegativeChannelBalances([1], [{ id: 3, amount: 900, type: "expense", spendingChannelId: 1 }], [], [], [{ channelId: 1, amount: 1000 }]),
    ).toEqual([]);
  });

  it("accepts spending covered by borrowed money, and refuses it once the money is gone", () => {
    const expense = [{ id: 3, amount: 800_000, type: "expense" as const, spendingChannelId: 1 }];
    expect(
      findNegativeChannelBalances([1], expense, [], [], [], [{ id: 7, channelId: 1, amount: 800_000 }]),
    ).toEqual([]);
    expect(
      findNegativeChannelBalances([1], expense, [], [], [], [{ id: 7, channelId: 1, amount: 799_999 }]),
    ).toEqual([{ channelId: 1, shortfall: 1, transactionIds: [3], transferIds: [] }]);
  });
});

function sumChannels(channels: Array<{ remaining: number }>): number {
  return channels.reduce((total, channel) => total + channel.remaining, 0);
}

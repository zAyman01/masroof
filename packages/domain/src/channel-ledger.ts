export type ChannelLedgerTransaction = {
  id: number;
  amount: number;
  type: "income" | "expense";
  spendingChannelId?: number | null;
};

export type ChannelTransferFlow = {
  id: number;
  amount: number;
  fromChannelId: number;
  toChannelId: number;
};

/** Income moved from the source to a destination by the Income Split rule (never a recorded transfer). */
export type ChannelAllocationFlow = {
  fromChannelId: number;
  channelId: number;
  amount: number;
};

/** A labelled balance converted into a channel (legacy goal savings). Not income, not a transfer. */
export type ChannelOpeningBalance = {
  channelId: number;
  amount: number;
};

/**
 * Money received into a channel for a debt (a Borrowed-Money Receipt).
 *
 * It is a distinct inflow: it raises the channel's recorded money, but it is neither income nor
 * an expense, so it never changes income or expense totals, the Income Split or Safe-to-Spend.
 */
export type ChannelBorrowedInflow = {
  kind?: "gameya" | "statementDebit";
  id: number;
  channelId: number;
  amount: number;
};

export type ChannelProjection = {
  channelId: number;
  incomeReceived: number;
  openingBalance: number;
  transfersIn: number;
  transfersOut: number;
  /** Borrowed money received on this channel: not income, not an expense. */
  borrowedIn: number;
  gameyaIn?: number;
  statementDebit?: number;
  expenses: number;
  remaining: number;
};

export type UnassignedProjection = {
  income: number;
  expenses: number;
  remaining: number;
};

export type ChannelCycleProjection = {
  channels: ChannelProjection[];
  unassigned: UnassignedProjection;
  totalIncome: number;
  totalExpenses: number;
  totalRemaining: number;
};

export type ChannelConflict = {
  channelId: number;
  shortfall: number;
  transactionIds: number[];
  transferIds: number[];
};

function emptyChannel(channelId: number): ChannelProjection {
  return {
    channelId,
    incomeReceived: 0,
    openingBalance: 0,
    transfersIn: 0,
    transfersOut: 0,
    borrowedIn: 0,
    expenses: 0,
    remaining: 0,
  };
}

function finishChannel(channel: ChannelProjection): ChannelProjection {
  return {
    ...channel,
    remaining:
      channel.incomeReceived +
      channel.openingBalance +
      channel.transfersIn +
      channel.borrowedIn + (channel.gameyaIn ?? 0) - (channel.statementDebit ?? 0) -
      channel.transfersOut -
      channel.expenses,
  };
}

export function projectChannelCycle(
  channelIds: number[],
  transactions: ChannelLedgerTransaction[],
  transfers: ChannelTransferFlow[],
  allocations: ChannelAllocationFlow[] = [],
  openings: ChannelOpeningBalance[] = [],
  borrowedInflows: ChannelBorrowedInflow[] = [],
): ChannelCycleProjection {
  const channels = new Map(channelIds.map((id) => [id, emptyChannel(id)]));
  const unassigned: UnassignedProjection = { income: 0, expenses: 0, remaining: 0 };

  for (const transaction of transactions) {
    const channelId = transaction.spendingChannelId ?? null;
    if (channelId === null) {
      if (transaction.type === "income") unassigned.income += transaction.amount;
      else unassigned.expenses += transaction.amount;
      continue;
    }
    const channel = channels.get(channelId);
    if (!channel) throw new Error(`Unknown spending channel: ${channelId}`);
    if (transaction.type === "income") channel.incomeReceived += transaction.amount;
    else channel.expenses += transaction.amount;
  }

  // Allocation moves income between channels; it is not a transfer and never changes total income.
  // The clamp keeps a stale snapshot from inventing negative income.
  for (const allocation of allocations) {
    const from = channels.get(allocation.fromChannelId);
    const to = channels.get(allocation.channelId);
    if (!from || !to) throw new Error(`Unknown spending channel allocation endpoint: ${allocation.channelId}`);
    const moved = Math.min(allocation.amount, Math.max(0, from.incomeReceived));
    from.incomeReceived -= moved;
    to.incomeReceived += moved;
  }

  for (const opening of openings) {
    const channel = channels.get(opening.channelId);
    if (!channel) throw new Error(`Unknown spending channel opening balance: ${opening.channelId}`);
    channel.openingBalance += opening.amount;
  }

  for (const transfer of transfers) {
    const from = channels.get(transfer.fromChannelId);
    const to = channels.get(transfer.toChannelId);
    if (!from || !to) throw new Error(`Unknown spending channel transfer endpoint: ${transfer.id}`);
    from.transfersOut += transfer.amount;
    to.transfersIn += transfer.amount;
  }

  // Borrowed money is recorded channel money, but it is not income: it never joins the income
  // total, the Income Split or Safe-to-Spend.
  for (const inflow of borrowedInflows) {
    const channel = channels.get(inflow.channelId);
    if (!channel) throw new Error(`Unknown spending channel borrowed inflow: ${inflow.id}`);
    if (inflow.kind === "gameya") channel.gameyaIn = (channel.gameyaIn ?? 0) + inflow.amount;
    else if (inflow.kind === "statementDebit") channel.statementDebit = (channel.statementDebit ?? 0) + inflow.amount;
    else channel.borrowedIn += inflow.amount;
  }

  const projectedChannels = [...channels.values()].map(finishChannel);
  unassigned.remaining = unassigned.income - unassigned.expenses;
  const channelIncome = sum(projectedChannels.map((c) => c.incomeReceived));
  const channelExpenses = sum(projectedChannels.map((c) => c.expenses));
  const totalIncome = channelIncome + unassigned.income;
  const totalExpenses = channelExpenses + unassigned.expenses;
  const totalBorrowed = sum(projectedChannels.map((c) => c.borrowedIn + (c.gameyaIn ?? 0) - (c.statementDebit ?? 0)));

  return {
    channels: projectedChannels,
    unassigned,
    totalIncome,
    totalExpenses,
    // The original total, with borrowed money added once: it is recorded channel money, but it is
    // neither income nor an expense, and an opening balance is not part of this total either.
    totalRemaining: totalIncome - totalExpenses + totalBorrowed,
  };
}

export function findNegativeChannelBalances(
  channelIds: number[],
  transactions: ChannelLedgerTransaction[],
  transfers: ChannelTransferFlow[],
  allocations: ChannelAllocationFlow[] = [],
  openings: ChannelOpeningBalance[] = [],
  borrowedInflows: ChannelBorrowedInflow[] = [],
): ChannelConflict[] {
  return projectChannelCycle(channelIds, transactions, transfers, allocations, openings, borrowedInflows)
    .channels.filter((channel) => channel.remaining < 0)
    .map((channel) => conflictFor(channel.channelId, channel.remaining, transactions, transfers));
}

function conflictFor(
  channelId: number,
  remaining: number,
  transactions: ChannelLedgerTransaction[],
  transfers: ChannelTransferFlow[],
): ChannelConflict {
  return {
    channelId,
    shortfall: -remaining,
    transactionIds: transactions.filter((t) => t.spendingChannelId === channelId).map((t) => t.id),
    transferIds: transfers.filter((t) => t.fromChannelId === channelId || t.toChannelId === channelId).map((t) => t.id),
  };
}

function sum(values: number[]): number {
  return values.reduce((total, amount) => total + amount, 0);
}

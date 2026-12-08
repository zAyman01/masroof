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

export type ChannelProjection = {
  channelId: number;
  incomeReceived: number;
  transfersIn: number;
  transfersOut: number;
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
  return { channelId, incomeReceived: 0, transfersIn: 0, transfersOut: 0, expenses: 0, remaining: 0 };
}

function finishChannel(channel: ChannelProjection): ChannelProjection {
  return { ...channel, remaining: channel.incomeReceived + channel.transfersIn - channel.transfersOut - channel.expenses };
}

export function projectChannelCycle(
  channelIds: number[],
  transactions: ChannelLedgerTransaction[],
  transfers: ChannelTransferFlow[],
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

  for (const transfer of transfers) {
    const from = channels.get(transfer.fromChannelId);
    const to = channels.get(transfer.toChannelId);
    if (!from || !to) throw new Error(`Unknown spending channel transfer endpoint: ${transfer.id}`);
    from.transfersOut += transfer.amount;
    to.transfersIn += transfer.amount;
  }

  const projectedChannels = [...channels.values()].map(finishChannel);
  unassigned.remaining = unassigned.income - unassigned.expenses;
  const channelIncome = sum(projectedChannels.map((c) => c.incomeReceived));
  const channelExpenses = sum(projectedChannels.map((c) => c.expenses));
  const totalIncome = channelIncome + unassigned.income;
  const totalExpenses = channelExpenses + unassigned.expenses;

  return {
    channels: projectedChannels,
    unassigned,
    totalIncome,
    totalExpenses,
    totalRemaining: totalIncome - totalExpenses,
  };
}

export function findNegativeChannelBalances(
  channelIds: number[],
  transactions: ChannelLedgerTransaction[],
  transfers: ChannelTransferFlow[],
): ChannelConflict[] {
  return projectChannelCycle(channelIds, transactions, transfers)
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

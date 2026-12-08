export type ChannelSplitMode = "percentage" | "flat_amount";
export type ChannelSplitDestination = { channelId: number; shareBasisPoints?: number; flatAmount?: number };
export type ChannelSplitProposal = {
  transfers: { channelId: number; amount: number }[];
  sourceRetained: number;
  shortfall: number;
};

const TOTAL_BASIS_POINTS = 10_000;

export function buildChannelSplitProposal(input: {
  mode: ChannelSplitMode;
  income: number;
  destinations: ChannelSplitDestination[];
}): ChannelSplitProposal {
  assertPositiveOrZeroInteger(input.income);
  if (input.mode === "percentage") return percentageSplit(input.income, input.destinations);
  return flatSplit(input.income, input.destinations);
}

function percentageSplit(income: number, destinations: ChannelSplitDestination[]): ChannelSplitProposal {
  const shares = destinations.map((destination) => positiveShare(destination.shareBasisPoints));
  if (sum(shares) > TOTAL_BASIS_POINTS) throw new Error("percentage shares exceed 100%");
  const transfers = destinations
    .map((destination, index) => ({ channelId: destination.channelId, amount: Math.floor((income * shares[index]!) / TOTAL_BASIS_POINTS) }))
    .filter((transfer) => transfer.amount > 0);
  return output(income, transfers);
}

function flatSplit(income: number, destinations: ChannelSplitDestination[]): ChannelSplitProposal {
  const transfers = destinations.map((destination) => ({ channelId: destination.channelId, amount: positiveInteger(destination.flatAmount) }));
  return output(income, transfers);
}

function output(income: number, transfers: ChannelSplitProposal["transfers"]): ChannelSplitProposal {
  const allocated = sum(transfers.map((transfer) => transfer.amount));
  return { transfers, sourceRetained: Math.max(0, income - allocated), shortfall: Math.max(0, allocated - income) };
}

function positiveShare(share: number | undefined): number {
  return positiveInteger(share);
}

function positiveInteger(candidate: number | undefined): number {
  if (candidate === undefined || !Number.isInteger(candidate) || candidate <= 0) throw new Error("split share must be a positive integer");
  return candidate;
}

function assertPositiveOrZeroInteger(candidate: number): void {
  if (!Number.isInteger(candidate) || candidate < 0) throw new Error("income must be integer piasters");
}

function sum(amounts: number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0);
}

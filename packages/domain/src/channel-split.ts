export type ChannelSplitMode = "percentage" | "flat_amount";
export type ChannelSplitDestination = { channelId: number; shareBasisPoints?: number; flatAmount?: number };

/** One destination's share of a cycle's income: what the rule asked for, and what was actually applied. */
export type ChannelAllocationShare = { channelId: number; requested: number; applied: number };

export type ChannelAllocation = {
  allocations: ChannelAllocationShare[];
  allocated: number;
  sourceRetained: number;
  /** Flat amounts the cycle could not fund; zero for percentage splits. */
  shortfall: number;
};

const TOTAL_BASIS_POINTS = 10_000;

/**
 * The applied allocation for a cycle. Unlike a proposal, flat amounts larger than the
 * income are applied proportionally instead of being left unfunded, so every configured
 * destination still receives money and the source never goes negative.
 */
export function buildChannelAllocation(input: {
  mode: ChannelSplitMode;
  income: number;
  destinations: ChannelSplitDestination[];
}): ChannelAllocation {
  assertPositiveOrZeroInteger(input.income);
  const shares = input.mode === "percentage" ? percentageShares(input.income, input.destinations) : flatShares(input.income, input.destinations);
  const applied = shares.map((share) => share.applied);
  const allocated = sum(applied);
  const requested = sum(shares.map((share) => share.requested));
  return {
    allocations: shares,
    allocated,
    sourceRetained: input.income - allocated,
    shortfall: Math.max(0, requested - allocated),
  };
}

function percentageShares(income: number, destinations: ChannelSplitDestination[]): ChannelAllocationShare[] {
  const shares = destinations.map((destination) => positiveShare(destination.shareBasisPoints));
  if (sum(shares) > TOTAL_BASIS_POINTS) throw new Error("percentage shares exceed 100%");
  return destinations.map((destination, index) => {
    const amount = Math.floor((income * shares[index]!) / TOTAL_BASIS_POINTS);
    return { channelId: destination.channelId, requested: amount, applied: amount };
  });
}

function flatShares(income: number, destinations: ChannelSplitDestination[]): ChannelAllocationShare[] {
  const requested = destinations.map((destination) => positiveInteger(destination.flatAmount));
  const total = sum(requested);
  if (total <= income) {
    return destinations.map((destination, index) => ({ channelId: destination.channelId, requested: requested[index]!, applied: requested[index]! }));
  }
  // Proportional fallback, floored per destination; the flooring remainder stays in the source.
  return destinations.map((destination, index) => {
    const applied = Math.floor((income * requested[index]!) / total);
    return { channelId: destination.channelId, requested: requested[index]!, applied };
  });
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

import type { Cycle } from "@masroof/domain/types";

/** One Spending Channel's row for the viewed Pay Cycle, as `/api/spending-channels/overview` returns it. */
export type ChannelOverviewRow = {
  channelId: number;
  kindName: string;
  archived: boolean;
  /** Income actually recorded on this channel in the cycle. */
  incomeReceived: number;
  openingBalance: number;
  transfersIn: number;
  transfersOut: number;
  /** Borrowed money received on this channel: recorded money, but not income. */
  borrowedIn: number;
  gameyaIn?: number;
  statementDebit?: number;
  expenses: number;
  remaining: number;
  /** What the Income Split asked for this channel this cycle. */
  requested: number;
  /** What was actually moved by the rule after clamping to the source's income. */
  applied: number;
  mode: "percentage" | "flat_amount" | null;
  /** Goal money already claimed from this channel. */
  goalClaims: number;
};

export type ChannelOverviewTransfer = {
  id: number;
  date: string;
  amount: number;
  fromChannelId: number;
  toChannelId: number;
  note: string;
};

export type ChannelOverviewGoal = {
  id: number;
  name: string;
  target: number;
  saved: number;
  remaining: number;
  deadline: string | null;
  monthlyContribution: number;
  neededPerMonth: number;
  savingsChannelId: number | null;
  savingsChannelName: string | null;
  savingsChannelArchived: boolean;
};

export type ChannelOverview = {
  today: string;
  payCycle: Cycle;
  isCurrent: boolean;
  incomeReceivingChannelId: number | null;
  channels: ChannelOverviewRow[];
  unassigned: { income: number; expenses: number; remaining: number };
  totals: { income: number; expenses: number; remaining: number; borrowedIn: number };
  allocation: { allocated: number; requested: number; sourceRetained: number };
  transfers: ChannelOverviewTransfer[];
  openingEntries: Array<{ id: number; channelId: number; date: string; amount: number; label: string }>;
  unassignedRecords: Array<{ id: number; date: string; amount: number; type: "income" | "expense"; merchantNorm: string; note: string }>;
  incomeSplit: {
    sourceChannelId: number;
    mode: "percentage" | "flat_amount";
    destinations: Array<{ channelId: number; kindName: string; shareBasisPoints?: number; flatAmount?: number }>;
  } | null;
  goals: ChannelOverviewGoal[];
  goalNeed: { totalMonthly: number; monthlyAvailable: number; warning: boolean };
  savings: { channelIds: number[]; actual: number; claimed: number; unattributed: number; spentThisCycle: number };
  cycles: Array<{ start: string; end: string }>;
};

export type ChannelTreeBranch = {
  /** `null` for the retained tip, which is not a channel. */
  channelId: number | null;
  kindName: string;
  amount: number;
  /** The rule's request when it differs from what was applied; null when they match. */
  requested: number | null;
  transfers: ChannelOverviewTransfer[];
};

export type ChannelTreeModel = {
  source: { channelId: number; kindName: string; income: number; transfers: ChannelOverviewTransfer[] };
  branches: ChannelTreeBranch[];
  /** Transfers from a channel that is not a node of this tree (archived or unsplit). */
  otherTransfers: Array<ChannelOverviewTransfer & { fromKindName: string; toKindName: string }>;
};

const kindNameOf = (channels: ChannelOverviewRow[], id: number): string =>
  channels.find((channel) => channel.channelId === id)?.kindName ?? `#${id}`;

/**
 * The Channel Tree: one trunk for the Income Receiving Channel, one branch per split destination
 * (largest applied first), the retained remainder as the last branch on the trunk tip, and manual
 * transfers as offshoots of the channel they leave from.
 */
export function buildChannelTree(overview: ChannelOverview): ChannelTreeModel | null {
  const sourceId = overview.incomeReceivingChannelId;
  if (sourceId === null) return null;
  const source = overview.channels.find((channel) => channel.channelId === sourceId);
  // Allocations already moved the applied share out of the source's income, so the source's
  // incomeReceived is exactly what is retained on it.
  const retained = Math.max(0, source?.incomeReceived ?? 0);

  const destinations = overview.channels
    .filter((channel) => channel.channelId !== sourceId && channel.applied > 0 && !channel.archived)
    .sort((a, b) => b.applied - a.applied || a.channelId - b.channelId);

  const nodeIds = new Set<number>([sourceId, ...destinations.map((channel) => channel.channelId)]);
  const transfersFor = (channelId: number) => overview.transfers.filter((transfer) => transfer.fromChannelId === channelId);

  const branches: ChannelTreeBranch[] = destinations.map((channel) => ({
    channelId: channel.channelId,
    kindName: channel.kindName,
    amount: channel.applied,
    requested: channel.requested !== channel.applied ? channel.requested : null,
    transfers: transfersFor(channel.channelId),
  }));

  if (retained > 0 || branches.length === 0) {
    branches.push({ channelId: null, kindName: "", amount: retained, requested: null, transfers: [] });
  }

  const otherTransfers = overview.transfers
    .filter((transfer) => !nodeIds.has(transfer.fromChannelId))
    .map((transfer) => ({
      ...transfer,
      fromKindName: kindNameOf(overview.channels, transfer.fromChannelId),
      toKindName: kindNameOf(overview.channels, transfer.toChannelId),
    }));

  return {
    source: {
      channelId: sourceId,
      kindName: source?.kindName ?? `#${sourceId}`,
      income: source?.incomeReceived ?? 0,
      transfers: transfersFor(sourceId),
    },
    branches,
    otherTransfers,
  };
}

export type TreeGeometry = {
  width: number;
  height: number;
  trunkX: number;
  trunkTop: number;
  trunkBottom: number;
  rows: Array<{ y: number; tipX: number; labelX: number; path: string }>;
  /** +1 for LTR, -1 for RTL: the direction branches grow from the trunk. */
  sign: 1 | -1;
};

const TREE_WIDTH = 720;
const TREE_TOP = 96;
const TREE_GAP = 84;
const TREE_INSET = 64;
const MIN_BRANCH = 190;
const MAX_BRANCH = 250;

/** Deterministic branch geometry: the trunk runs down the reading-start edge and branches grow outward. */
export function treeGeometry(branchCount: number, direction: "ltr" | "rtl"): TreeGeometry {
  const sign: 1 | -1 = direction === "ltr" ? 1 : -1;
  const trunkX = direction === "ltr" ? TREE_INSET : TREE_WIDTH - TREE_INSET;
  const count = Math.max(branchCount, 1);
  const rows = Array.from({ length: count }, (_, index) => {
    const y = TREE_TOP + index * TREE_GAP;
    // Varying lengths keep it looking drawn by hand rather than a comb.
    const length = MIN_BRANCH + (index % 3) * ((MAX_BRANCH - MIN_BRANCH) / 2);
    const tipX = trunkX + sign * length;
    const control = (offset: number) => trunkX + sign * length * offset;
    const wobble = index % 2 === 0 ? -7 : 7;
    const path = `M ${trunkX} ${y} C ${control(0.35)} ${y + wobble}, ${control(0.7)} ${y - wobble}, ${tipX} ${y}`;
    return { y, tipX, labelX: tipX + sign * 14, path };
  });

  return {
    width: TREE_WIDTH,
    height: TREE_TOP + (count - 1) * TREE_GAP + 112,
    trunkX,
    trunkTop: TREE_TOP - 44,
    trunkBottom: TREE_TOP + (count - 1) * TREE_GAP + 52,
    rows,
    sign,
  };
}

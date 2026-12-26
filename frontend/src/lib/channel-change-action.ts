import { buildChannelAllocation } from "@masroof/domain/channel-split";

type TransferPatch = {
  date?: string; amount?: number; fromChannelId?: number; toChannelId?: number; note?: string; expectedRevision?: number;
};
type SplitMode = "percentage" | "flat_amount";
type SplitValues = { shareBasisPoints?: number; flatAmount?: number };

export type ChannelChangeInput =
  | { operation: "transfer"; date: string; amount: number; fromChannelId: number; toChannelId: number; note?: string }
  | { operation: "edit_transfer"; id: number; patch: TransferPatch }
  | { operation: "delete_transfer" | "restore_transfer"; id: number }
  | { operation: "rename"; id: number; kindName: string }
  | { operation: "replace"; kindNames: string[] }
  | { operation: "setup"; input: { kindNames: string[]; incomeReceivingChannelKindName: string | null;
      incomeSplit: { mode: SplitMode; destinations: Array<{ kindName: string } & SplitValues> } | null } }
  | { operation: "save_split"; input: { sourceChannelId: number; mode: SplitMode;
      destinations: Array<{ channelId: number } & SplitValues> } }
  | { operation: "delete_split"; sourceChannelId: number };

type ChannelSnapshot = {
  channels: { name: string; archived: boolean; remaining: number }[];
  incomeReceivingChannel: string | null;
  splits: { source: string | null; sourceChannelId: number; mode: string; destinations: ({ name: string | null; channelId: number } & SplitValues)[];
    allocation?: { sourceIncome: number; sourceRetained: number; destinations: { name: string | null; requested: number; applied: number }[] } }[];
};
type TransferSnapshot = { date: string; amount: number; from: string; to: string; note: string; revision: number };
export type ChannelChangePreview = {
  date: string; before: ChannelSnapshot; after: ChannelSnapshot;
  transferBefore: TransferSnapshot | null; transferAfter: TransferSnapshot | null;
  otherCycles: { date: string; before: ChannelSnapshot; after: ChannelSnapshot }[];
};
export type ChannelChangeAction = {
  kind: "change_spending_channels"; input: ChannelChangeInput; preview: ChannelChangePreview; previewToken: string;
};

const name = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const integer = (value: unknown): value is number => Number.isSafeInteger(value);
const positive = (value: unknown): value is number => integer(value) && value > 0;
const nonnegative = (value: unknown): value is number => integer(value) && value >= 0;
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function validAllocation(split: ChannelSnapshot["splits"][number]): boolean {
  const allocation = split.allocation;
  if (allocation === undefined) return true;
  if (!allocation || !nonnegative(allocation.sourceIncome) || !nonnegative(allocation.sourceRetained)
    || !Array.isArray(allocation.destinations) || allocation.destinations.length !== split.destinations.length) return false;
  let applied = 0;
  for (const [index, destination] of allocation.destinations.entries()) {
    if (!destination || destination.name !== split.destinations[index]?.name || !nonnegative(destination.requested)
      || !nonnegative(destination.applied) || destination.applied > destination.requested) return false;
    applied += destination.applied;
  }
  return applied + allocation.sourceRetained === allocation.sourceIncome;
}

function matchesCalculatedAllocation(split: ChannelSnapshot["splits"][number]): boolean {
  if (!split.allocation || (split.mode === "percentage"
    && split.destinations.reduce((sum, destination) => sum + (destination.shareBasisPoints ?? 0), 0) > 10000)) return false;
  const expected = buildChannelAllocation({ mode: split.mode === "percentage" ? "percentage" : "flat_amount",
    income: split.allocation.sourceIncome, destinations: split.destinations });
  return split.allocation.destinations.every((destination, index) => destination.requested === expected.allocations[index]?.requested
    && destination.applied === expected.allocations[index]?.applied);
}

function validSnapshot(snapshot: ChannelSnapshot | undefined): boolean {
  return !!snapshot && Array.isArray(snapshot.channels)
    && snapshot.channels.every((channel) => channel && name(channel.name) && typeof channel.archived === "boolean" && integer(channel.remaining))
    && (snapshot.incomeReceivingChannel === null || name(snapshot.incomeReceivingChannel))
    && Array.isArray(snapshot.splits) && snapshot.splits.every((split) => split
      && (split.source === null || name(split.source)) && positive(split.sourceChannelId) && ["percentage", "flat_amount"].includes(split.mode)
      && Array.isArray(split.destinations) && split.destinations.every((destination) => destination
        && positive(destination.channelId) && destination.channelId !== split.sourceChannelId && (destination.name === null || name(destination.name))
        && (split.mode === "percentage" ? positive(destination.shareBasisPoints) && destination.shareBasisPoints <= 10000
          : positive(destination.flatAmount))) && validAllocation(split));
}

function validTransfer(transfer: TransferSnapshot | null | undefined): boolean {
  return transfer === null || (!!transfer && date(transfer.date) && positive(transfer.amount)
    && name(transfer.from) && name(transfer.to) && transfer.from !== transfer.to
    && typeof transfer.note === "string" && positive(transfer.revision));
}

function validSplitInput(input: Extract<ChannelChangeInput, { operation: "save_split" }>["input"]): boolean {
  if (!input || !positive(input.sourceChannelId) || !["percentage", "flat_amount"].includes(input.mode)
    || !Array.isArray(input.destinations) || input.destinations.length === 0) return false;
  const ids = new Set<number>();
  let totalShare = 0;
  for (const destination of input.destinations) {
    if (!destination || !positive(destination.channelId) || destination.channelId === input.sourceChannelId
      || ids.has(destination.channelId)) return false;
    ids.add(destination.channelId);
    if (input.mode === "percentage") {
      if (!positive(destination.shareBasisPoints) || destination.flatAmount !== undefined) return false;
      totalShare += destination.shareBasisPoints;
    } else if (!positive(destination.flatAmount) || destination.shareBasisPoints !== undefined) return false;
  }
  return totalShare <= 10000;
}

function hasReviewedSplit(input: Extract<ChannelChangeInput, { operation: "save_split" }>["input"], snapshot: ChannelSnapshot): boolean {
  return snapshot.splits.some((split) => split.sourceChannelId === input.sourceChannelId && split.mode === input.mode && matchesCalculatedAllocation(split)
    && split.destinations.length === input.destinations.length
    && input.destinations.every((destination) => split.destinations.some((reviewed) => reviewed.channelId === destination.channelId
      && reviewed.shareBasisPoints === destination.shareBasisPoints && reviewed.flatAmount === destination.flatAmount)));
}

/** A restored proposal must retain its reviewed effects and match the requested transfer. */
export function canConfirmChannelChange(action: ChannelChangeAction): boolean {
  const p = action.preview;
  const input = action.input;
  if (!name(action.previewToken) || !input || !p || !date(p.date) || !validSnapshot(p.before) || !validSnapshot(p.after)
    || !validTransfer(p.transferBefore) || !validTransfer(p.transferAfter)
    || !Array.isArray(p.otherCycles) || !p.otherCycles.every((cycle) => cycle && date(cycle.date)
      && validSnapshot(cycle.before) && validSnapshot(cycle.after))) return false;
  switch (input.operation) {
    case "transfer":
      return positive(input.fromChannelId) && positive(input.toChannelId) && input.fromChannelId !== input.toChannelId
        && date(input.date) && positive(input.amount) && p.transferBefore === null
        && p.transferAfter?.date === input.date && p.transferAfter.amount === input.amount;
    case "edit_transfer": return positive(input.id) && !!input.patch && !!p.transferBefore && !!p.transferAfter;
    case "delete_transfer": return positive(input.id) && !!p.transferBefore && p.transferAfter === null;
    case "restore_transfer": return positive(input.id) && p.transferBefore === null && !!p.transferAfter;
    case "rename": return positive(input.id) && name(input.kindName);
    case "replace": return Array.isArray(input.kindNames) && input.kindNames.every(name);
    case "setup": return !!input.input && Array.isArray(input.input.kindNames) && input.input.kindNames.every(name);
    case "save_split": return validSplitInput(input.input) && hasReviewedSplit(input.input, p.after);
    case "delete_split": return positive(input.sourceChannelId)
      && p.before.splits.some((split) => split.sourceChannelId === input.sourceChannelId)
      && !p.after.splits.some((split) => split.sourceChannelId === input.sourceChannelId);
    default: return false;
  }
}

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
  splits: { source: string | null; mode: string; destinations: ({ name: string | null } & SplitValues)[] }[];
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
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function validSnapshot(snapshot: ChannelSnapshot | undefined): boolean {
  return !!snapshot && Array.isArray(snapshot.channels)
    && snapshot.channels.every((channel) => channel && name(channel.name) && typeof channel.archived === "boolean" && integer(channel.remaining))
    && (snapshot.incomeReceivingChannel === null || name(snapshot.incomeReceivingChannel))
    && Array.isArray(snapshot.splits) && snapshot.splits.every((split) => split
      && (split.source === null || name(split.source)) && ["percentage", "flat_amount"].includes(split.mode)
      && Array.isArray(split.destinations) && split.destinations.every((destination) => destination
        && (destination.name === null || name(destination.name))
        && (split.mode === "percentage" ? positive(destination.shareBasisPoints) && destination.shareBasisPoints <= 10000
          : positive(destination.flatAmount))));
}

function validTransfer(transfer: TransferSnapshot | null | undefined): boolean {
  return transfer === null || (!!transfer && date(transfer.date) && positive(transfer.amount)
    && name(transfer.from) && name(transfer.to) && transfer.from !== transfer.to
    && typeof transfer.note === "string" && positive(transfer.revision));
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
    case "save_split": return !!input.input && positive(input.input.sourceChannelId) && Array.isArray(input.input.destinations);
    case "delete_split": return positive(input.sourceChannelId);
    default: return false;
  }
}

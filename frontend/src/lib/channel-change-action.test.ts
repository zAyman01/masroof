import { describe, expect, it } from "vitest";
import { canConfirmChannelChange, type ChannelChangeAction } from "./channel-change-action";

const before = {
  channels: [{ name: "Payroll", archived: false, remaining: 5000 }, { name: "Cash", archived: false, remaining: 0 }],
  incomeReceivingChannel: "Payroll", splits: [],
};
const transfer = { date: "2026-12-26", amount: 1000, from: "Payroll", to: "Cash", note: "", revision: 1 };
const action: ChannelChangeAction = {
  kind: "change_spending_channels",
  input: { operation: "transfer", date: transfer.date, amount: transfer.amount, fromChannelId: 1, toChannelId: 2 },
  preview: { date: transfer.date, before, after: { ...before, channels: [
    { name: "Payroll", archived: false, remaining: 4000 }, { name: "Cash", archived: false, remaining: 1000 },
  ] }, transferBefore: null, transferAfter: transfer, otherCycles: [] },
  previewToken: "token",
};

describe("spending channel review", () => {
  it("accepts a transfer with its reviewed balances and details", () => {
    expect(canConfirmChannelChange(action)).toBe(true);
  });

  it("rejects missing or inconsistent review data", () => {
    for (const changed of [
      { ...action, previewToken: "" },
      { ...action, preview: { ...action.preview, transferAfter: { ...transfer, amount: 2000 } } },
      { ...action, preview: { ...action.preview, transferAfter: null } },
      { ...action, preview: { ...action.preview, otherCycles: [{ date: "2026-02-31", before, after: before }] } },
    ]) expect(canConfirmChannelChange(changed)).toBe(false);
  });

  it("requires complete split details in management reviews", () => {
    const input = { operation: "delete_split" as const, sourceChannelId: 1 };
    const split = { source: "Payroll", sourceChannelId: 1, mode: "percentage", destinations: [{ name: "Cash", channelId: 2, shareBasisPoints: 2500 }] };
    expect(canConfirmChannelChange({ ...action, input, preview: { ...action.preview,
      before: { ...before, splits: [split] }, transferAfter: null } })).toBe(true);
    expect(canConfirmChannelChange({ ...action, input, preview: { ...action.preview,
      before: { ...before, splits: [{ ...split, destinations: [{ name: "Cash", channelId: 2 }] }] }, transferAfter: null } })).toBe(false);
  });

  it("rejects invalid recurring split inputs before confirmation", () => {
    const input = { sourceChannelId: 1, mode: "percentage" as const, destinations: [{ channelId: 2, shareBasisPoints: 2500 }] };
    const split = { source: "Payroll", sourceChannelId: 1, mode: "percentage", destinations: [{ name: "Cash", channelId: 2, shareBasisPoints: 2500 }],
      allocation: { sourceIncome: 5000, sourceRetained: 3750, destinations: [{ name: "Cash", requested: 1250, applied: 1250 }] } };
    const preview = { ...action.preview, after: { ...before, splits: [split] }, transferAfter: null };
    expect(canConfirmChannelChange({ ...action, input: { operation: "save_split", input }, preview })).toBe(true);
    expect(canConfirmChannelChange({ ...action, input: { operation: "save_split", input: { ...input, sourceChannelId: 3 } }, preview })).toBe(false);
    expect(canConfirmChannelChange({ ...action, input: { operation: "save_split", input: { ...input, destinations: [{ channelId: 3, shareBasisPoints: 2500 }] } }, preview })).toBe(false);
    expect(canConfirmChannelChange({ ...action, input: { operation: "save_split", input },
      preview: { ...preview, after: { ...before, splits: [{ ...split, allocation: { ...split.allocation, sourceRetained: 4000 } }] } } })).toBe(false);
    expect(canConfirmChannelChange({ ...action, input: { operation: "save_split", input },
      preview: { ...preview, after: { ...before, splits: [{ ...split, allocation: undefined }] } } })).toBe(false);
    for (const destinations of [[], [{ channelId: 1, shareBasisPoints: 100 }],
      [{ channelId: 2, shareBasisPoints: 7000 }, { channelId: 3, shareBasisPoints: 4000 }],
      [{ channelId: 2, shareBasisPoints: 100 }, { channelId: 2, shareBasisPoints: 100 }],
      [{ channelId: 2, flatAmount: 100 }]]) {
      expect(canConfirmChannelChange({ ...action, input: { operation: "save_split", input: { ...input, destinations } }, preview })).toBe(false);
    }
  });
});

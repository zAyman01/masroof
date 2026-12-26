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
    const split = { source: "Payroll", mode: "percentage", destinations: [{ name: "Cash", shareBasisPoints: 2500 }] };
    expect(canConfirmChannelChange({ ...action, input, preview: { ...action.preview,
      before: { ...before, splits: [split] }, transferAfter: null } })).toBe(true);
    expect(canConfirmChannelChange({ ...action, input, preview: { ...action.preview,
      before: { ...before, splits: [{ ...split, destinations: [{ name: "Cash" }] }] }, transferAfter: null } })).toBe(false);
  });
});

import { formatMoney } from "@masroof/domain/money";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ChannelTree } from "@/components/dashboard/ChannelTree";
import type { Dict } from "@/lib/i18n";

const t = {
  channelTree: "Channel Tree",
  channelIncome: "Income",
  sourceRetained: "Source retained",
  noConfirmedSplits: "No confirmed distribution",
  actualTransfersOnly: "Actual transfers only",
  recurringSplit: "Recurring Channel Split",
  confirm: "Confirm",
  notBankTransfer: "No real bank transfer",
} as unknown as Dict;

const channels = [
  { id: 1, kindName: "Payroll Visa" },
  { id: 2, kindName: "Cash" },
  { id: 3, kindName: "Savings" },
];

describe("ChannelTree", () => {
  it("renders one confirmed income source, destination branches, and source retained", () => {
    const html = renderToString(
      createElement(ChannelTree, {
        t,
        lang: "en",
        channels,
        incomeReceivingChannelId: 1,
        sourceRetained: 500,
        transfers: [
          { id: 1, amount: 300, fromChannelId: 1, toChannelId: 2 },
          { id: 2, amount: 200, fromChannelId: 1, toChannelId: 3 },
        ],
      }),
    );

    expect(html).toContain("Payroll Visa");
    expect(html).toContain("Cash");
    expect(html).toContain("Savings");
    expect(html).toContain("Source retained");
    expect(html).toContain(formatMoney(500, "en"));
    expect(html).toContain("No real bank transfer");
  });

  it("renders transfers from non-source channels alongside income-source branches", () => {
    const html = renderToString(
      createElement(ChannelTree, {
        t,
        lang: "en",
        channels,
        incomeReceivingChannelId: 1,
        sourceRetained: 0,
        transfers: [
          { id: 1, amount: 300, fromChannelId: 1, toChannelId: 2 },
          { id: 2, amount: 100, fromChannelId: 3, toChannelId: 1 },
        ],
      }),
    );

    expect(html).toContain("Savings");
    expect(html).toContain(formatMoney(100, "en"));
    expect(html).toContain(formatMoney(300, "en"));
  });

  it("renders an empty confirmed-distribution state without inventing branches", () => {
    const html = renderToString(createElement(ChannelTree, { t, lang: "en", channels, incomeReceivingChannelId: null, sourceRetained: 0, transfers: [] }));
    expect(html).toContain("No confirmed distribution");
    expect(html).not.toContain("Cash");
  });
});

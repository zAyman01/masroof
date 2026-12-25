import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ChannelTree } from "@/components/dashboard/ChannelTree";
import { buildChannelTree, treeGeometry, type ChannelOverview } from "@/lib/channels";
import { dict, type Dict } from "@/lib/i18n";
import { CycleIncomeSummary } from "@/components/channels/CycleIncomeSummary";
import { ChannelReport } from "@/components/channels/ChannelReport";
import { MonthlyIncomePanel } from "@/components/channels/MonthlyIncomePanel";
import { Provider } from "react-redux";
import { makeStore } from "@/store";
import { incomeApi } from "@/store/income";

const t = {
  channelTree: "Channel Tree",
  channelTreeHint: "One source feeds every channel.",
  channelTreeLabel: "Channel tree",
  channelIncome: "Income",
  sourceRetained: "Source retained",
  noIncomeSourceYet: "Set your Income Receiving Channel",
  otherTransfers: "Other transfers",
  transferOffshoot: "transfer",
  requestedAmount: "requested",
  treeNotes: "Solid line = the source.",
} as unknown as Dict;

const overview: ChannelOverview = {
  today: "2026-12-14",
  payCycle: { start: "2026-12-01", end: "2026-12-31", lengthDays: 31 },
  isCurrent: true,
  incomeReceivingChannelId: 1,
  channels: [
    { channelId: 1, kindName: "Payroll Visa", archived: false, incomeReceived: 500, openingBalance: 0, transfersIn: 0, transfersOut: 0, borrowedIn: 0, expenses: 0, remaining: 500, requested: 0, applied: 0, mode: null, goalClaims: 0 },
    { channelId: 2, kindName: "Cash", archived: false, incomeReceived: 0, openingBalance: 0, transfersIn: 300, transfersOut: 0, borrowedIn: 0, expenses: 0, remaining: 300, requested: 300, applied: 300, mode: "percentage", goalClaims: 0 },
    { channelId: 3, kindName: "Savings", archived: false, incomeReceived: 0, openingBalance: 0, transfersIn: 200, transfersOut: 0, borrowedIn: 0, expenses: 0, remaining: 200, requested: 250, applied: 200, mode: "percentage", goalClaims: 0 },
  ],
  unassigned: { income: 0, expenses: 0, remaining: 0 },
  totals: { income: 1000, expenses: 0, remaining: 1000, borrowedIn: 0 },
  allocation: { salary: 1000, delayed: false, allocated: 500, requested: 550, sourceRetained: 500 },
  transfers: [
    { id: 1, date: "2026-12-02", amount: 300, fromChannelId: 1, toChannelId: 2, note: "" },
    { id: 2, date: "2026-12-03", amount: 50, fromChannelId: 3, toChannelId: 1, note: "" },
  ],
  openingEntries: [],
  unassignedRecords: [],
  incomeSplit: null,
  goals: [],
  goalNeed: { totalMonthly: 0, monthlyAvailable: 0, warning: false },
  savings: { channelIds: [], actual: 0, claimed: 0, unattributed: 0, spentThisCycle: 0 },
  cycles: [{ start: "2026-12-01", end: "2026-12-31" }],
};

describe("monthly income", () => {
  it("keeps extra deposits on the payroll card outside the split and includes them in the report", () => {
    const mixed = {
      ...overview,
      channels: overview.channels.map((row) => row.channelId === 1 ? { ...row, incomeReceived: 700, remaining: 700 } : row),
      totals: { ...overview.totals, income: 1200, remaining: 1200 },
    };
    const tree = buildChannelTree(mixed)!;
    expect(tree.source.income).toBe(1000);
    expect(tree.branches.at(-1)?.amount).toBe(500);
    const props = { overview: mixed, lang: "en", t: dict("en") } as const;
    const summary = renderToString(createElement(CycleIncomeSummary, props));
    expect(summary).toContain("10 EGP");
    expect(summary).toContain("2 EGP");
    expect(summary).toContain("12 EGP");
    const report = renderToString(createElement(ChannelReport, props));
    expect(report).toContain("7 EGP");
  });

  it("shows outstanding pay from earlier cycles in both languages", async () => {
    const store = makeStore();
    await store.dispatch(incomeApi.util.upsertQueryData("cycleIncome", undefined, {
      salary: 1000, postedSalary: 0, delayed: true, delayedAmount: 1000,
      outstanding: [{ start: "2026-11-01", amount: 2000 }],
      payDay: 1, channelId: 1, nextPayday: "2027-01-01", pending: null, allocationConflict: false,
    }));
    const providerProps = { store, children: null };
    for (const lang of ["en", "ar"] as const) {
      const labels = dict(lang);
      const panel = createElement(MonthlyIncomePanel, { t: labels, lang, overview });
      const html = renderToString(createElement(Provider, providerProps, panel));
      expect(html).toContain(labels.incomeDelayed);
      expect(html).toContain(lang === "ar" ? "٢٠٢٦-١١-٠١" : "2026-11-01");
      expect(html).not.toContain(labels.incomeDelay + "<");
    }
    store.dispatch(incomeApi.util.resetApiState());
  });
});

describe("buildChannelTree", () => {

  it("roots one source, orders branches by applied amount, and keeps the remainder on the tip", () => {
    const tree = buildChannelTree(overview)!;

    expect(tree.source).toMatchObject({ channelId: 1, kindName: "Payroll Visa", income: 1000 });
    expect(tree.branches.map((branch) => [branch.kindName, branch.amount])).toEqual([
      ["Cash", 300],
      ["Savings", 200],
      ["", 500],
    ]);
    expect(tree.branches.at(-1)).toMatchObject({ channelId: null, amount: 500 });
  });

  it("shows the requested amount only when the cycle could not fund it", () => {
    const tree = buildChannelTree(overview)!;
    const byName = new Map(tree.branches.map((branch) => [branch.kindName, branch]));
    expect(byName.get("Cash")?.requested).toBeNull();
    expect(byName.get("Savings")?.requested).toBe(250);
  });

  it("nests manual transfers under their from-channel and labels the rest", () => {
    const tree = buildChannelTree(overview)!;
    expect(tree.source.transfers).toMatchObject([{ id: 1, amount: 300 }]);
    expect(tree.branches.find((branch) => branch.kindName === "Savings")?.transfers).toMatchObject([{ id: 2, amount: 50 }]);
    expect(tree.otherTransfers).toEqual([]);
  });

  it("groups transfers whose from-channel is not in the split", () => {
    const tree = buildChannelTree({
      ...overview,
      channels: overview.channels.map((channel) =>
        channel.channelId === 3 ? { ...channel, applied: 0, requested: 0, archived: true } : channel,
      ),
    })!;
    expect(tree.branches.some((branch) => branch.channelId === 3)).toBe(false);
    expect(tree.otherTransfers).toMatchObject([{ id: 2, fromKindName: "Savings" }]);
  });

  it("has no tree without an Income Receiving Channel", () => {
    expect(buildChannelTree({ ...overview, incomeReceivingChannelId: null })).toBeNull();
  });
});

describe("treeGeometry", () => {
  it("grows branches to the right in LTR and mirrors them in RTL", () => {
    const ltr = treeGeometry(2, "ltr");
    const rtl = treeGeometry(2, "rtl");
    expect(ltr.sign).toBe(1);
    expect(rtl.sign).toBe(-1);
    expect(ltr.trunkX).toBeLessThan(ltr.rows[0]!.tipX);
    expect(rtl.trunkX).toBeGreaterThan(rtl.rows[0]!.tipX);
    expect(rtl.rows[0]!.labelX).toBeLessThan(rtl.rows[0]!.tipX);
  });

  it("keeps every branch inside the drawing area", () => {
    const geometry = treeGeometry(6, "rtl");
    for (const row of geometry.rows) {
      expect(row.tipX).toBeGreaterThan(0);
      expect(row.tipX).toBeLessThan(geometry.width);
      expect(row.y).toBeLessThan(geometry.height);
    }
  });
});

describe("ChannelTree", () => {
  it("renders the source, branches, retained tip, and the requested-amount note", () => {
    const html = renderToString(createElement(ChannelTree, { t, lang: "en", overview }));
    expect(html).toContain("Payroll Visa");
    expect(html).toContain("Cash");
    expect(html).toContain("Savings");
    expect(html).toContain("Source retained");
    expect(html).toContain("requested");
    expect(html).toContain("Solid line = the source.");
    expect(html).toContain("<svg");
  });

  it("asks for an income source instead of inventing a root", () => {
    const html = renderToString(createElement(ChannelTree, { t, lang: "en", overview: { ...overview, incomeReceivingChannelId: null } }));
    expect(html).toContain("Set your Income Receiving Channel");
    expect(html).not.toContain("<svg");
  });
});

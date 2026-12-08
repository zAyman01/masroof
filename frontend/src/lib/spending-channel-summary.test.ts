import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { channelFilterValue, metricValue, SpendingChannelSummaryCard, type SummaryRow } from "@/components/dashboard/SpendingChannelSummaryCard";
import type { Dict } from "@/lib/i18n";

const row: SummaryRow = { key: "1", name: "Cash", income: 100, spending: 30, remaining: 70, transfers: 20 };
const unassignedRow: SummaryRow = { key: "unassigned", name: "Unassigned", income: 50, spending: 10, remaining: 40, transfers: 0, unassigned: true };

describe("SpendingChannelSummaryCard helpers", () => {
  it("renders no card when no spending channels exist", () => {
    const html = renderToString(createElement(SpendingChannelSummaryCard, { t: {} as Dict, lang: "en", today: "2026-12-09" }));
    expect(html).toBe("");
  });

  it("selects numeric, unassigned, and all channel filters", () => {
    expect(channelFilterValue("all")).toBe("all");
    expect(channelFilterValue("unassigned")).toBe("unassigned");
    expect(channelFilterValue("12")).toBe(12);
  });

  it("returns requested metrics for channel + unassigned rows", () => {
    expect(metricValue(row, "income")).toBe(100);
    expect(metricValue(row, "spending")).toBe(30);
    expect(metricValue(row, "remaining")).toBe(70);
    expect(metricValue(row, "transfers")).toBe(20);
    expect(metricValue(unassignedRow, "income")).toBe(50);
    expect(metricValue(unassignedRow, "transfers")).toBe(0);
  });
});

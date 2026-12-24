import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dict } from "@/lib/i18n";
import DashboardPage from "./page";

const { dashboard, insights } = vi.hoisted(() => ({ dashboard: vi.fn(), insights: vi.fn() }));
vi.mock("@/lib/use-dict", () => ({ useLang: () => "ar" }));
vi.mock("@/lib/use-profile", () => ({ useRequireProfile: () => ({ id: 1, name: "مريم" }) }));
vi.mock("@/store/api", () => ({ useDashboardQuery: dashboard, useInsightsQuery: insights }));
vi.mock("@/components/dashboard/DashboardView", () => ({ DashboardView: ({ name }: { name: string }) => name }));

const t = dict("ar");
const failed = { isError: true, refetch: vi.fn() };

describe("dashboard requests", () => {
  it("identifies both server failures and offers a retry in Arabic", () => {
    dashboard.mockReturnValue(failed);
    insights.mockReturnValue(failed);
    const html = renderToStaticMarkup(createElement(DashboardPage));
    expect(html).toContain('role="alert"');
    expect(html).toContain(t.navHome);
    expect(html).toContain(t.navInsights);
    expect(html).toContain(t.retry);
  });

  it("keeps the dashboard usable while insights are unavailable", () => {
    dashboard.mockReturnValue({ isError: false, currentData: {} });
    insights.mockReturnValue(failed);
    const html = renderToStaticMarkup(createElement(DashboardPage));
    expect(html).toContain("مريم");
    expect(html).toContain(t.navInsights);
    expect(html).not.toContain(t.navHome);
  });
});

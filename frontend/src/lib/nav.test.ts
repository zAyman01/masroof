import { describe, expect, it } from "vitest";
import { isActive, SIDEBAR_ITEMS, TAB_ITEMS } from "./nav";

describe("nav", () => {
  it("has exactly four tabs: home, ask (the only primary), insights, goals", () => {
    expect(TAB_ITEMS.map((i) => i.href)).toEqual(["/dashboard", "/ask", "/insights", "/goals"]);
    expect(TAB_ITEMS.filter((i) => i.primary).map((i) => i.href)).toEqual(["/ask"]);
  });
  it("sidebar has every tab plus ledger and settings", () => {
    const hrefs = SIDEBAR_ITEMS.map((i) => i.href);
    for (const t of TAB_ITEMS) expect(hrefs).toContain(t.href);
    expect(hrefs).toContain("/ledger");
    expect(hrefs).toContain("/setup");
  });
  it("isActive matches the path or a child, never a sibling prefix", () => {
    expect(isActive("/ledger/2", "/ledger")).toBe(true);
    expect(isActive("/dashboard", "/dashboard")).toBe(true);
    expect(isActive("/dashboardx", "/dashboard")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { isActive, navDirection, navigationItems, SIDEBAR_ITEMS, TAB_ITEMS } from "./nav";

describe("nav", () => {
  it("has five tabs with ask (the only primary) in the centre", () => {
    expect(TAB_ITEMS.map((i) => i.href)).toEqual(["/dashboard", "/ledger", "/ask", "/insights", "/goals"]);
    expect(TAB_ITEMS[2].primary).toBe(true);
    expect(TAB_ITEMS.filter((i) => i.primary).map((i) => i.href)).toEqual(["/ask"]);
  });
  it("sidebar has every tab plus ledger and settings", () => {
    const hrefs = SIDEBAR_ITEMS.map((i) => i.href);
    for (const t of TAB_ITEMS) expect(hrefs).toContain(t.href);
    expect(hrefs).toContain("/ledger");
    expect(hrefs).toContain("/setup");
  });
  it("adds Channels only when spending channels exist, before settings", () => {
    expect(navigationItems(false).map((i) => i.href)).not.toContain("/channels");
    const withChannels = navigationItems(true).map((i) => i.href);
    expect(withChannels).toContain("/channels");
    expect(withChannels.indexOf("/channels")).toBe(withChannels.indexOf("/setup") - 1);
  });
  it("isActive matches the path or a child, never a sibling prefix", () => {
    expect(isActive("/ledger/2", "/ledger")).toBe(true);
    expect(isActive("/dashboard", "/dashboard")).toBe(true);
    expect(isActive("/dashboardx", "/dashboard")).toBe(false);
  });
});

describe("navDirection", () => {
  it("turns forward to a later nav item and back to an earlier one", () => {
    expect(navDirection("/dashboard", "/insights")).toBe("turn-forward");
    expect(navDirection("/insights", "/dashboard")).toBe("turn-back");
    expect(navDirection("/goals", "/setup")).toBe("turn-forward");
  });
  it("does not turn within the same item", () => {
    expect(navDirection("/dashboard", "/dashboard")).toBeNull();
    expect(navDirection("/ledger/2", "/ledger")).toBeNull();
  });
  it("ignores query strings and hashes when matching items", () => {
    expect(navDirection("/ledger?x=1", "/dashboard")).toBe("turn-back");
    expect(navDirection("/dashboard", "/ledger#top")).toBe("turn-forward");
  });
  it("does not turn when either path is not a nav item", () => {
    expect(navDirection("/dashboard", "/login")).toBeNull();
    expect(navDirection("/", "/dashboard")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { isActive, navDirection, navigationItems, TAB_ITEMS } from "./nav";

describe("navigation", () => {
  it("keeps five tabs with Ask raised in the centre", () => {
    expect(TAB_ITEMS.map((i) => i.href)).toEqual(["/dashboard", "/ledger", "/ask", "/channels", "/goals"]);
    expect(TAB_ITEMS[2].primary).toBe(true);
    expect(TAB_ITEMS.filter((i) => i.primary).map((i) => i.href)).toEqual(["/ask"]);
  });

  it("has a desktop sidebar with every tab plus the Daftar, insights and settings", () => {
    expect(navigationItems().map((i) => i.href)).toEqual([...TAB_ITEMS.map((i) => i.href), "/daftar", "/insights", "/settings"]);
  });

  it("matches a tab on its own path and its descendants", () => {
    expect(isActive("/ledger", "/ledger")).toBe(true);
    expect(isActive("/ledger/2026/1", "/ledger")).toBe(true);
    expect(isActive("/ledgerx", "/ledger")).toBe(false);
    expect(isActive("/dashboard", "/ledger")).toBe(false);
  });
});

describe("navDirection", () => {
  it("turns forward and back along the sidebar order", () => {
    expect(navDirection("/dashboard", "/insights")).toBe("turn-forward");
    expect(navDirection("/insights", "/dashboard")).toBe("turn-back");
    expect(navDirection("/goals", "/settings")).toBe("turn-forward");
  });

  it("does not turn within one item", () => {
    expect(navDirection("/dashboard", "/dashboard")).toBeNull();
    expect(navDirection("/ledger/2", "/ledger")).toBeNull();
  });

  it("ignores query strings and hashes", () => {
    expect(navDirection("/ledger?x=1", "/dashboard")).toBe("turn-back");
    expect(navDirection("/dashboard", "/ledger#top")).toBe("turn-forward");
  });

  it("does not turn off the nav", () => {
    expect(navDirection("/dashboard", "/login")).toBeNull();
    expect(navDirection("/", "/dashboard")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { todayCairo } from "./today";

describe("todayCairo", () => {
  it("uses Cairo local date, not UTC", () => {
    // 2026-03-15 23:30 UTC is already 2026-03-16 in Cairo (UTC+2).
    expect(todayCairo(new Date(Date.UTC(2026, 2, 15, 23, 30)))).toBe("2026-03-16");
    expect(todayCairo(new Date(Date.UTC(2026, 2, 15, 12, 0)))).toBe("2026-03-15");
  });
  it("returns YYYY-MM-DD", () => {
    expect(todayCairo()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

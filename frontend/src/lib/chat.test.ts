import { describe, expect, it } from "vitest";
import { HAND_MAX, isHandwritten } from "./chat";

describe("isHandwritten", () => {
  it("writes short one-line messages by hand", () => {
    expect(isHandwritten("دفعت ٢٥٠ بنزين")).toBe(true);
    expect(isHandwritten("x".repeat(HAND_MAX))).toBe(true);
  });
  it("types long or multi-line messages", () => {
    expect(isHandwritten("x".repeat(HAND_MAX + 1))).toBe(false);
    expect(isHandwritten("first line\nsecond line")).toBe(false);
  });
  it("measures the trimmed text", () => {
    expect(isHandwritten(`  ${"x".repeat(HAND_MAX)}  `)).toBe(true);
  });
});

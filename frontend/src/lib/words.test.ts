import { describe, expect, it } from "vitest";
import { litCount } from "./words";

describe("litCount", () => {
  it("lights words in proportion to scroll progress", () => {
    expect(litCount(0.5, 10)).toBe(5);
    expect(litCount(0, 10)).toBe(0);
    expect(litCount(1, 10)).toBe(10);
  });
  it("clamps progress outside 0..1", () => {
    expect(litCount(-1, 10)).toBe(0);
    expect(litCount(2, 10)).toBe(10);
  });
  it("rounds to whole words", () => {
    expect(litCount(0.34, 7)).toBe(2);
  });
});

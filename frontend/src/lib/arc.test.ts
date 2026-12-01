import { describe, expect, it } from "vitest";
import { arcPath } from "./arc";

describe("arcPath", () => {
  it("is empty at zero (and below)", () => {
    expect(arcPath(0, 28, 36, 36)).toBe("");
    expect(arcPath(-5, 28, 36, 36)).toBe("");
  });
  it("draws a quarter clockwise from the top", () => {
    expect(arcPath(25, 28, 36, 36)).toBe("M36 8 A28 28 0 0 1 64 36");
  });
  it("uses the large arc past half", () => {
    expect(arcPath(75, 28, 36, 36)).toBe("M36 8 A28 28 0 1 1 8 36");
  });
  it("closes a full circle at 100 and caps above it", () => {
    const full = "M36 8 A28 28 0 1 1 36 64 A28 28 0 1 1 36 8";
    expect(arcPath(100, 28, 36, 36)).toBe(full);
    expect(arcPath(140, 28, 36, 36)).toBe(full);
  });
});

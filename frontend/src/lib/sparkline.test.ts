import { describe, expect, it } from "vitest";
import { sparkPoints } from "./sparkline";

describe("sparkPoints", () => {
  it("scales values into a 100x32 box, highest value at the top", () => {
    expect(sparkPoints([0, 10])).toBe("0,32 100,0");
    expect(sparkPoints([10, 0])).toBe("0,0 100,32");
  });
  it("draws a flat series mid-height", () => {
    expect(sparkPoints([5, 5, 5])).toBe("0,16 50,16 100,16");
  });
  it("needs two points", () => {
    expect(sparkPoints([])).toBe("");
    expect(sparkPoints([3])).toBe("");
  });
});

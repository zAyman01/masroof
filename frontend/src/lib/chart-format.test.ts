import { describe, expect, it } from "vitest";
import { compactMoney, fill } from "./chart-format";

describe("compactMoney", () => {
  it("abbreviates thousands and millions of EGP in English", () => {
    expect(compactMoney(1_250_000, "en")).toBe("12.5K");
    expect(compactMoney(1_200_000, "en")).toBe("12K");
    expect(compactMoney(250_000_000, "en")).toBe("2.5M");
    expect(compactMoney(60_000, "en")).toBe("600");
    expect(compactMoney(0, "en")).toBe("0");
  });
  it("uses Arabic digits and words in Arabic, never a Latin digit", () => {
    const s = compactMoney(1_250_000, "ar");
    expect(s).not.toMatch(/[0-9]/);
    expect(s).toMatch(/[٠-٩]/);
    expect(compactMoney(0, "ar")).toBe("٠");
  });
  it("never leaks a float artefact", () => {
    expect(compactMoney(1_110_000, "en")).toBe("11.1K");
  });
});

describe("fill", () => {
  it("replaces {name} placeholders and leaves unknown ones", () => {
    expect(fill("Day {day} of {n}", { day: "3", n: "30" })).toBe("Day 3 of 30");
    expect(fill("{x}", {})).toBe("{x}");
  });
});

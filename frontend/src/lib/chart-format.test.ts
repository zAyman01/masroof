import { describe, expect, it } from "vitest";
import { compactMoney } from "./chart-format";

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

describe("compactMoney units", () => {
  it("carries a value that rounds up into the next unit", () => {
    expect(compactMoney(99_999_500, "en")).toBe("1M");
    expect(compactMoney(99_995_000, "en")).toBe("1M");
    expect(compactMoney(99_900_000, "en")).toBe("999K");
    expect(compactMoney(99_999, "en")).toBe("1K");
  });
  it("goes up to billions", () => {
    expect(compactMoney(120_000_000_000, "en")).toBe("1.2B");
    expect(compactMoney(120_000_000_000, "ar")).toBe("١٫٢ مليار");
    expect(compactMoney(-250_000_000, "en")).toBe("-2.5M");
  });
});

describe("fitMoney", () => {
  it("keeps the exact figure below the threshold and compacts above it", async () => {
    const { fitMoney } = await import("./chart-format");
    expect(fitMoney(9_999_900, "en")).toBe("99,999 EGP");
    expect(fitMoney(125_000_000, "en")).toBe("1.3M EGP");
    expect(fitMoney(125_000_000, "ar")).toBe("١٫٣ مليون ج.م");
    expect(fitMoney(500_000, "en", 1000)).toBe("5K EGP");
  });
});

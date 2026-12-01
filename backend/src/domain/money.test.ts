import { describe, expect, it } from "vitest";
import { divRoundHalfUp, formatMoney, toPiasters } from "./money";

describe("toPiasters", () => {
  it("parses whole and fractional EGP", async () => {
    expect(toPiasters("250")).toBe(25000);
    expect(toPiasters("12.5")).toBe(1250);
    expect(toPiasters("12.05")).toBe(1205);
    expect(toPiasters("0")).toBe(0);
    expect(toPiasters(12.5)).toBe(1250);
    expect(toPiasters(250)).toBe(25000);
  });
  it("is exact where float math is not", async () => {
    expect(toPiasters("0.29")).toBe(29);
    expect(toPiasters("1.15")).toBe(115);
    expect(toPiasters(19.99)).toBe(1999);
  });
  it("accepts Arabic-Indic digits and separators", async () => {
    expect(toPiasters("٢٥٠")).toBe(25000);
    expect(toPiasters("١٬٢٥٠")).toBe(125000);
    expect(toPiasters("١٢٫٥")).toBe(1250);
    expect(toPiasters("1,250")).toBe(125000);
    expect(toPiasters("1,250.75")).toBe(125075);
  });
  it("trims whitespace", async () => {
    expect(toPiasters("  250 ")).toBe(25000);
  });
  it("rejects invalid input", async () => {
    expect(() => toPiasters("")).toThrow();
    expect(() => toPiasters("abc")).toThrow();
    expect(() => toPiasters("12abc")).toThrow();
    expect(() => toPiasters("-5")).toThrow();
    expect(() => toPiasters(-5)).toThrow();
    expect(() => toPiasters("1.234")).toThrow();
    expect(() => toPiasters(0.001)).toThrow();
    expect(() => toPiasters("1.2.3")).toThrow();
    expect(() => toPiasters(".5")).toThrow();
    expect(() => toPiasters("5.")).toThrow();
    expect(() => toPiasters(NaN)).toThrow();
    expect(() => toPiasters(Infinity)).toThrow();
  });
});

describe("divRoundHalfUp", () => {
  it("rounds half up", async () => {
    expect(divRoundHalfUp(5, 2)).toBe(3);
    expect(divRoundHalfUp(7, 3)).toBe(2);
    expect(divRoundHalfUp(4, 2)).toBe(2);
    expect(divRoundHalfUp(1, 3)).toBe(0);
    expect(divRoundHalfUp(0, 5)).toBe(0);
    expect(divRoundHalfUp(15, 10)).toBe(2);
    expect(divRoundHalfUp(14, 10)).toBe(1);
  });
  it("throws on b <= 0 or a < 0", async () => {
    expect(() => divRoundHalfUp(5, 0)).toThrow();
    expect(() => divRoundHalfUp(5, -1)).toThrow();
    expect(() => divRoundHalfUp(-5, 2)).toThrow();
  });
  it("throws on non-integer or non-finite input", async () => {
    expect(() => divRoundHalfUp(1.5, 2)).toThrow();
    expect(() => divRoundHalfUp(5, NaN)).toThrow();
  });
});

describe("formatMoney", () => {
  it("formats English with Latin digits", async () => {
    expect(formatMoney(60000, "en")).toBe("600 EGP");
    expect(formatMoney(12345, "en")).toBe("123.45 EGP");
    expect(formatMoney(1250, "en")).toBe("12.50 EGP");
    expect(formatMoney(5, "en")).toBe("0.05 EGP");
    expect(formatMoney(0, "en")).toBe("0 EGP");
  });
  it("formats Arabic with Arabic-Indic digits", async () => {
    expect(formatMoney(60000, "ar")).toBe("٦٠٠ ج.م");
    expect(formatMoney(12345, "ar")).toBe("١٢٣٫٤٥ ج.م");
    expect(formatMoney(0, "ar")).toBe("٠ ج.م");
  });
  it("groups thousands (en comma, ar Arabic thousands separator)", async () => {
    expect(formatMoney(100000, "en")).toBe("1,000 EGP");
    expect(formatMoney(123456789, "en")).toBe("1,234,567.89 EGP");
    expect(formatMoney(100000, "ar")).toBe("١٬٠٠٠ ج.م");
    expect(formatMoney(123456789, "ar")).toBe("١٬٢٣٤٬٥٦٧٫٨٩ ج.م");
  });
  it("prefixes negatives with a hyphen", async () => {
    expect(formatMoney(-60000, "en")).toBe("-600 EGP");
    expect(formatMoney(-12345, "en")).toBe("-123.45 EGP");
    expect(formatMoney(-60000, "ar")).toBe("-٦٠٠ ج.م");
  });
  it("throws on non-integer piasters", async () => {
    expect(() => formatMoney(1.5, "en")).toThrow();
    expect(() => formatMoney(NaN, "en")).toThrow();
  });
});

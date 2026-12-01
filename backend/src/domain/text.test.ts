import { describe, expect, it } from "vitest";
import { normalizeDigits, normalizeMerchant } from "./text";

describe("normalizeDigits", () => {
  it("converts Arabic-Indic digits", async () => {
    expect(normalizeDigits("صرفت ٢٥٠")).toBe("صرفت 250");
    expect(normalizeDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
  });
  it("removes thousands separators", async () => {
    expect(normalizeDigits("١٬٢٥٠")).toBe("1250");
    expect(normalizeDigits("1,250")).toBe("1250");
  });
  it("maps Arabic decimal separator to a dot", async () => {
    expect(normalizeDigits("١٢٫٥")).toBe("12.5");
  });
  it("leaves Latin text untouched", async () => {
    expect(normalizeDigits("spent 12.5")).toBe("spent 12.5");
  });
});

describe("normalizeMerchant", () => {
  it("trims, lowercases, collapses spaces", async () => {
    expect(normalizeMerchant("  Carrefour   Maadi ")).toBe("carrefour maadi");
    expect(normalizeMerchant("A\t\nB")).toBe("a b");
  });
  it("unifies Arabic letter variants", async () => {
    expect(normalizeMerchant("أحمد")).toBe("احمد");
    expect(normalizeMerchant("إسلام")).toBe("اسلام");
    expect(normalizeMerchant("آمال")).toBe("امال");
    expect(normalizeMerchant("صيدلية")).toBe("صيدليه");
    expect(normalizeMerchant("مستشفى")).toBe("مستشفي");
  });
  it("caps at 60 chars with no trailing space", async () => {
    expect(normalizeMerchant("x".repeat(100))).toBe("x".repeat(60));
    expect(normalizeMerchant("a".repeat(59) + " b")).toBe("a".repeat(59));
  });
  it("returns empty for blank", async () => {
    expect(normalizeMerchant("   ")).toBe("");
  });
});

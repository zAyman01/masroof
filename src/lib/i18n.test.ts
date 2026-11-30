import { describe, expect, it } from "vitest";
import { DICTS, dirOf, localDigits, shortDate } from "./i18n";

describe("i18n", () => {
  it("ar and en have the same keys, all non-empty", () => {
    const arKeys = Object.keys(DICTS.ar).sort();
    expect(Object.keys(DICTS.en).sort()).toEqual(arKeys);
    for (const lang of ["ar", "en"] as const) {
      for (const k of arKeys) expect(DICTS[lang][k as keyof typeof DICTS.ar].trim(), `${lang}.${k}`).not.toBe("");
    }
  });
  it("direction follows language", () => {
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("en")).toBe("ltr");
  });
  it("localDigits converts only in Arabic", () => {
    expect(localDigits("#42 2026-11-30", "ar")).toBe("#٤٢ ٢٠٢٦-١١-٣٠");
    expect(localDigits(42, "en")).toBe("42");
  });
  it("shortDate gives D/M", () => {
    expect(shortDate("2026-11-05", "en")).toBe("5/11");
    expect(shortDate("2026-11-05", "ar")).toBe("٥/١١");
  });
});

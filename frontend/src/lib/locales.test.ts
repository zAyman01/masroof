import { describe, expect, it } from "vitest";
import ar from "@/locales/ar.json";
import en from "@/locales/en.json";

describe("locales", () => {
  it("ar and en carry exactly the same keys", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ar).sort());
  });

  it("no value is empty", () => {
    for (const [lang, dict] of [["ar", ar], ["en", en]] as const) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value, `${lang}.${key}`).not.toBe("");
      }
    }
  });

  it("the Arabic dictionary is the source of truth for the key set", () => {
    // The type of Dict is derived from the Arabic file, so a missing English key is a type error.
    expect(Object.keys(ar).length).toBeGreaterThan(0);
  });
});

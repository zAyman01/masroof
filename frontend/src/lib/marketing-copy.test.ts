import { describe, expect, it } from "vitest";
import { marketingCopy } from "./marketing-copy";

describe("marketingCopy", () => {
  const ar = marketingCopy("ar");
  const en = marketingCopy("en");
  it("both languages have the same keys", () => expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort()));
  it("no empty strings", () => {
    for (const c of [ar, en]) for (const [k, v] of Object.entries(c)) expect(v.trim(), k).not.toBe("");
  });
  it("makes no numeric metric claims", () => {
    for (const c of [ar, en]) for (const [k, v] of Object.entries(c)) expect(v, k).not.toMatch(/\d+%|\d+ users|\d+ مستخدم/);
  });
});

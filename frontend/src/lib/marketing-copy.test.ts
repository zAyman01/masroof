import { describe, expect, it } from "vitest";
import { COPY_KEYS, marketingCopy } from "./marketing-copy";

describe("marketingCopy", () => {
  const ar = marketingCopy("ar");
  const en = marketingCopy("en");
  it("both languages have exactly the declared keys", () => {
    for (const c of [ar, en]) expect(Object.keys(c).sort()).toEqual([...COPY_KEYS].sort());
  });
  it("no empty strings", () => {
    for (const c of [ar, en]) for (const [k, v] of Object.entries(c)) expect(v.trim(), k).not.toBe("");
  });
  it("makes no numeric metric claims", () => {
    for (const c of [ar, en]) {
      for (const [k, v] of Object.entries(c)) {
        if (k === "plans") continue;
        expect(v, k).not.toMatch(/\d+%|\d+ users|\d+ مستخدم/);
      }
    }
  });
  it("lists split into whole rows", () => {
    for (const c of [ar, en]) {
      for (const row of c.envelopes.split(";")) expect(row.split("|"), row).toHaveLength(2);
      for (const row of c.features.split(";")) expect(row.split("|"), row).toHaveLength(3);
      for (const row of c.channelsChat.split(";")) expect(row.split("|"), row).toHaveLength(2);
      for (const row of c.plans.split(";")) expect(row.split("|"), row).toHaveLength(7);
      for (const row of c.limits.split(";")) expect(row.split("|"), row).toHaveLength(2);
      for (const row of c.faq.split(";")) expect(row.split("|"), row).toHaveLength(2);
      expect(c.voicePhrases.split("|")[0]).toBe(c.receiptSaid);
    }
  });
});

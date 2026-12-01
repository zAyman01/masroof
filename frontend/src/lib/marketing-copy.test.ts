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
  it("has every landing section's copy", () => {
    const keys = ["kicker", "headline1", "headline2", "headline3", "lead", "cta", "ctaSecondary", "ledgerCols", "ledgerRows", "safeLabel", "stampCode", "marginNote", "problem", "problemKeys", "howTitle", "step1Title", "step1Body", "step2Title", "step2Body", "step3Title", "step3Body", "receiptTitle", "receiptSaid", "receiptSaved", "featuresTitle", "feat1Big", "feat1Title", "feat1Body", "feat1Note", "feat2Big", "feat2Title", "feat2Body", "feat2Note", "feat3Big", "feat3Title", "feat3Body", "feat3Note", "trustTitle", "trust1Title", "trust1Body", "trust2Title", "trust2Body", "trust3Title", "trust3Body", "lastTitle", "lastBody", "lastCta", "signature", "exampleLabel"];
    for (const c of [ar, en]) for (const k of keys) expect(c, k).toHaveProperty(k);
  });
  it("ledger rows have date|item|amount and key words appear in the problem sentence", () => {
    for (const c of [ar, en]) {
      expect(c.ledgerCols.split("|")).toHaveLength(3);
      for (const row of c.ledgerRows.split(";")) expect(row.split("|"), row).toHaveLength(3);
      for (const k of c.problemKeys.split("|")) expect(c.problem.split(" "), k).toContain(k);
    }
  });
});

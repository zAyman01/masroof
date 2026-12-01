import { describe, expect, it } from "vitest";
import cases from "./voice/cases.json";
import { pct, scoreCase, totals } from "../scripts/voice-score";
import { isCategoryKey } from "../src/ai/categorizer";

describe("voice eval scoring", () => {
  it("full hit", async () => {
    const s = scoreCase(
      [
        { amount: 250, categoryKey: "transport_fuel" },
        { amount: 120, categoryKey: "groceries" },
      ],
      [
        { amount: 12000, categoryKey: "groceries" },
        { amount: 25000, categoryKey: "transport_fuel" },
      ],
    );
    expect(s).toEqual({ countOk: true, expectedItems: 2, amountHits: 2, categoryHits: 2 });
  });
  it("uses each draft once and separates amount from category", async () => {
    const s = scoreCase(
      [
        { amount: 60, categoryKey: "transport_fuel" },
        { amount: 60, categoryKey: "coffee_snacks" },
      ],
      [{ amount: 6000, categoryKey: "other" }],
    );
    expect(s).toEqual({ countOk: false, expectedItems: 2, amountHits: 1, categoryHits: 0 });
  });
  it("totals and percentages", async () => {
    const t = totals([
      { countOk: true, expectedItems: 2, amountHits: 2, categoryHits: 1 },
      { countOk: false, expectedItems: 1, amountHits: 0, categoryHits: 0 },
    ]);
    expect(t).toEqual({ cases: 2, countOk: 1, items: 3, amountHits: 2, categoryHits: 1 });
    expect(pct(2, 3)).toBe("66.7%");
    expect(pct(0, 0)).toBe("n/a");
  });
});

describe("tests/voice/cases.json", () => {
  it("has 15 cases with 1-3 valid expected items, including the demo sentence", async () => {
    expect(cases).toHaveLength(15);
    for (const c of cases) {
      expect(c.id).toMatch(/^\d{2}$/);
      expect(c.expected.length).toBeGreaterThanOrEqual(1);
      expect(c.expected.length).toBeLessThanOrEqual(3);
      for (const e of c.expected) {
        expect(Number.isInteger(e.amount) && e.amount > 0).toBe(true);
        expect(isCategoryKey(e.categoryKey)).toBe(true);
      }
    }
    expect(cases.map((c) => c.text)).toContain("صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت");
  });
});

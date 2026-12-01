import { describe, expect, it } from "vitest";
import { categorize } from "./categorizer";
import { postProcess, type RawEntry, type PostProcessContext } from "./postprocess";

const TODAY = "2026-03-15";
const NOW = Date.UTC(2026, 2, 15, 12, 0, 0);
const MIN = 60_000;

function raw(over: Partial<RawEntry> = {}): RawEntry {
  return {
    amount: "100",
    type: "expense",
    merchant: "",
    note: "",
    category_guess: "other",
    date: TODAY,
    confidence: 0.95,
    ...over,
  };
}

function ctx(over: Partial<PostProcessContext> = {}): PostProcessContext {
  return { today: TODAY, memory: {}, recent: [], nowMs: NOW, ...over };
}

function one(over: Partial<RawEntry> = {}, c: Partial<PostProcessContext> = {}) {
  return postProcess([raw(over)], ctx(c))[0];
}

describe("postProcess amounts", () => {
  it("parses Arabic-Indic digits", () => {
    const out = postProcess([raw({ amount: "٢٥٠" }), raw({ amount: "١٢٠" })], ctx());
    expect(out.map((d) => d.amount)).toEqual([25000, 12000]);
  });
  it("parses Arabic thousands separator as 1250 EGP, not 1 or 250", () => {
    expect(one({ amount: "١٬٢٥٠" }).amount).toBe(125000);
  });
  it("parses Latin thousands separator", () => {
    expect(one({ amount: "1,250" }).amount).toBe(125000);
  });
  it("parses decimals", () => {
    expect(one({ amount: "١٢٫٥" }).amount).toBe(1250);
  });
  it("strips a trailing currency word", () => {
    expect(one({ amount: "250 جنيه" }).amount).toBe(25000);
    expect(one({ amount: "٢٥٠ جنيه" }).amount).toBe(25000);
    expect(one({ amount: "250 ج.م" }).amount).toBe(25000);
    expect(one({ amount: "250 EGP" }).amount).toBe(25000);
    expect(one({ amount: "250 pounds" }).amount).toBe(25000);
    expect(one({ amount: "250 le" }).amount).toBe(25000);
    expect(one({ amount: "250 جنيه" }).flags).not.toContain("amount_invalid");
  });
  it("flags zero amount", () => {
    const d = one({ amount: "0" });
    expect(d.amount).toBe(0);
    expect(d.flags).toContain("amount_invalid");
  });
  it("flags empty and garbage amounts without throwing", () => {
    for (const amount of ["", "abc", "12abc", "-5", "1.234", "NaN"]) {
      const d = one({ amount });
      expect(d.amount).toBe(0);
      expect(d.flags).toContain("amount_invalid");
    }
  });
  it("does not throw on non-string amount", () => {
    expect(() => one({ amount: undefined as unknown as string })).not.toThrow();
    expect(one({ amount: undefined as unknown as string }).flags).toContain("amount_invalid");
  });
});

describe("postProcess dates", () => {
  it("defaults empty or invalid date to today", () => {
    expect(one({ date: "" }).date).toBe(TODAY);
    expect(one({ date: "yesterday" }).date).toBe(TODAY);
    expect(one({ date: "2026-02-30" }).date).toBe(TODAY);
    expect(one({ date: "" }).flags).not.toContain("date_out_of_range");
  });
  it("accepts Arabic-Indic digits in date", () => {
    expect(one({ date: "٢٠٢٦-٠٣-١٠" }).date).toBe("2026-03-10");
  });
  it("flags date older than today-60 days but keeps it", () => {
    // 2026-03-15 minus 61 days = 2026-01-13; minus 60 = 2026-01-14
    const old = one({ date: "2026-01-13" });
    expect(old.date).toBe("2026-01-13");
    expect(old.flags).toContain("date_out_of_range");
    expect(one({ date: "2026-01-14" }).flags).not.toContain("date_out_of_range");
  });
  it("flags future date", () => {
    const d = one({ date: "2026-03-16" });
    expect(d.date).toBe("2026-03-16");
    expect(d.flags).toContain("date_out_of_range");
  });
});

describe("postProcess duplicates", () => {
  const recentBase = { amount: 25000, categoryKey: "groceries" };
  const sup = { amount: "250", category_guess: "groceries" };
  it("flags same amount+category within 10 minutes", () => {
    const d = one(sup, { recent: [{ ...recentBase, createdAtMs: NOW - 5 * MIN }] });
    expect(d.flags).toContain("possible_duplicate");
  });
  it("does not flag older than 10 minutes", () => {
    const d = one(sup, { recent: [{ ...recentBase, createdAtMs: NOW - 11 * MIN }] });
    expect(d.flags).not.toContain("possible_duplicate");
  });
  it("does not flag different amount or category", () => {
    expect(one(sup, { recent: [{ ...recentBase, amount: 25001, createdAtMs: NOW - MIN }] }).flags).not.toContain(
      "possible_duplicate",
    );
    expect(one(sup, { recent: [{ ...recentBase, categoryKey: "shopping", createdAtMs: NOW - MIN }] }).flags).not.toContain(
      "possible_duplicate",
    );
  });
  it("does not flag duplicates for invalid amount", () => {
    const d = one({ amount: "0", category_guess: "groceries" }, { recent: [{ amount: 0, categoryKey: "groceries", createdAtMs: NOW }] });
    expect(d.flags).not.toContain("possible_duplicate");
  });
});

describe("postProcess misc fields", () => {
  it("flags low confidence below 0.7", () => {
    expect(one({ confidence: 0.6 }).flags).toContain("low_confidence");
    expect(one({ confidence: 0.7 }).flags).not.toContain("low_confidence");
    expect(one({ confidence: Number.NaN }).flags).toContain("low_confidence");
  });
  it("truncates note to 200 chars", () => {
    expect(one({ note: "x".repeat(500) }).note).toHaveLength(200);
  });
  it("normalizes and caps merchant at 60", () => {
    expect(one({ merchant: "  Carrefour  " }).merchantNorm).toBe("carrefour");
    expect(one({ merchant: "a".repeat(100) }).merchantNorm).toHaveLength(60);
  });
  it("defaults invalid type to expense", () => {
    expect(one({ type: "refund" as unknown as "expense" }).type).toBe("expense");
    expect(one({ type: "income" }).type).toBe("income");
  });
  it("assigns deterministic ids by index, or uses idFactory", () => {
    const out = postProcess([raw(), raw()], ctx());
    expect(out.map((d) => d.draftId)).toEqual(["d0", "d1"]);
    const out2 = postProcess([raw()], ctx({ idFactory: (i) => `x-${i}` }));
    expect(out2[0].draftId).toBe("x-0");
  });
  it("returns empty array for empty input", () => {
    expect(postProcess([], ctx())).toEqual([]);
  });
});

describe("postProcess categories", () => {
  it("uses memory over keyword rules", () => {
    const d = one({ merchant: "Carrefour", note: "بنزين" }, { memory: { carrefour: "shopping" } });
    expect(d.categoryKey).toBe("shopping");
  });
  it("unknown guess becomes other", () => {
    expect(one({ category_guess: "spaceships" }).categoryKey).toBe("other");
    expect(one({ category_guess: "" }).categoryKey).toBe("other");
  });
  it("known guess is used when nothing else matches", () => {
    expect(one({ category_guess: "health" }).categoryKey).toBe("health");
  });
  it("income never gets an expense category", () => {
    expect(one({ type: "income", note: "راتب الشهر", category_guess: "groceries" }).categoryKey).toBe("salary");
    expect(one({ type: "income", note: "salary", category_guess: "other" }).categoryKey).toBe("salary");
    expect(one({ type: "income", note: "مرتب" }).categoryKey).toBe("salary");
    expect(one({ type: "income", note: "هدية", category_guess: "shopping" }).categoryKey).toBe("other_income");
    expect(one({ type: "income", merchant: "carrefour" }, { memory: { carrefour: "groceries" } }).categoryKey).toBe(
      "other_income",
    );
  });
  it("expense never gets an income category", () => {
    expect(one({ category_guess: "salary" }).categoryKey).toBe("other");
  });
});

describe("categorize", () => {
  it("keyword rule: fuel", () => {
    expect(categorize("", "بنزين", "other", {})).toBe("transport_fuel");
  });
  it("keyword rule: groceries", () => {
    expect(categorize("", "سوبرماركت", "other", {})).toBe("groceries");
  });
  it("memory beats keyword rule", () => {
    expect(categorize("carrefour", "", "other", { carrefour: "shopping" })).toBe("shopping");
    expect(categorize("carrefour", "", "other", {})).toBe("groceries");
  });
  it("memory beats guess", () => {
    expect(categorize("x", "", "health", { x: "water" })).toBe("water");
  });
  it("keyword beats guess", () => {
    expect(categorize("", "قهوة", "shopping", {})).toBe("coffee_snacks");
  });
  it("ignores memory with unknown key", () => {
    expect(categorize("x", "", "health", { x: "bogus" })).toBe("health");
  });
  it("is not fooled by prototype keys in memory", () => {
    expect(categorize("constructor", "", "other", {})).toBe("other");
  });
  it("matches Arabic letter variants", () => {
    expect(categorize("", "أكل", "other", {})).toBe("eating_out");
    expect(categorize("", "اكل", "other", {})).toBe("eating_out");
    expect(categorize("", "بقالة", "other", {})).toBe("groceries");
    expect(categorize("", "بقاله", "other", {})).toBe("groceries");
    expect(categorize("", "قهوه", "other", {})).toBe("coffee_snacks");
  });
  it("matches case-insensitively in merchant", () => {
    expect(categorize("UBER", "", "other", {})).toBe("transport_fuel");
    expect(categorize("Starbucks Coffee", "", "other", {})).toBe("coffee_snacks");
  });
  it("matches merchant and note", () => {
    expect(categorize("", "بنزينة", "other", {})).toBe("transport_fuel");
    expect(categorize("اوبر", "", "other", {})).toBe("transport_fuel");
    expect(categorize("", "مطعم", "other", {})).toBe("eating_out");
  });
  it("falls back to other for no match and unknown guess", () => {
    expect(categorize("", "", "other", {})).toBe("other");
    expect(categorize("", "حاجة", "nope", {})).toBe("other");
  });
});

describe("category keys", () => {
  it("match the seed categories and their kinds", async () => {
    const { SEED_CATEGORIES } = await import("../db/categories");
    const { EXPENSE_CATEGORY_KEYS, INCOME_CATEGORY_KEYS } = await import("./categorizer");
    expect([...EXPENSE_CATEGORY_KEYS].sort()).toEqual(
      SEED_CATEGORIES.filter((c) => c.kind === "expense").map((c) => c.key).sort(),
    );
    expect([...INCOME_CATEGORY_KEYS].sort()).toEqual(
      SEED_CATEGORIES.filter((c) => c.kind === "income").map((c) => c.key).sort(),
    );
  });
});

describe("categorize: short Arabic stems need a token boundary", () => {
  it("does not match stems inside other words", () => {
    expect(categorize("", "مشروبات غازية", "other", {})).toBe("other");
    expect(categorize("", "دواجن", "other", {})).toBe("other");
    expect(categorize("", "مشاكل", "other", {})).toBe("other");
  });
  it("bottled water is not the water bill", () => {
    expect(categorize("", "ازازة مياه", "groceries", {})).toBe("groceries");
    expect(categorize("", "مياه معدنية", "other", {})).toBe("other");
  });
  it("still matches the stem as a word, with a prefix or a suffix", () => {
    expect(categorize("", "انبوبة الغاز", "other", {})).toBe("gas");
    expect(categorize("", "غاز", "other", {})).toBe("gas");
    expect(categorize("", "دوا للبرد", "other", {})).toBe("health");
    expect(categorize("", "بالدوا", "other", {})).toBe("health");
    expect(categorize("", "الاكل", "other", {})).toBe("eating_out");
    expect(categorize("", "اكلة سمك", "other", {})).toBe("eating_out");
    expect(categorize("", "شحنت رصيد", "other", {})).toBe("internet_mobile");
    expect(categorize("", "وشاي", "other", {})).toBe("coffee_snacks");
    expect(categorize("", "فاتورة المياه", "other", {})).toBe("water");
    expect(categorize("", "فاتورة الميه", "other", {})).toBe("water");
  });
  it("keeps long keywords as substrings", () => {
    expect(categorize("", "السوبرماركت", "other", {})).toBe("groceries");
    expect(categorize("", "هايبرماركت", "other", {})).toBe("groceries");
  });
  it("ميه as the number 100 is not water", () => {
    expect(categorize("", "ميه جنيه", "other", {})).toBe("other");
  });
});

describe("categorize: merchant before note", () => {
  it("a merchant match wins over an earlier-priority note match", () => {
    // `electricity` comes before `groceries` in rule order; the merchant must still win.
    expect(categorize("carrefour", "كهرباء", "other", {})).toBe("groceries");
  });
  it("falls back to the note when the merchant has no match", () => {
    expect(categorize("abc store", "كهرباء", "other", {})).toBe("electricity");
  });
});

describe("postProcess currency words", () => {
  it("strips جنيه after an Arabic thousands amount", () => {
    expect(one({ amount: "١٬٢٥٠ جنيه" }).amount).toBe(125000);
  });
  it("strips جنيهات and جنيهًا", () => {
    expect(one({ amount: "٣٠٠ جنيهات" }).amount).toBe(30000);
    expect(one({ amount: "50 جنيهًا" }).amount).toBe(5000);
    expect(one({ amount: "50 جنيهاً" }).amount).toBe(5000);
  });
});

describe("postProcess demo sentence", () => {
  it("صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت gives two drafts", () => {
    const out = postProcess(
      [
        raw({ amount: "٢٥٠", merchant: "", note: "بنزين", category_guess: "transport_fuel", confidence: 0.95 }),
        raw({ amount: "١٢٠", merchant: "", note: "سوبرماركت", category_guess: "groceries", confidence: 0.95 }),
      ],
      ctx(),
    );
    expect(out.map((d) => [d.amount, d.categoryKey, d.type, d.date, d.flags])).toEqual([
      [25000, "transport_fuel", "expense", TODAY, []],
      [12000, "groceries", "expense", TODAY, []],
    ]);
  });
});

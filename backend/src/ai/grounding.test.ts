import { describe, expect, it } from "vitest";
import { MONEY_FIELDS, renderAnswer, validateAnswer } from "./grounding";
import { fallbackAnswer, fallbackTemplate, FALLBACK_TOOLS } from "./fallbacks";

const R = { t1: { safePerDay: 60000 } };

describe("validateAnswer", () => {
  it("accepts a valid placeholder", async () => {
    expect(validateAnswer("You can spend {{t1.safePerDay}} today", R)).toEqual({ ok: true });
  });
  it("rejects raw Latin digits", async () => {
    expect(validateAnswer("You can spend 600 today", {}).ok).toBe(false);
  });
  it("rejects raw Arabic-Indic digits", async () => {
    expect(validateAnswer("You can spend ٦٠٠ today", {}).ok).toBe(false);
  });
  it("rejects Persian and full-width digits", async () => {
    expect(validateAnswer("You can spend ۶۰۰ today", {}).ok).toBe(false);
    expect(validateAnswer("You can spend ６００ today", {}).ok).toBe(false);
  });
  it("rejects malformed placeholder braces", async () => {
    expect(validateAnswer("{{t1.x}", { t1: { x: 1 } }).ok).toBe(false);
    expect(validateAnswer("{t1.x}}", { t1: { x: 1 } }).ok).toBe(false);
  });
  it("rejects nested placeholders", async () => {
    expect(validateAnswer("{{t1.{{t1.x}}}}", { t1: { x: 1 } }).ok).toBe(false);
  });
  it("rejects __proto__ paths", async () => {
    expect(validateAnswer("{{t1.__proto__}}", { t1: {} }).ok).toBe(false);
    expect(validateAnswer("{{t1.__proto__.x}}", { t1: {} }).ok).toBe(false);
    expect(validateAnswer("{{__proto__.x}}", { t1: {} }).ok).toBe(false);
  });
  it("rejects unknown tool id", async () => {
    expect(validateAnswer("{{t9.x}}", { t1: {} }).ok).toBe(false);
  });
  it("rejects missing field", async () => {
    expect(validateAnswer("{{t1.missing}}", { t1: {} }).ok).toBe(false);
  });
  it("rejects non-number values", async () => {
    for (const v of ["12", true, null, { a: 1 }, [1], NaN, Infinity]) {
      const r = validateAnswer("{{t1.count}}", { t1: { count: v } });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/not a number/);
    }
  });
  it("rejects money field that is not an integer", async () => {
    expect(validateAnswer("{{t1.safePerDay}}", { t1: { safePerDay: 100.5 } }).ok).toBe(false);
  });
  it("supports dotted nested paths", async () => {
    expect(validateAnswer("{{t1.a.total}}", { t1: { a: { total: 500 } } })).toEqual({ ok: true });
    expect(validateAnswer("{{t1.a.nope}}", { t1: { a: { total: 500 } } }).ok).toBe(false);
  });
  it("does not walk the prototype chain", async () => {
    expect(validateAnswer("{{t1.constructor}}", { t1: {} }).ok).toBe(false);
  });
  it("accepts text without placeholders or digits, including empty", async () => {
    expect(validateAnswer("No numbers here", {})).toEqual({ ok: true });
    expect(validateAnswer("", {})).toEqual({ ok: true });
  });
  it("rejects a digit inside a malformed placeholder", async () => {
    expect(validateAnswer("{{t1.a1}}", { t1: { a1: 5 } }).ok).toBe(false);
  });
});

describe("renderAnswer", () => {
  it("renders money in en", async () => {
    expect(renderAnswer("You can spend {{t1.safePerDay}} today", R, "en")).toBe("You can spend 600 EGP today");
  });
  it("renders money in ar with Arabic-Indic digits", async () => {
    expect(renderAnswer("{{t1.safePerDay}}", R, "ar")).toBe("٦٠٠ ج.م");
  });
  it("renders plain integers, locale digits", async () => {
    const r = { t1: { daysRemaining: 12 } };
    expect(renderAnswer("{{t1.daysRemaining}}", r, "en")).toBe("12");
    expect(renderAnswer("{{t1.daysRemaining}}", r, "ar")).toBe("١٢");
  });
  it("renders non-integers with at most 1 decimal", async () => {
    expect(renderAnswer("{{t1.ratio}}", { t1: { ratio: 0.527 } }, "en")).toBe("0.5");
    expect(renderAnswer("{{t1.ratio}}", { t1: { ratio: 2.96 } }, "en")).toBe("3");
    expect(renderAnswer("{{t1.ratio}}", { t1: { ratio: 16.74 } }, "ar")).toBe("١٦٫٧");
  });
  it("renders nested money by last segment", async () => {
    expect(renderAnswer("{{t1.a.total}}", { t1: { a: { total: 250000 } } }, "en")).toBe("2,500 EGP");
  });
  it("throws on unresolvable placeholder", async () => {
    expect(() => renderAnswer("{{t1.x}}", { t1: {} }, "en")).toThrow();
  });
  it("exposes the brief's money field list", async () => {
    expect([...MONEY_FIELDS].sort()).toEqual(
      "available income fixed goal variable safePerDay availableAfter newSafePerDay shortfall required meanSurplus freeNeeded impact amount total"
        .split(" ")
        .sort(),
    );
  });
});

describe("fallbackAnswer", () => {
  const samples: Record<string, Record<string, unknown>[]> = {
    list_daftar: [{ debts: { count: 1, total: 100000 }, installments: { count: 2 }, gameyas: { count: 0 } }],
    get_daftar_schedule: [{ remaining: { amount: 100000 }, paid: { amount: 50000 } }],
    parse_entries: [{ count: 3 }],
    safe_to_spend: [
      { safePerDay: 60000, available: 600000, daysRemaining: 10, reason: null },
      { safePerDay: 0, available: -5000, daysRemaining: 10, reason: "overspent" },
    ],
    afford_check: [
      { availableAfter: 100000, newSafePerDay: 10000, shortfall: 0, daysRemaining: 10 },
      { availableAfter: -100000, newSafePerDay: 0, shortfall: 100000, daysRemaining: 10 },
    ],
    goal_plan: [
      { required: 300000, meanSurplus: 400000, feasible: true },
      { required: 300000, meanSurplus: 100000, feasible: false },
      { required: 300000, meanSurplus: null, feasible: "unknown" },
    ],
    detect_recurring: [{ seriesCount: 4, priceChangeCount: 1 }],
    get_findings: [{ count: 2 }],
    month_summary: [{ total: 1200000, recordCount: 40 }],
    category_total: [{ total: 350000, count: 7 }],
    compare_periods: [{ a: { total: 100000 }, b: { total: 150000 }, difference: { amount: 50000 } }],
    search_records: [
      { count: 5, total: 75000 },
      { count: 6, expense: { total: 75000 }, income: { total: 1800000 } },
    ],
    list_goals: [{ count: 2 }],
    get_settings_overview: [{ salary: { amount: 1800000 }, payDay: 25, fixedCount: 3, targetCount: 1 }],
    propose_goal: [
      { target: { amount: 2000000 }, required: 300000, meanSurplus: 400000, feasible: true },
      { target: { amount: 2000000 }, required: 300000, meanSurplus: 100000, feasible: false },
      { target: { amount: 2000000 }, required: null, meanSurplus: null, feasible: "unknown" },
    ],
    propose_fixed_item: [{ expected: { amount: 400000 } }],
    propose_target: [
      { targetAmount: { amount: 150000 } },
      { targetAmount: null },
    ],
    propose_profile: [{ payDay: 28 }],
    propose_entry_undo: [{ amount: 25000 }],
    propose_entry_edit: [{ amount: 35000 }],
    propose_goal_drop: [{ target: { amount: 2000000 } }],
    propose_fixed_item_drop: [{ expected: { amount: 400000 } }],
    propose_target_drop: [
      { targetAmount: { amount: 150000 } },
      { targetAmount: null },
    ],
    propose_finding_action: [
      { targetAmount: { amount: 120000 } },
      { targetAmount: null },
    ],
  };
  const FORBIDDEN = /\b(buy|don'?t buy|because|should)\b|بسبب|اشتري|متشتريش/i;

  it("covers all tools", async () => {
    expect([...FALLBACK_TOOLS].sort()).toEqual(Object.keys(samples).sort());
  });

  for (const [tool, cases] of Object.entries(samples)) {
    for (const locale of ["ar", "en"] as const) {
      it(`${tool}/${locale}: grounded by construction`, async () => {
        for (const result of cases) {
          const tpl = fallbackTemplate(tool, result, locale);
          expect(tpl.replace(/\{\{[^}]*\}\}/g, "")).not.toMatch(/\p{Nd}/u);
          expect(validateAnswer(tpl, { t1: result })).toEqual({ ok: true });
          expect(tpl).not.toMatch(FORBIDDEN);
          const out = fallbackAnswer(tool, result, locale);
          expect(out).not.toContain("{{");
          expect(out.length).toBeGreaterThan(0);
        }
      });
    }
  }

  it("renders a concrete en example", async () => {
    expect(fallbackAnswer("safe_to_spend", samples.safe_to_spend![0]!, "en")).toContain("600 EGP");
  });

  it("search_records with type 'all' reports expense and income totals, not generic text", async () => {
    const out = fallbackAnswer("search_records", samples.search_records![1]!, "en");
    expect(out).toBe("Found 6 records. Expenses: 750 EGP. Income: 18,000 EGP.");
  });

  it("unknown tool gives generic text with no numbers", async () => {
    expect(fallbackAnswer("nope", { x: 1 }, "en")).toBe("Here are the results.");
    const ar = fallbackAnswer("nope", { x: 1 }, "ar");
    expect(ar.length).toBeGreaterThan(0);
    expect(ar).not.toMatch(/\p{Nd}/u);
  });

  it("falls back to generic text when result lacks expected fields", async () => {
    expect(fallbackAnswer("safe_to_spend", {}, "en")).toBe("Here are the results.");
  });
});

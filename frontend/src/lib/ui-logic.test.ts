import { describe, expect, it } from "vitest";
import type { Finding } from "@masroof/domain/finding";
import { buildHistory, MAX_HISTORY, MAX_TEXT, type ChatMessage } from "./chat";
import { monthsToTarget, progressPct } from "./goals";
import { DICTS } from "./i18n";
import { acceptSpecFor, displayMerchant, fill, findingCopy, findingSubject, sharePct, weeklySuggestion } from "./insights";

const msg = (role: ChatMessage["role"], text: string, failed = false): ChatMessage => ({
  id: `${role}-${text}`,
  role,
  text,
  evidenceIds: [],
  failed,
});

describe("buildHistory", () => {
  it("keeps user and successful model turns in order", () => {
    expect(buildHistory([msg("user", "a"), msg("model", "b"), msg("user", "c")])).toEqual([
      { role: "user", text: "a" },
      { role: "model", text: "b" },
      { role: "user", text: "c" },
    ]);
  });

  it("drops failed model turns (the server merges the adjacent user turns)", () => {
    expect(buildHistory([msg("user", "a"), msg("model", "oops", true), msg("user", "c")])).toEqual([
      { role: "user", text: "a" },
      { role: "user", text: "c" },
    ]);
  });

  it("keeps at most MAX_HISTORY messages and always starts with a user message", () => {
    const many: ChatMessage[] = [];
    for (let i = 0; i < 30; i++) many.push(msg(i % 2 ? "model" : "user", `m${i}`));
    many.push(msg("user", "last"));
    const h = buildHistory(many);
    expect(h.length).toBeLessThanOrEqual(MAX_HISTORY);
    expect(h[0].role).toBe("user");
    expect(h.at(-1)).toEqual({ role: "user", text: "last" });
  });

  it("drops blank turns and clips long model text to MAX_TEXT", () => {
    const h = buildHistory([msg("user", "a"), msg("model", "x".repeat(MAX_TEXT + 50)), msg("model", "   "), msg("user", "b")]);
    expect(h[1].text).toHaveLength(MAX_TEXT);
    expect(h).toHaveLength(3);
  });
});

describe("goals helpers", () => {
  it("progressPct floors and clamps to 0..100", () => {
    expect(progressPct(0, 100)).toBe(0);
    expect(progressPct(999, 1000)).toBe(99);
    expect(progressPct(2000, 1000)).toBe(100);
    expect(progressPct(5, 0)).toBe(100);
  });

  it("monthsToTarget is ceil(gap / monthly), null without a contribution", () => {
    expect(monthsToTarget(2_000_000, 200_000, 100_000)).toBe(18);
    expect(monthsToTarget(1000, 0, 300)).toBe(4);
    expect(monthsToTarget(1000, 1000, 300)).toBe(0);
    expect(monthsToTarget(1000, 0, 0)).toBeNull();
  });
});

const finding = (over: Partial<Finding>): Finding => ({
  key: "X:y:2026-10-18",
  type: "BurnRate",
  evidenceIds: [],
  metrics: {},
  impact: null,
  impactType: "risk",
  confidence: "high",
  card: "reduce",
  ...over,
});

describe("insights helpers", () => {
  const ctx = { categoryIdByKey: { eating_out: 11, electricity: 2 }, weekly: 50_000 };

  it("fill replaces named slots and leaves unknown ones", () => {
    expect(fill("{a} and {b} {c}", { a: "1", b: "two" })).toBe("1 and two {c}");
  });

  it("findingSubject is the series key", () => {
    expect(findingSubject("PriceIncrease:shahid:2026-10-18")).toBe("shahid");
    expect(findingSubject("FixedDrift:electricity:2026-10-18")).toBe("electricity");
  });

  it("sharePct rounds a 0..1 share to a whole percent", () => {
    expect(sharePct(0.527)).toBe(53);
    expect(sharePct(0.168)).toBe(17);
  });

  it("weeklySuggestion is safe-per-day x 7, null at 0", () => {
    expect(weeklySuggestion(7974)).toBe(55_818);
    expect(weeklySuggestion(0)).toBeNull();
  });

  it("CategoryTrend accepts as a category cap at the usual (median) spend", () => {
    const f = finding({ type: "CategoryTrend", key: "CategoryTrend:eating_out:2026-10-18", metrics: { median: 90_000 } });
    expect(acceptSpecFor(f, ctx)).toEqual({ kind: "category_cap", categoryId: 11, suggested: 90_000 });
  });

  it("review cards (bills, prices, commitments) accept as a bill review with no amount", () => {
    for (const type of ["FixedDrift", "PriceIncrease", "CommitmentRatio"] as const) {
      expect(acceptSpecFor(finding({ type, key: `${type}:electricity:2026-10-18`, card: "review" }), ctx)).toEqual({
        kind: "bill_review",
        suggested: null,
      });
    }
    expect(acceptSpecFor(finding({ type: "PriceIncrease", key: "PriceIncrease:shahid:2026-10-18" }), ctx).kind).toBe("bill_review");
  });

  it("a non-essential FixedDrift (reduce) caps its category at the earliest amount", () => {
    const f = finding({ type: "FixedDrift", key: "FixedDrift:electricity:2026-10-18", card: "reduce", metrics: { earliest: 40_000 } });
    expect(acceptSpecFor(f, ctx)).toEqual({ kind: "category_cap", categoryId: 2, suggested: 40_000 });
  });

  it("spending-pace findings accept as a weekly allowance", () => {
    for (const type of ["SmallPurchaseCluster", "PaydayFrontLoading", "BurnRate"] as const) {
      expect(acceptSpecFor(finding({ type }), ctx)).toEqual({ kind: "weekly_allowance", suggested: 50_000 });
    }
  });

  it("an unknown category falls back to a weekly allowance", () => {
    const f = finding({ type: "CategoryTrend", key: "CategoryTrend:nope:2026-10-18", metrics: { median: 1 } });
    expect(acceptSpecFor(f, ctx)).toEqual({ kind: "weekly_allowance", suggested: 50_000 });
  });
});

describe("displayMerchant", () => {
  it("title-cases Latin words and leaves Arabic and digits alone", () => {
    expect(displayMerchant("shahid")).toBe("Shahid");
    expect(displayMerchant("home internet")).toBe("Home Internet");
    expect(displayMerchant("cafe nour 2")).toBe("Cafe Nour 2");
    expect(displayMerchant("كارفور")).toBe("كارفور");
    expect(displayMerchant("مخبز el amal")).toBe("مخبز El Amal");
    expect(displayMerchant("")).toBe("");
  });
});

describe("findingCopy", () => {
  const cats = { electricity: { nameAr: "الكهرباء", nameEn: "Electricity" }, eating_out: { nameAr: "الأكل بره", nameEn: "Eating Out" } };

  it("fills FixedDrift with the category name, money and percent (en)", () => {
    const f = finding({ type: "FixedDrift", key: "FixedDrift:electricity:2026-10-18", metrics: { earliest: 40_000, latest: 64_000, risePct: 60 } });
    expect(findingCopy(f, cats, DICTS.en, "en")).toEqual({
      title: "Your Electricity bill keeps rising",
      body: "From 400 EGP to 640 EGP over recent cycles (+60%). Check the bill.",
    });
  });

  it("uses Arabic digits and the Arabic decimal mark in ar", () => {
    const f = finding({ type: "PriceIncrease", key: "PriceIncrease:shahid:2026-10-18", metrics: { previousAmount: 9_900, lastAmount: 12_400, stepPct: 25.3 } });
    const { title, body } = findingCopy(f, cats, DICTS.ar, "ar");
    // The English merchant is bidi-isolated (FSI … PDI) inside the Arabic title.
    expect(title).toBe("سعر ⁨Shahid⁩ زاد");
    expect(body).toContain("٢٥٫٣");
    expect(body).toContain("٩٩ ج.م");
    expect(body).not.toMatch(/[0-9]/);
  });

  it("turns shares into whole percents and leaves no unfilled slot for any type", () => {
    const types = ["FixedDrift", "PriceIncrease", "PaydayFrontLoading", "CommitmentRatio", "SmallPurchaseCluster", "CategoryTrend", "BurnRate"] as const;
    for (const type of types) {
      for (const lang of ["ar", "en"] as const) {
        const { title, body } = findingCopy(finding({ type, key: `${type}:eating_out:2026-10-18`, metrics: { ratio: 0.527, share: 0.168, firstWeekShare: 0.61 } }), cats, DICTS[lang], lang);
        expect(`${title} ${body}`).not.toMatch(/\{\w+\}/);
      }
    }
    const c = findingCopy(finding({ type: "CommitmentRatio", metrics: { ratio: 0.527, fixed: 1, income: 2 } }), cats, DICTS.en, "en");
    expect(c.title).toBe("Fixed costs are 53% of your income");
  });
});

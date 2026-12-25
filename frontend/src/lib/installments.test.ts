import { describe, expect, it } from "vitest";
import {
  applyDraftChange,
  draftChanged,
  draftOverrides,
  draftRows,
  draftTotal,
  equalDrafts,
  namedDate,
  planActionReady,
  planBase,
  paymentAmount,
  progressWindow,
  rowStatusKey,
  settlePreviewIsCurrent,
  settlePreviewMatches,
  storedOverrides,
} from "./installments";

describe("progressWindow", () => {
  const cases: Array<[string, number, number, { expanded?: boolean }, ReturnType<typeof progressWindow>]> = [
    ["a short plan whole", 6, 2, {}, { start: 0, count: 6, long: false }],
    ["a long plan around the next unpaid row", 60, 10, {}, { start: 6, count: 10, long: true }],
    ["the start of a long plan", 60, 0, {}, { start: 0, count: 10, long: true }],
    ["the end of a long plan", 60, 59, {}, { start: 50, count: 10, long: true }],
    ["an expanded long plan", 60, 10, { expanded: true }, { start: 0, count: 60, long: true }],
  ];
  it.each(cases)("shows %s", (_label, total, paid, options, expected) => {
    expect(progressWindow(total, paid, options)).toEqual(expected);
  });
});

describe("namedDate", () => {
  it("writes English with a named month", () => {
    expect(namedDate("2027-04-12", "en")).toBe("12 Apr 2027");
  });

  it("writes Arabic with a named month and Latin digits", () => {
    const text = namedDate("2027-04-12", "ar");
    expect(text).toContain("2027");
    expect(text).toContain("12");
    expect(text).not.toContain("Apr");
  });

  it("leaves a malformed date alone", () => {
    expect(namedDate("not-a-date", "en")).toBe("not-a-date");
  });
});

describe("rowStatusKey", () => {
  it.each([
    ["unpaid", "daftarUnpaid"],
    ["partially_paid", "daftarPartial"],
    ["settled", "daftarSettled"],
  ] as const)("labels %s", (status, key) => {
    expect(rowStatusKey(status)).toBe(key);
  });
});

describe("paymentAmount", () => {
  it("reads the amount the user typed", () => {
    expect(paymentAmount("600", 150_000)).toEqual({ piasters: 60_000, over: false });
    expect(paymentAmount("1,250.50", 150_000)).toEqual({ piasters: 125_050, over: false });
  });

  it("flags an amount above what the row still owes", () => {
    expect(paymentAmount("1,500", 150_000)).toEqual({ piasters: 150_000, over: false });
    expect(paymentAmount("1,500.01", 150_000)).toEqual({ piasters: 150_001, over: true });
  });

  it("has no amount for text that is not a positive number", () => {
    expect(paymentAmount("", 150_000)).toEqual({ piasters: null, over: false });
    expect(paymentAmount("abc", 150_000)).toEqual({ piasters: null, over: false });
    expect(paymentAmount("0", 150_000)).toEqual({ piasters: null, over: false });
  });
});

describe("schedule drafts", () => {
  it("starts from equal rows and keeps the anchor day", () => {
    expect(equalDrafts("2027-01-31", 6, 100_000)).toEqual([
      { dueDate: "2027-01-31", amount: 100_000 },
      { dueDate: "2027-02-28", amount: 100_000 },
      { dueDate: "2027-03-31", amount: 100_000 },
      { dueDate: "2027-04-30", amount: 100_000 },
      { dueDate: "2027-05-31", amount: 100_000 },
      { dueDate: "2027-06-30", amount: 100_000 },
    ]);
  });

  it("changes one payment, or every payment from it to the end", () => {
    const rows = equalDrafts("2027-01-31", 6, 100_000);
    expect(applyDraftChange(rows, { index: 3, scope: "one", amount: 120_000 }).map((row) => row.amount)).toEqual([
      100_000, 100_000, 100_000, 120_000, 100_000, 100_000,
    ]);
    expect(applyDraftChange(rows, { index: 3, scope: "from", amount: 120_000 }).map((row) => row.amount)).toEqual([
      100_000, 100_000, 100_000, 120_000, 120_000, 120_000,
    ]);
  });

  it("lets the later change win", () => {
    const rows = equalDrafts("2027-01-31", 6, 100_000);
    const first = applyDraftChange(rows, { index: 0, scope: "one", amount: 150_000 });
    const second = applyDraftChange(first, { index: 3, scope: "one", amount: 120_000 });
    const third = applyDraftChange(second, { index: 5, scope: "one", amount: 50_000 });
    expect(draftTotal(third)).toBe(620_000);

    const range = applyDraftChange(third, { index: 3, scope: "from", amount: 120_000 });
    const last = applyDraftChange(range, { index: 5, scope: "one", amount: 50_000 });
    expect(draftTotal(last)).toBe(640_000);
    expect(last[last.length - 1]!.dueDate).toBe("2027-06-30");
  });

  it("keeps an inline due date and unequal amount together when the regular amount changes", () => {
    const base = equalDrafts("2027-01-31", 2, 100_000);
    const edited = { ...base[1]!, dueDate: "2027-03-02", amount: 50_000 };
    const changes = draftOverrides(base, [base[0]!, edited]);
    expect(draftRows(equalDrafts("2027-01-31", 2, 120_000), changes)).toEqual([
      { dueDate: "2027-01-31", amount: 120_000 }, edited,
    ]);
  });

  it("keeps the changes on top of the equal rows", () => {
    const base = equalDrafts("2027-01-31", 6, 100_000);
    const rows = applyDraftChange(base, { index: 0, scope: "one", amount: 150_000 });
    const overrides = draftOverrides(base, rows);
    expect(overrides).toEqual({ 0: { amount: 150_000 } });
    expect(draftRows(base, overrides)).toEqual(rows);
  });

  it("marks the payments that are not the ones the editor started with", () => {
    const base = equalDrafts("2027-01-31", 3, 100_000);
    const rows = applyDraftChange(base, { index: 1, scope: "one", amount: 120_000 });
    expect(rows.map((row, index) => draftChanged(row, base[index]))).toEqual([false, true, false]);
    expect(draftChanged(rows[2], undefined)).toBe(true);
  });
});

describe("editing a saved plan", () => {
  const stored = [
    { id: 11, dueDate: "2027-01-31", amount: 150_000 },
    { id: 12, dueDate: "2027-02-28", amount: 100_000 },
  ];

  it("starts from the plan's own payments, not the equal ones", () => {
    const base = planBase("2027-01-31", 2, 100_000, 31, stored);
    const rows = draftRows(base, storedOverrides(stored, 100_000));
    expect(rows).toEqual(stored);
    expect(rows.map((row, index) => draftChanged(row, stored[index]))).toEqual([false, false]);
  });

  it("adds monthly payments when the count grows, and drops the extra ones when it shrinks", () => {
    expect(planBase("2027-01-31", 3, 100_000, 31, stored).map((row) => row.dueDate)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
    expect(planBase("2027-01-31", 1, 100_000, 31, stored)).toHaveLength(1);
  });

  it("keeps a payment that was saved with another amount", () => {
    const rows = draftRows(planBase("2027-01-31", 2, 100_000, 31, stored), storedOverrides(stored, 100_000));
    expect(rows[0]!.amount).toBe(150_000);
    expect(draftTotal(rows)).toBe(250_000);
  });

  it("moves every date with the first payment when the anchor moves", () => {
    // The first payment moves to July: the dates follow the new anchor, not the old ones.
    const base = planBase("2027-07-01", 3, 100_000, 1, stored);
    expect(base.map((row) => row.dueDate)).toEqual(["2027-07-01", "2027-08-01", "2027-09-01"]);
    expect(base.map((row) => row.id)).toEqual([11, 12, undefined]);
  });

  it("keeps the gaps of the saved dates while the first payment stays", () => {
    const gapped = [
      { id: 11, dueDate: "2027-01-31", amount: 100_000 },
      { id: 12, dueDate: "2027-02-28", amount: 100_000 },
      { id: 13, dueDate: "2027-04-30", amount: 100_000 },
    ];
    expect(planBase("2027-01-31", 4, 100_000, 31, gapped).map((row) => row.dueDate)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-04-30",
      "2027-05-31",
    ]);
  });

  it("has no rows when the date is cleared", () => {
    expect(planBase("", 3, 100_000, 31, stored)).toEqual([]);
    expect(equalDrafts("", 3, 100_000)).toEqual([]);
  });
});

describe("planActionReady", () => {
  const ready = { busy: false, previewReady: true, previewCurrent: true, blocked: false, needsPreview: true };

  it("lets a ready action confirm", () => {
    expect(planActionReady(ready)).toBe(true);
  });

  it("waits while something else is running", () => {
    expect(planActionReady({ ...ready, busy: true })).toBe(false);
  });

  it("refuses a cancellation blocked by a future-dated expense", () => {
    expect(planActionReady({ ...ready, blocked: true })).toBe(false);
  });

  it("refuses a missing or failed preview", () => {
    expect(planActionReady({ ...ready, previewReady: false })).toBe(false);
  });

  it("refuses a stale preview", () => {
    expect(planActionReady({ ...ready, previewCurrent: false })).toBe(false);
  });

  it("lets an action without a preview confirm", () => {
    expect(planActionReady({ ...ready, needsPreview: false, previewReady: false, previewCurrent: false })).toBe(true);
  });
});

describe("settlePreviewMatches", () => {
  const terms = { planId: 1, date: "2027-01-10", categoryId: 9 };

  it("matches the terms it was asked about", () => {
    expect(settlePreviewMatches({ ...terms }, terms)).toBe(true);
  });

  it("does not match a missing preview", () => {
    expect(settlePreviewMatches(undefined, terms)).toBe(false);
  });

  it("does not match another plan", () => {
    expect(settlePreviewMatches({ ...terms, planId: 2 }, terms)).toBe(false);
  });

  it("does not match a date the user changed afterwards", () => {
    expect(settlePreviewMatches({ ...terms, date: "2027-01-11" }, terms)).toBe(false);
  });

  it("does not match a category the user changed afterwards", () => {
    expect(settlePreviewMatches({ ...terms, categoryId: 10 }, terms)).toBe(false);
  });
});

describe("settlePreviewIsCurrent", () => {
  it("matches a preview of the same date", () => {
    expect(settlePreviewIsCurrent({ date: "2027-01-10" }, { date: "2027-01-10" })).toBe(true);
  });

  it("does not match a preview of another date", () => {
    expect(settlePreviewIsCurrent({ date: "2027-01-09" }, { date: "2027-01-10" })).toBe(false);
  });

  it("does not match a missing preview", () => {
    expect(settlePreviewIsCurrent(undefined, { date: "2027-01-10" })).toBe(false);
  });
});

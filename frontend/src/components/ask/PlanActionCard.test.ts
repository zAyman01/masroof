import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dict } from "@/lib/i18n";
import type { PlanAction } from "@/lib/plan-action";
import type { Target } from "@/services/coach";
import type { Goal } from "@/services/goals";
import { canConfirmPlanAction, PlanActionCard } from "./PlanActionCard";

vi.mock("@/store", () => ({ useAppDispatch: () => vi.fn() }));
vi.mock("@/store/api", () => ({ apiSlice: { util: { invalidateTags: vi.fn() } } }));

const previous: Goal = {
  id: 7, name: "Emergency fund", target: 100000, saved: 25000, deadline: "2027-05-01",
  monthlyContribution: 5000, savingsChannelId: null, savingsConvertedAt: null,
};
const update: PlanAction = {
  kind: "update_goal", goalId: 7, name: "Rainy day", target: 120000, saved: 25000,
  deadline: "2027-06-01", monthlyContribution: 7000, previous, previewToken: "a".repeat(64),
};

describe("plan proposal review", () => {
  it("shows a finding subject without treating it as a category", () => {
    const action: PlanAction = { kind: "finding_action", findingKey: "finding", action: "dismiss",
      findingType: "trend", subject: "Monthly spending", previewToken: "c".repeat(64) };
    const t = dict("en");
    const html = renderToStaticMarkup(createElement(PlanActionCard, { action, t, lang: "en", categories: [] }));
    expect(html).toContain("Monthly spending");
    expect(html).not.toContain("<dt class=\"text-ink-2\">" + t.category + "</dt>");
  });

  it("shows the previous and proposed goal values", () => {
    const html = renderToStaticMarkup(createElement(PlanActionCard, { action: update, t: dict("en"), lang: "en", categories: [] }));
    expect(html).toContain("Before");
    expect(html).toContain("After");
    expect(html).toContain("Emergency fund");
    expect(html).toContain("Rainy day");
    expect(html).toContain("2027-06-01");
    expect(html).not.toContain("a".repeat(64));
  });

  it("requires a reviewed snapshot for existing records", () => {
    expect(canConfirmPlanAction(update)).toBe(true);
    const legacy = { ...update, previous: undefined } as unknown as PlanAction;
    expect(canConfirmPlanAction(legacy)).toBe(false);
    expect(canConfirmPlanAction({ ...update, previewToken: "" })).toBe(false);
    const html = renderToStaticMarkup(createElement(PlanActionCard, { action: legacy, t: dict("en"), lang: "en", categories: [] }));
    expect(html).toContain(dict("en").debtProposalChanged);
    expect(html).toMatch(/<button[^>]*disabled/);
  });

  it("shows the existing fixed commitment before its replacement", () => {
    const action: PlanAction = { kind: "upsert_fixed_item", fixedItemId: 2, name: "Home internet",
      categoryKey: "internet_mobile", expected: 60000, previewToken: "b".repeat(64),
      previous: { id: 2, name: "Internet", categoryId: 4, expectedAmount: 50000 } };
    const html = renderToStaticMarkup(createElement(PlanActionCard, { action, t: dict("en"), lang: "en", categories: [] }));
    expect(html).toContain("Before");
    expect(html).toContain("Internet");
    expect(html).toContain("Home internet");
    expect(html).toContain("internet_mobile");
  });

  it("renders completed, cancelled and restored proposal states", () => {
    const action: PlanAction = { kind: "create_goal", name: "Camera", target: 100000, saved: 0,
      deadline: "2027-06-01", monthlyContribution: 0, previewToken: "d".repeat(64) };
    const done = renderToStaticMarkup(createElement(PlanActionCard, { action, t: dict("en"), lang: "en", categories: [], initialStatus: "done" }));
    expect(done).toContain(dict("en").actionDoneGoal);
    expect(done).toContain("/goals");
    const cancelled = renderToStaticMarkup(createElement(PlanActionCard, { action, t: dict("en"), lang: "en", categories: [], initialStatus: "cancelled" }));
    expect(cancelled).toContain(dict("en").actionCancelled);
    const restored = renderToStaticMarkup(createElement(PlanActionCard, { action, t: dict("en"), lang: "en", categories: [], initialStatus: "undone" }));
    expect(restored).toContain(dict("en").actionRestored);
  });
});

describe("canConfirmPlanAction", () => {
  const token = "a".repeat(64);
  it("accepts a reviewed create goal with a valid token", () => {
    expect(canConfirmPlanAction({ kind: "create_goal", name: "Camera", target: 100000, saved: 0,
      deadline: "2027-06-01", monthlyContribution: 0, previewToken: token })).toBe(true);
  });
  it("rejects malformed tokens", () => {
    expect(canConfirmPlanAction({ kind: "create_goal", name: "Camera", target: 100000, saved: 0,
      deadline: "2027-06-01", monthlyContribution: 0, previewToken: "" })).toBe(false);
  });
  it("requires matching snapshots for goal edits and deletes", () => {
    const previous: Goal = { id: 7, name: "Emergency fund", target: 100000, saved: 25000, deadline: "2027-05-01",
      monthlyContribution: 5000, savingsChannelId: null, savingsConvertedAt: null };
    const update = { kind: "update_goal" as const, goalId: 7, name: "Rainy day", target: 120000, saved: 25000,
      deadline: "2027-06-01", monthlyContribution: 7000, previous, previewToken: token };
    expect(canConfirmPlanAction(update)).toBe(true);
    expect(canConfirmPlanAction({ ...update, goalId: 8 })).toBe(false);
    expect(canConfirmPlanAction({ ...update, previous: { ...previous, id: 8 } })).toBe(false);
    expect(canConfirmPlanAction({ ...update, previous: undefined } as unknown as PlanAction)).toBe(false);
    const del = { kind: "delete_goal" as const, goalId: 7, name: "Emergency fund", target: 100000, saved: 25000,
      previous, previewToken: token };
    expect(canConfirmPlanAction(del)).toBe(true);
    expect(canConfirmPlanAction({ ...del, previous: undefined } as unknown as PlanAction)).toBe(false);
  });
  it("distinguishes fixed item create, update and delete snapshots", () => {
    const create = { kind: "upsert_fixed_item" as const, name: "Rent", categoryKey: "rent", expected: 400000,
      previous: null, previewToken: token };
    expect(canConfirmPlanAction(create)).toBe(true);
    expect(canConfirmPlanAction({ ...create, previous: { id: 1, name: "Rent", categoryId: 1, expectedAmount: 300000 } as never })).toBe(false);
    const update = { kind: "upsert_fixed_item" as const, fixedItemId: 2, name: "Home internet",
      categoryKey: "internet_mobile", expected: 60000, previous: { id: 2, name: "Internet", categoryId: 4, expectedAmount: 50000 },
      previewToken: token };
    expect(canConfirmPlanAction(update)).toBe(true);
    expect(canConfirmPlanAction({ ...update, previous: { ...update.previous, id: 3 } })).toBe(false);
    const del = { kind: "delete_fixed_item" as const, fixedItemId: 2, name: "Internet", categoryKey: "internet_mobile",
      expected: 50000, previous: { id: 2, name: "Internet", categoryId: 4, expectedAmount: 50000 }, previewToken: token };
    expect(canConfirmPlanAction(del)).toBe(true);
    expect(canConfirmPlanAction({ ...del, previous: { ...del.previous, id: 9 } })).toBe(false);
  });
  it("requires a matching target snapshot for target deletion", () => {
    const previous: Target = { id: 3, findingKey: "assistant:weekly_allowance:all:2026-11-29", kind: "weekly_allowance",
      categoryId: null, amount: 150000, fromCycle: "2026-11-25", createdOn: "2026-11-29" };
    const del = { kind: "delete_target" as const, targetId: 3, targetKind: "weekly_allowance", categoryKey: null,
      amount: 150000, previous, previewToken: token } satisfies Extract<PlanAction, { kind: "delete_target" }>;
    expect(canConfirmPlanAction(del)).toBe(true);
    expect(canConfirmPlanAction({ ...del, previous: { ...previous, id: 4 } })).toBe(false);
    expect(canConfirmPlanAction({ ...del, previous: undefined } as unknown as PlanAction)).toBe(false);
  });
});

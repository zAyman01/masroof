import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dict } from "@/lib/i18n";
import { LedgerActionCard } from "./LedgerActionCard";

vi.mock("@/store", () => ({ useAppDispatch: () => vi.fn() }));
vi.mock("@/store/api", () => ({ useRestoreEntryMutation: () => [vi.fn()], apiSlice: { util: { invalidateTags: vi.fn() } } }));

describe("Ledger proposal review", () => {
  it("shows the proposed edit while keeping receipt evidence out of the card", () => {
    const action = {
      kind: "edit_entry" as const, entryId: 7, date: "2026-12-26", amount: 12500,
      type: "expense" as const, categoryKey: "groceries", merchantNorm: "Market", note: "Weekly shop",
      expectedRevision: 1,
      previous: { date: "2026-12-25", amount: 10000, type: "expense" as const, categoryKey: "groceries", merchantNorm: "Market", note: "Private note" },
      receiptUrl: "https://private.example/receipt",
    };
    const html = renderToStaticMarkup(createElement(LedgerActionCard, {
      action, t: dict("en"), lang: "en", categories: [],
    }));
    expect(html).toContain("Market");
    expect(html).toContain("Before");
    expect(html).toContain("After");
    expect(html).not.toContain("Private note");
    expect(html).not.toContain("Weekly shop");
    expect(html).toContain("groceries");
    expect(html).toContain("Expense");
    expect(html).not.toContain("private.example");
  });

  it("explains deletion and shows the undo state after restoration", () => {
    const action = { kind: "delete_entry" as const, entryId: 7, date: "2026-12-26", amount: 12500,
      merchantNorm: "Market", note: "", categoryKey: null, expectedRevision: 1 };
    const props = { action, t: dict("en"), lang: "en" as const, categories: [] };
    expect(renderToStaticMarkup(createElement(LedgerActionCard, props))).toContain(props.t.actionDeleteConfirmNote);
    expect(renderToStaticMarkup(createElement(LedgerActionCard, { ...props, initialStatus: "undone" }))).toContain(props.t.actionRestored);
  });

  it("requires a new proposal for a legacy edit without a revision or snapshot", () => {
    const action = { kind: "edit_entry", entryId: 7, date: "2026-12-26", amount: 12500,
      type: "expense", categoryKey: "groceries", merchantNorm: "Market", note: "" };
    const t = dict("en");
    const html = renderToStaticMarkup(createElement(LedgerActionCard, { action: action as never, t, lang: "en", categories: [] }));
    expect(html).toContain(t.debtProposalChanged);
    expect(html).toMatch(/<button[^>]*disabled/);
  });
});

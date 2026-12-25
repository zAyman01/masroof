import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dict } from "@/lib/i18n";
import { LedgerResults } from "./LedgerResults";

const { records, totals } = vi.hoisted(() => ({ records: vi.fn(), totals: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/lib/use-dict", () => ({ useLang: () => "en" }));
vi.mock("@/store/api", () => ({
  useCategoriesQuery: () => ({ currentData: { categories: [] }, isError: false }),
  useLedgerInfiniteQuery: records,
  useLedgerSummaryQuery: totals,
}));
vi.mock("@/components/Ledger", () => ({
  Ledger: ({ rows, t }: { rows: unknown[]; t: ReturnType<typeof dict> }) => rows.length === 0 ? t.ledgerEmpty : null,
}));

const t = dict("en");
const summary = { count: 17, spent: 700, income: 900, net: 200 };
const ready = { currentData: { pages: [{ rows: [] }] }, isError: false };
const failed = { isError: true, refetch: vi.fn() };

function renderMonth() {
  return renderToStaticMarkup(createElement(LedgerResults, {
    title: "December 2026", year: "2026", month: "12", userId: 1, searchPlaceholder: t.ledgerSearchAll,
  }));
}

describe("ledger month requests", () => {
  it("preserves a successful count when the row request fails", () => {
    totals.mockReturnValue({ currentData: summary, isError: false });
    records.mockReturnValue(failed);
    const html = renderMonth();
    expect(html).toContain("17 records");
    expect(html).toContain('role="alert"');
    expect(html).toContain(t.retry);
    expect(html).not.toContain(t.ledgerEmpty);
    expect(html).not.toContain("0 records");
  });

  it("displays loading instead of an empty ledger while waiting for rows", () => {
    totals.mockReturnValue({ currentData: summary, isError: false });
    records.mockReturnValue({ isError: false });
    const html = renderMonth();
    expect(html).toContain(t.ledgerLoading);
    expect(html).not.toContain(t.ledgerEmpty);
  });

  it("only displays the empty ledger after a successful request", () => {
    totals.mockReturnValue({ currentData: { ...summary, count: 0 }, isError: false });
    records.mockReturnValue(ready);
    const html = renderMonth();
    expect(html).toContain(t.ledgerEmpty);
    expect(html).not.toContain(t.retry);
    expect(html).not.toContain(t.ledgerLoading);
  });

  it("keeps a successful row response visible when totals fail", () => {
    totals.mockReturnValue(failed);
    records.mockReturnValue({ currentData: { pages: [{ rows: [{ id: 19 }, { id: 20 }] }] }, isError: false });
    const html = renderMonth();
    expect(html).toContain("2 records");
    expect(html).toContain(t.total);
    expect(html).toContain(t.retry);
    expect(html).not.toContain(t.ledgerEmpty);
  });
});
